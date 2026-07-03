import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { tokenize } from "../artifacts/artifact-loader.js";
import type {
  ArtifactStore,
  Confidence,
  ContextEntry,
  ContextEntryType,
  Evidence,
} from "../artifacts/artifact-types.js";
import type { ServerConfig } from "../config.js";
import { ConfidenceOutputSchema, EvidenceOutputSchema, registerJsonTool } from "./shared.js";

export interface SearchResultEntry {
  type: ContextEntryType;
  name: string;
  description: string;
  evidence: Evidence[];
  confidence: Confidence;
}

export interface SearchCodebaseContextResult {
  status: "ok" | "no_results";
  query: string;
  results: SearchResultEntry[];
}

export interface SearchInput {
  query: string;
  limit?: number;
}

const MAX_EVIDENCE_PER_RESULT = 3;

/** Prefer curated knowledge over raw source-index hits when scores tie. */
const TYPE_PRIORITY: Record<ContextEntryType, number> = {
  glossary: 0,
  architecture: 1,
  flow: 2,
  source: 3,
};

function scoreEntry(entry: ContextEntry, queryTokens: string[]): number {
  let score = 0;
  for (const token of queryTokens) {
    if (entry.nameTokens.has(token)) {
      score += 3; // a name hit is far stronger than a description mention
    } else if (entry.textTokens.has(token)) {
      score += 1;
    }
  }
  return score;
}

export function searchCodebaseContext(
  store: ArtifactStore,
  config: ServerConfig,
  input: SearchInput,
): SearchCodebaseContextResult {
  const queryTokens = [...new Set(tokenize(input.query))];
  const limit = input.limit && input.limit > 0 ? input.limit : config.maxSearchResults;

  const results = store.entries
    .map((entry) => ({ entry, score: scoreEntry(entry, queryTokens) }))
    .filter(({ score }) => score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        TYPE_PRIORITY[a.entry.type] - TYPE_PRIORITY[b.entry.type] ||
        a.entry.name.localeCompare(b.entry.name),
    )
    .slice(0, limit)
    .map(({ entry }) => ({
      type: entry.type,
      name: entry.name,
      description: entry.description,
      evidence: entry.evidence.slice(0, MAX_EVIDENCE_PER_RESULT),
      confidence: entry.confidence,
    }));

  return {
    status: results.length > 0 ? "ok" : "no_results",
    query: input.query,
    results,
  };
}

const outputSchema = {
  status: z.enum(["ok", "no_results"]),
  query: z.string(),
  results: z.array(
    z.object({
      type: z.enum(["glossary", "architecture", "flow", "source"]),
      name: z.string(),
      description: z.string(),
      evidence: z.array(EvidenceOutputSchema),
      confidence: ConfidenceOutputSchema,
    }),
  ),
};

export function registerSearchCodebaseContext(
  server: McpServer,
  store: ArtifactStore,
  config: ServerConfig,
): void {
  registerJsonTool(
    server,
    store,
    "search_codebase_context",
    {
      title: "Search the codebase context",
      description:
        "Search glossary terms, architecture components, flows, and indexed source symbols for a query. Returns ranked entries, each with file:line evidence and a confidence level. Returns status=no_results (never invented matches) when nothing in the artifacts covers the query.",
      inputSchema: {
        query: z.string().min(1).describe("Search terms, e.g. 'payment retry backoff'"),
        limit: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("Maximum number of results (default 5)"),
      },
      outputSchema,
    },
    ({ query, limit }: SearchInput) => searchCodebaseContext(store, config, { query, limit }),
  );
}
