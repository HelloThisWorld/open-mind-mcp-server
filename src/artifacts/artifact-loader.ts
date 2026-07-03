import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ZodType } from "zod";
import {
  ArchitectureArtifactSchema,
  FlowsArtifactSchema,
  GlossaryArtifactSchema,
  ManifestSchema,
  MetadataSchema,
  SourceIndexArtifactSchema,
  SUPPORTED_SCHEMA_MAJOR,
  type ArtifactStore,
  type ContextEntry,
  type Evidence,
} from "./artifact-types.js";
import { validateStoreCitations } from "../validation/citation-validator.js";
import { logger } from "../telemetry/logger.js";

/**
 * Loads a `.openmind` artifact directory produced by Open Mind:
 * reads manifest.json, checks the schema version, loads every referenced
 * artifact file, validates them structurally, and builds the normalized
 * ContextEntry index that all tools query.
 *
 * Missing or malformed required files fail with a clear ArtifactLoadError;
 * citation checks against local sources only ever produce warnings.
 */

/** A required artifact input is missing, unreadable, or invalid. */
export class ArtifactLoadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ArtifactLoadError";
  }
}

// ---------------------------------------------------------------------------
// Tokenization (shared by the loader index and the claim validator)
// ---------------------------------------------------------------------------
const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "of", "to", "in", "on", "with", "for", "is",
  "are", "was", "were", "be", "been", "being", "it", "its", "this", "that",
  "these", "those", "by", "as", "at", "from", "into", "via", "not", "no",
  "does", "do", "did", "has", "have", "had", "when", "which", "their", "them",
  "they", "than", "then", "there", "all", "any", "every", "each", "only",
  "before", "after", "over", "under", "between",
]);

/** Naive singularization so "retries" matches "retry" and "orders" matches "order". */
function normalizeToken(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) {
    return `${word.slice(0, -3)}y`;
  }
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) {
    return word.slice(0, -1);
  }
  return word;
}

export interface TermToken {
  /** Normalized token used for matching. */
  token: string;
  /** The word as it appeared in the input, for readable output. */
  original: string;
}

/**
 * Split text into significant terms, keeping the original spelling next to
 * the normalized matching token. Compound identifiers are kept whole
 * ("PaymentGateway" -> "paymentgateway"); use nameTokens() when the
 * camelCase parts should match too.
 */
export function tokenizeTerms(text: string): TermToken[] {
  return text
    .split(/[^a-zA-Z0-9]+/)
    .filter((word) => word.length >= 3 && !STOPWORDS.has(word.toLowerCase()))
    .map((word) => ({ token: normalizeToken(word.toLowerCase()), original: word }));
}

/** Split text into normalized, significant tokens. */
export function tokenize(text: string): string[] {
  return tokenizeTerms(text).map(({ token }) => token);
}

/** Tokens for an entry name, including camelCase splits. */
export function nameTokens(name: string): Set<string> {
  const camelSplit = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
  return new Set([name, camelSplit].flatMap((part) => tokenize(part)));
}

// ---------------------------------------------------------------------------
// Schema version gate
// ---------------------------------------------------------------------------
function assertSupportedSchemaVersion(version: string, file: string): void {
  const major = Number.parseInt(version.split(".")[0] ?? "", 10);
  if (!Number.isInteger(major)) {
    throw new ArtifactLoadError(
      `${file}: schemaVersion "${version}" is not a valid semantic version.`,
    );
  }
  if (major !== SUPPORTED_SCHEMA_MAJOR) {
    throw new ArtifactLoadError(
      `${file}: unsupported artifact schema version "${version}". ` +
        `This server supports schema version ${SUPPORTED_SCHEMA_MAJOR}.x; ` +
        `regenerate the artifacts with a matching Open Mind release.`,
    );
  }
}

// ---------------------------------------------------------------------------
// File loading
// ---------------------------------------------------------------------------
function loadJsonFile<T>(dir: string, file: string, schema: ZodType<T>): T {
  const path = join(dir, file);
  if (!existsSync(path)) {
    throw new ArtifactLoadError(
      `Artifact file referenced by manifest.json is missing: ${file} (expected at ${path}).`,
    );
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new ArtifactLoadError(`${file}: invalid JSON (${(error as Error).message}).`);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const detail = first ? `${first.path.join(".")}: ${first.message}` : "unknown issue";
    throw new ArtifactLoadError(`${file}: does not match the artifact schema (${detail}).`);
  }
  return parsed.data;
}

// ---------------------------------------------------------------------------
// Index building
// ---------------------------------------------------------------------------
function makeEntry(
  type: ContextEntry["type"],
  name: string,
  description: string,
  evidence: Evidence[],
  confidence: ContextEntry["confidence"],
  extraText = "",
): ContextEntry {
  const snippetText = evidence.map((item) => item.snippet).join(" ");
  return {
    type,
    name,
    description,
    evidence,
    confidence,
    nameTokens: nameTokens(name),
    textTokens: new Set(tokenize(`${description} ${extraText} ${snippetText}`)),
  };
}

