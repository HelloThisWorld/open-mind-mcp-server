import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ArtifactStore, OpenMindArtifact } from "../artifacts/artifact-types.js";
import { jsonToolResult } from "./shared.js";

export interface ArtifactSummary {
  id: string;
  type: OpenMindArtifact["type"];
  title: string;
  sourceRepo: string;
  generatedAt: string;
  generator: string;
  entryCount: number;
}

export interface ListArtifactsResult {
  source: string;
  artifactCount: number;
  artifacts: ArtifactSummary[];
}

function entryCount(artifact: OpenMindArtifact): number {
  switch (artifact.type) {
    case "glossary":
      return artifact.entries.length;
    case "architecture":
      return artifact.components.length;
    case "flow_map":
      return artifact.flows.length;
  }
}

export function listAvailableArtifacts(store: ArtifactStore): ListArtifactsResult {
  return {
    source: store.source,
    artifactCount: store.artifacts.length,
    artifacts: store.artifacts.map((artifact) => ({
      id: artifact.id,
      type: artifact.type,
      title: artifact.title,
      sourceRepo: artifact.sourceRepo,
      generatedAt: artifact.generatedAt,
      generator: artifact.generator,
      entryCount: entryCount(artifact),
    })),
  };
}

const outputSchema = {
  source: z.string().describe("Where the artifacts were loaded from"),
  artifactCount: z.number().int(),
  artifacts: z.array(
    z.object({
      id: z.string(),
      type: z.enum(["glossary", "architecture", "flow_map"]),
      title: z.string(),
      sourceRepo: z.string(),
      generatedAt: z.string(),
      generator: z.string(),
      entryCount: z.number().int(),
    }),
  ),
};

export function registerListAvailableArtifacts(server: McpServer, store: ArtifactStore): void {
  server.registerTool(
    "list_available_artifacts",
    {
      title: "List available Open Mind artifacts",
      description:
        "List the Open Mind knowledge artifacts loaded by this server (glossaries, architecture summaries, flow maps), including where they came from and how many entries each contains. Call this first to see what context is available.",
      inputSchema: {},
      outputSchema,
    },
    async () => jsonToolResult(listAvailableArtifacts(store)),
  );
}
