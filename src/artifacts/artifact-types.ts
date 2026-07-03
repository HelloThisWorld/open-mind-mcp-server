import { z } from "zod";

/**
 * The Open Mind artifact contract, schema version 1.x.
 *
 * This is the integration boundary between Open Mind (the generator) and this
 * server (the consumer): a `.openmind` directory containing `manifest.json`
 * plus the machine-readable artifact files it references. This server depends
 * ONLY on these schemas — never on Open Mind's internal implementation.
 */

export const SUPPORTED_SCHEMA_MAJOR = 1;

export const ConfidenceSchema = z.enum(["high", "medium", "low"]);
export type Confidence = z.infer<typeof ConfidenceSchema>;

/**
 * A single piece of source evidence. Every factual statement served by this
 * server must be backed by at least one record pointing at a real file:line.
 */
export const EvidenceSchema = z.object({
  file: z
    .string()
    .min(1)
    .describe("Source file path, relative to the analyzed repository root"),
  line: z.number().int().positive().describe("Cited line (1-based)"),
  snippet: z.string().min(1).describe("Verbatim excerpt from the cited line"),
});
export type Evidence = z.infer<typeof EvidenceSchema>;

const RepositorySchema = z.object({
  name: z.string().min(1),
  root: z.string(),
  commit: z.string().nullable(),
});
export type Repository = z.infer<typeof RepositorySchema>;

// ---------------------------------------------------------------------------
// manifest.json
// ---------------------------------------------------------------------------
export const ManifestSchema = z.object({
  schemaVersion: z.string().min(1),
  generator: z.object({ name: z.string().min(1), version: z.string().min(1) }),
  generatedAt: z.string().min(1),
  repository: RepositorySchema,
  artifacts: z.object({
    metadata: z.string().min(1),
    glossary: z.string().min(1),
    architecture: z.string().min(1),
    flows: z.string().min(1),
    sourceIndex: z.string().min(1),
  }),
});
export type Manifest = z.infer<typeof ManifestSchema>;

// ---------------------------------------------------------------------------
// metadata.json
// ---------------------------------------------------------------------------
export const MetadataSchema = z.object({
  schemaVersion: z.string().min(1),
  repository: RepositorySchema,
  generatedAt: z.string().min(1),
  summary: z.object({
    filesIndexed: z.number().int().nonnegative(),
    symbolsIndexed: z.number().int().nonnegative(),
    artifactsGenerated: z.number().int().nonnegative(),
  }),
});
export type Metadata = z.infer<typeof MetadataSchema>;

// ---------------------------------------------------------------------------
// glossary.json
// ---------------------------------------------------------------------------
export const GlossaryEntrySchema = z.object({
  term: z.string().min(1),
  kind: z.enum([
    "class",
    "function",
    "service",
    "event",
    "config",
    "module",
    "concept",
    "unknown",
  ]),
  description: z.string().min(1),
  evidence: z.array(EvidenceSchema).min(1),
  confidence: ConfidenceSchema,
});
export type GlossaryEntry = z.infer<typeof GlossaryEntrySchema>;

export const GlossaryArtifactSchema = z.object({
  schemaVersion: z.string().min(1),
  entries: z.array(GlossaryEntrySchema),
});
export type GlossaryArtifact = z.infer<typeof GlossaryArtifactSchema>;

// ---------------------------------------------------------------------------
// architecture.json
// ---------------------------------------------------------------------------
export const ArchitectureComponentSchema = z.object({
  name: z.string().min(1),
  kind: z.enum([
    "service",
    "module",
    "component",
    "database",
    "queue",
    "external-system",
    "unknown",
  ]),
  description: z.string().min(1),
  responsibilities: z.array(z.string()),
  evidence: z.array(EvidenceSchema).min(1),
  confidence: ConfidenceSchema,
});
export type ArchitectureComponent = z.infer<typeof ArchitectureComponentSchema>;

export const ArchitectureArtifactSchema = z.object({
  schemaVersion: z.string().min(1),
  components: z.array(ArchitectureComponentSchema),
});
export type ArchitectureArtifact = z.infer<typeof ArchitectureArtifactSchema>;

// ---------------------------------------------------------------------------
// flows.json
// ---------------------------------------------------------------------------
export const FlowStepSchema = z.object({
  order: z.number().int().positive(),
  description: z.string().min(1),
  component: z.string().nullable(),
  evidence: z.array(EvidenceSchema).min(1),
});
export type FlowStep = z.infer<typeof FlowStepSchema>;

export const FlowSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  steps: z.array(FlowStepSchema).min(1),
  confidence: ConfidenceSchema,
});
export type Flow = z.infer<typeof FlowSchema>;

export const FlowsArtifactSchema = z.object({
  schemaVersion: z.string().min(1),
  flows: z.array(FlowSchema),
});
export type FlowsArtifact = z.infer<typeof FlowsArtifactSchema>;

// ---------------------------------------------------------------------------
// source-index.json
// ---------------------------------------------------------------------------
export const SourceSymbolSchema = z.object({
  name: z.string().min(1),
  kind: z.string().min(1),
  line: z.number().int().positive(),
  snippet: z.string().min(1),
});
export type SourceSymbol = z.infer<typeof SourceSymbolSchema>;

export const SourceFileSchema = z.object({
  path: z.string().min(1),
  language: z.string().nullable(),
  symbols: z.array(SourceSymbolSchema),
});
export type SourceFile = z.infer<typeof SourceFileSchema>;

export const SourceIndexArtifactSchema = z.object({
  schemaVersion: z.string().min(1),
  files: z.array(SourceFileSchema),
});
export type SourceIndexArtifact = z.infer<typeof SourceIndexArtifactSchema>;

// ---------------------------------------------------------------------------
// Derived search index
// ---------------------------------------------------------------------------
/** The result `type` exposed by tools; one per artifact family. */
export type ContextEntryType = "glossary" | "architecture" | "flow" | "source";

/**
 * A normalized, searchable unit derived from an artifact: one glossary term,
 * one architecture component, one flow, or one source symbol. All tools
 * operate on this index.
 */
export interface ContextEntry {
  type: ContextEntryType;
  name: string;
  description: string;
  evidence: Evidence[];
  confidence: Confidence;
  /** Normalized tokens from the name (includes camelCase splits). */
  nameTokens: Set<string>;
  /** Normalized tokens from description, related text, and evidence snippets. */
  textTokens: Set<string>;
}

/** Everything loaded from one `.openmind` directory, plus the derived index. */
export interface ArtifactStore {
  /** Directory the artifacts were loaded from. */
  dir: string;
  manifest: Manifest;
  metadata: Metadata;
  glossary: GlossaryArtifact;
  architecture: ArchitectureArtifact;
  flows: FlowsArtifact;
  sourceIndex: SourceIndexArtifact;
  entries: ContextEntry[];
  /** Non-fatal citation/consistency warnings collected at load time. */
  warnings: string[];
}