/** Flatten the loaded artifacts into the searchable index used by every tool. */
export function buildContextEntries(
  artifacts: Pick<ArtifactStore, "glossary" | "architecture" | "flows" | "sourceIndex">,
): ContextEntry[] {
  const entries: ContextEntry[] = [];

  for (const entry of artifacts.glossary.entries) {
    entries.push(
      makeEntry("glossary", entry.term, entry.description, entry.evidence, entry.confidence),
    );
  }

  for (const component of artifacts.architecture.components) {
    entries.push(
      makeEntry(
        "architecture",
        component.name,
        component.description,
        component.evidence,
        component.confidence,
        component.responsibilities.join(" "),
      ),
    );
  }

  for (const flow of artifacts.flows.flows) {
    const evidence = flow.steps.flatMap((step) => step.evidence);
    const stepText = flow.steps.map((step) => step.description).join(" ");
    entries.push(
      makeEntry("flow", flow.name, flow.description, evidence, flow.confidence, stepText),
    );
  }

  for (const file of artifacts.sourceIndex.files) {
    for (const symbol of file.symbols) {
      entries.push(
        makeEntry(
          "source",
          symbol.name,
          `${symbol.kind} defined in ${file.path}`,
          [{ file: file.path, line: symbol.line, snippet: symbol.snippet }],
          // the source index is a deterministic fact table, not a heuristic
          "high",
          file.path.replace(/[/.]/g, " "),
        ),
      );
    }
  }

  return entries;
}

// ---------------------------------------------------------------------------
// Store loading
// ---------------------------------------------------------------------------
export interface LoadOptions {
  /**
   * Optional root of the analyzed source tree. When set, citations are
   * verified against the real files (existence + line range) and any
   * mismatch is reported as a warning — never a load failure.
   */
  sourceRoot?: string;
}

/**
 * Load a `.openmind` artifact directory. Throws ArtifactLoadError with an
 * actionable message when the directory, manifest, or any referenced
 * artifact file is missing or invalid.
 */
export function loadArtifactStore(dir: string, options: LoadOptions = {}): ArtifactStore {
  if (!existsSync(dir)) {
    throw new ArtifactLoadError(
      `Artifacts directory not found: ${dir}. ` +
        `Run Open Mind first (npm run analyze -- --repo <repo> --output <dir>) ` +
        `or point the server at a directory containing manifest.json.`,
    );
  }
  if (!existsSync(join(dir, "manifest.json"))) {
    throw new ArtifactLoadError(
      `manifest.json not found in ${dir}. ` +
        `The artifacts directory must contain the manifest written by Open Mind ` +
        `(schema version ${SUPPORTED_SCHEMA_MAJOR}.x).`,
    );
  }

  const manifest = loadJsonFile(dir, "manifest.json", ManifestSchema);
  assertSupportedSchemaVersion(manifest.schemaVersion, "manifest.json");

  const files = manifest.artifacts;
  const metadata = loadJsonFile(dir, files.metadata, MetadataSchema);
  const glossary = loadJsonFile(dir, files.glossary, GlossaryArtifactSchema);
  const architecture = loadJsonFile(dir, files.architecture, ArchitectureArtifactSchema);
  const flows = loadJsonFile(dir, files.flows, FlowsArtifactSchema);
  const sourceIndex = loadJsonFile(dir, files.sourceIndex, SourceIndexArtifactSchema);

  for (const [file, version] of [
    [files.metadata, metadata.schemaVersion],
    [files.glossary, glossary.schemaVersion],
    [files.architecture, architecture.schemaVersion],
    [files.flows, flows.schemaVersion],
    [files.sourceIndex, sourceIndex.schemaVersion],
  ] as Array<[string, string]>) {
    assertSupportedSchemaVersion(version, file);
  }

  const artifacts = { glossary, architecture, flows, sourceIndex };
  const warnings = validateStoreCitations(artifacts, options.sourceRoot).map(
    (issue) => `${issue.location}: ${issue.message}`,
  );

  const store: ArtifactStore = {
    dir,
    manifest,
    metadata,
    glossary,
    architecture,
    flows,
    sourceIndex,
    entries: buildContextEntries(artifacts),
    warnings,
  };

  for (const warning of warnings) {
    logger.warn("artifact_citation_warning", { artifacts_dir: dir, message: warning });
  }
  logger.info("artifacts_loaded", {
    artifacts_dir: dir,
    repository_name: manifest.repository.name,
    generator: `${manifest.generator.name}@${manifest.generator.version}`,
    contextEntries: store.entries.length,
    warningCount: warnings.length,
  });

  return store;
}
