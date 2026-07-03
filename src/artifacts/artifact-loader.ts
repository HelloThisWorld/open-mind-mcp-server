import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  ArtifactSchema,
  type ArtifactStore,
  type ContextEntry,
  type OpenMindArtifact,
} from "./artifact-types.js";
import { sampleArtifacts } from "./sample-artifacts.js";
import { validateArtifactCitations } from "../validation/citation-validator.js";
import { logger } from "../telemetry/logger.js";

/**
 * Loads Open Mind artifacts from disk, validates them (structure and
 * citation policy), and builds the normalized ContextEntry index that all
 * tools query. Invalid artifacts are rejected with a warning rather than
 * partially loaded, so tools never serve uncited statements.
 */

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "of", "to", "in", "on", "with", "for", "is",
  "are", "was", "were", "be", "been", "being", "it", "its", "this", "that",
  "these", "those", "by", "as", "at", "from", "into", "via", "not", "no",
  "does", "do", "did", "has", "have", "had", "when", "which", "their", "them",
  "they", "than", "then", "there", "all", "any", "every", "each", "only",
  "before", "after", "over", "under", "between",
]);

/** Naive singularization so "retries" matches "retry" and "images" matches "image". */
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

/** Tokens for an entry name and its aliases, including camelCase splits. */
export function nameTokens(name: string, aliases: string[] = []): Set<string> {
  const camelSplit = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
  const parts = [name, camelSplit, ...aliases];
  return new Set(parts.flatMap((part) => tokenize(part)));
}

/** Flatten artifacts into the searchable index used by every tool. */
export function buildContextEntries(artifacts: OpenMindArtifact[]): ContextEntry[] {
  const entries: ContextEntry[] = [];
  for (const artifact of artifacts) {
    if (artifact.type === "glossary") {
      for (const entry of artifact.entries) {
        entries.push(makeEntry(artifact, "glossary_term", entry.term, entry.aliases, entry.definition, entry.evidence));
      }
    } else if (artifact.type === "architecture") {
      for (const component of artifact.components) {
        const text = [component.summary, ...component.responsibilities].join(" ");
        entries.push(makeEntry(artifact, "architecture_component", component.name, [], text, component.evidence));
      }
    } else {
      for (const flow of artifact.flows) {
        const text = [flow.summary, ...flow.steps.map((step) => step.description)].join(" ");
        const evidence = flow.steps.flatMap((step) => step.evidence);
        entries.push(makeEntry(artifact, "flow", flow.name, [], text, evidence));
      }
    }
  }
  return entries;
}

function makeEntry(
  artifact: OpenMindArtifact,
  kind: ContextEntry["kind"],
  name: string,
  aliases: string[],
  text: string,
  evidence: ContextEntry["evidence"],
): ContextEntry {
  const snippetText = evidence.map((item) => item.snippet).join(" ");
  return {
    artifactId: artifact.id,
    artifactType: artifact.type,
    kind,
    name,
    aliases,
    text,
    evidence,
    nameTokens: nameTokens(name, aliases),
    textTokens: new Set(tokenize(`${text} ${snippetText}`)),
  };
}

export interface DirectoryLoadResult {
  artifacts: OpenMindArtifact[];
  warnings: string[];
}

/**
 * Read every *.json file in a directory as one artifact. Files that fail
 * JSON parsing, schema validation, or citation policy are skipped and
 * reported as warnings.
 */
export function loadArtifactsFromDir(dir: string): DirectoryLoadResult {
  const artifacts: OpenMindArtifact[] = [];
  const warnings: string[] = [];
  const seenIds = new Set<string>();

  const files = readdirSync(dir)
    .filter((file) => file.toLowerCase().endsWith(".json"))
    .sort();

  for (const file of files) {
    const filePath = join(dir, file);
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(filePath, "utf8"));
    } catch (error) {
      warnings.push(`${file}: invalid JSON (${(error as Error).message})`);
      continue;
    }

    const parsed = ArtifactSchema.safeParse(raw);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      const detail = first ? `${first.path.join(".")}: ${first.message}` : "unknown issue";
      warnings.push(`${file}: does not match the artifact schema (${detail})`);
      continue;
    }

    const citationIssues = validateArtifactCitations(parsed.data);
    if (citationIssues.length > 0) {
      const first = citationIssues[0];
      warnings.push(
        `${file}: rejected by citation policy (${citationIssues.length} issue(s); first: ${first?.location}: ${first?.message})`,
      );
      continue;
    }

    if (seenIds.has(parsed.data.id)) {
      warnings.push(`${file}: duplicate artifact id "${parsed.data.id}", skipped`);
      continue;
    }

    seenIds.add(parsed.data.id);
    artifacts.push(parsed.data);
  }

  return { artifacts, warnings };
}

/**
 * Load artifacts from a directory, falling back to the embedded samples when
 * the directory is missing or contains no valid artifacts. Never throws:
 * the server always starts with a usable store.
 */
export function loadArtifacts(dir: string): ArtifactStore {
  let artifacts: OpenMindArtifact[] = [];
  const warnings: string[] = [];
  let source = dir;

  if (existsSync(dir)) {
    const result = loadArtifactsFromDir(dir);
    artifacts = result.artifacts;
    warnings.push(...result.warnings);
    if (artifacts.length === 0) {
      warnings.push(`No valid artifacts in ${dir}; falling back to embedded sample artifacts.`);
    }
  } else {
    warnings.push(`Artifacts directory not found: ${dir}; falling back to embedded sample artifacts.`);
  }

  if (artifacts.length === 0) {
    artifacts = sampleArtifacts;
    source = "embedded-samples";
  }

  for (const warning of warnings) {
    logger.warn("artifact_load_warning", { message: warning });
  }
  logger.info("artifacts_loaded", { source, artifactCount: artifacts.length });

  return { source, artifacts, entries: buildContextEntries(artifacts), warnings };
}
