import { z } from "zod";

/**
 * Schema for a single piece of source evidence.
 *
 * Every factual statement served by this server must be backed by at least
 * one Evidence record pointing at a concrete file and line range.
 */
export const EvidenceSchema = z.object({
  filePath: z
    .string()
    .min(1)
    .describe("Source file path, relative to the analyzed repository root"),
  startLine: z.number().int().positive().describe("First cited line (1-based)"),
  endLine: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("Last cited line (inclusive); omitted for single-line citations"),
  snippet: z.string().min(1).describe("Verbatim excerpt from the cited lines"),
  confidence: z
    .number()
    .min(0)
    .max(1)
    .describe("Open Mind extraction confidence for this citation (0..1)"),
});
export type Evidence = z.infer<typeof EvidenceSchema>;

const artifactBase = {
  id: z.string().min(1).describe("Stable artifact identifier"),
  title: z.string().min(1),
  sourceRepo: z.string().min(1).describe("Repository the artifact was generated from"),
  generatedAt: z.string().min(1).describe("ISO-8601 generation timestamp"),
  generator: z.string().min(1).describe("Tool and version that produced the artifact"),
};

export const GlossaryEntrySchema = z.object({
  term: z.string().min(1),
  aliases: z.array(z.string()).default([]),
  definition: z.string().min(1),
  evidence: z.array(EvidenceSchema).min(1),
});
export type GlossaryEntry = z.infer<typeof GlossaryEntrySchema>;

export const GlossaryArtifactSchema = z.object({
  ...artifactBase,
  type: z.literal("glossary"),
  entries: z.array(GlossaryEntrySchema).min(1),
});
export type GlossaryArtifact = z.infer<typeof GlossaryArtifactSchema>;

export const ArchitectureComponentSchema = z.object({
  name: z.string().min(1),
  summary: z.string().min(1),
  responsibilities: z.array(z.string()).default([]),
  dependsOn: z.array(z.string()).default([]),
  evidence: z.array(EvidenceSchema).min(1),
});
export type ArchitectureComponent = z.infer<typeof ArchitectureComponentSchema>;

export const ArchitectureArtifactSchema = z.object({
  ...artifactBase,
  type: z.literal("architecture"),
  components: z.array(ArchitectureComponentSchema).min(1),
});
export type ArchitectureArtifact = z.infer<typeof ArchitectureArtifactSchema>;

export const FlowStepSchema = z.object({
  order: z.number().int().positive(),
  description: z.string().min(1),
  evidence: z.array(EvidenceSchema).min(1),
});
export type FlowStep = z.infer<typeof FlowStepSchema>;

export const FlowSchema = z.object({
  name: z.string().min(1),
  summary: z.string().min(1),
  steps: z.array(FlowStepSchema).min(1),
});
export type Flow = z.infer<typeof FlowSchema>;

export const FlowMapArtifactSchema = z.object({
  ...artifactBase,
  type: z.literal("flow_map"),
  flows: z.array(FlowSchema).min(1),
});
export type FlowMapArtifact = z.infer<typeof FlowMapArtifactSchema>;

export const ArtifactSchema = z.discriminatedUnion("type", [
  GlossaryArtifactSchema,
  ArchitectureArtifactSchema,
  FlowMapArtifactSchema,
]);
export type OpenMindArtifact = z.infer<typeof ArtifactSchema>;
export type ArtifactType = OpenMindArtifact["type"];

export type ContextEntryKind = "glossary_term" | "architecture_component" | "flow";

/**
 * A normalized, searchable unit derived from an artifact: one glossary term,
 * one architecture component, or one flow. All tools operate on this index.
 */
export interface ContextEntry {
  artifactId: string;
  artifactType: ArtifactType;
  kind: ContextEntryKind;
  name: string;
  aliases: string[];
  /** Human-readable text (definition, summary, or flow description). */
  text: string;
  evidence: Evidence[];
  /** Normalized tokens from name and aliases (includes camelCase splits). */
  nameTokens: Set<string>;
  /** Normalized tokens from text and evidence snippets. */
  textTokens: Set<string>;
}

/** All loaded artifacts plus the derived search index. */
export interface ArtifactStore {
  /** Directory the artifacts were loaded from, or "embedded-samples". */
  source: string;
  artifacts: OpenMindArtifact[];
  entries: ContextEntry[];
  warnings: string[];
}
