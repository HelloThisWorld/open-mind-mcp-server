import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ArtifactStore } from "../artifacts/artifact-types.js";
import { registerJsonTool } from "./shared.js";

export interface ArtifactListing {
  type: "glossary" | "architecture" | "flows" | "source-index";
  file: string;
  entryCount: number;
}

export interface ListAvailableArtifactsResult {
  status: "ok";
  artifacts: ArtifactListing[];
  repository: {
    name: string;
    commit: string | null;
  };
}

export function listAvailableArtifacts(store: ArtifactStore): ListAvailableArtifactsResult {
  const files = store.manifest.artifacts;
  return {
    status: "ok",
    artifacts: [
      { type: "glossary", file: files.glossary, entryCount: store.glossary.entries.length },
      {
        type: "architecture",
        file: files.architecture,
        entryCount: store.architecture.components.length,
      },
      { type: "flows", file: files.flows, entryCount: store.flows.flows.length },
      {
        type: "source-index",
        file: files.sourceIndex,
        entryCount: store.sourceIndex.files.length,
      },
    ],
    repository: {
      name: store.manifest.repository.name,
      commit: store.manifest.repository.commit,
    },
  };
}

const outputSchema = {
  status: z.literal("ok"),
  artifacts: z.array(
    z.object({
      type: z.enum(["glossary", "architecture", "flows", "source-index"]),
      file: z.string(),
      entryCount: z.number().int(),
    }),
  ),
  repository: z.object({
    name: z.string(),
    commit: z.string().nullable(),
  }),
};

export function registerListAvailableArtifacts(server: McpServer, store: ArtifactStore): void {
  registerJsonTool(
    server,
    store,
    "list_available_artifacts",
    {
      title: "List available Open Mind artifacts",
      description:
        "List the Open Mind artifacts loaded by this server: artifact type, backing file, and entry count, plus the analyzed repository's name and commit. Call this first to discover what context is available.",
      inputSchema: {},
      outputSchema,
    },
    () => listAvailableArtifacts(store),
  );
}
