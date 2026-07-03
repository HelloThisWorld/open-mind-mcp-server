import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { tokenize } from "../artifacts/artifact-loader.js";
import type { ArtifactStore, ContextEntry, Evidence } from "../artifacts/artifact-types.js";
import type { ServerConfig } from "../config.js";
import { EvidenceOutputSchema, jsonToolResult } from "./shared.js";

export interface SearchInput {
  query: string;
  maxResults?: number;
}

export interface SearchResultEntry {
  name: string;
  kind: ContextEntry["kind"];
  artifactId: string;
  artifactType: ContextEntry["artifactType"];
  summary: string;
  score: number;
  matchedTerms: string[];
  evidence: Evidence[];
}

export interface SearchResult {
  query: string;
  resultCount: number;
  results: SearchResultEntry[];
  note?: string;
}

const NAME_MATCH_SCORE = 3;
const TEXT_MATCH_SCORE = 1;
const EXACT_NAME_BONUS = 5;
const SUMMARY_MAX_LENGTH = 280;

function truncate(text: string): string {
  return text.length <= SUMMARY_MAX_LENGTH ? text : `${text.slice(0, SUMMARY_MAX_LENGTH - 1)}…`;
}

export function searchCodebaseContext(
  store: ArtifactStore,
  config: ServerConfig,
  input: SearchInput,
): SearchResult {
  const queryTokens = [...new Set(tokenize(input.query))];
  const maxResults = input.maxResults ?? config.maxSearchResults;

  const scored = store.entries
    .map((entry) => {
      let score = 0;
      const matchedTerms: string[] = [];
      for (const token of queryTokens) {
        if (entry.nameTokens.has(token)) {
          score += NAME_MATCH_SCORE;
          matchedTerms.push(token);
        } else if (entry.textTokens.has(token)) {
          score += TEXT_MATCH_SCORE;
          matchedTerms.push(token);
        }
      }
      if (entry.name.toLowerCase() === input.query.trim().toLowerCase()) {
        score += EXACT_NAME_BONUS;
      }
      return { entry, score, matchedTerms };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.entry.name.localeCompare(b.entry.name))
    .slice(0, maxResults);

  const results = scored.map(({ entry, score, matchedTerms }) => ({
    name: entry.name,
    kind: entry.kind,
    artifactId: entry.artifactId,
    artifactType: entry.artifactType,
    summary: truncate(entry.text),
    score,
    matchedTerms,
    evidence: entry.evidence,
  }));

  return {
    query: input.query,
    resultCount: results.length,
    results,
    ...(results.length === 0
      ? { note: "No matching context entries. Try terms from list_available_artifacts output." }
      : {}),
  };
}

const outputSchema = {
  query: z.string(),
  resultCount: z.number().int(),
  results: z.array(
    z.object({
      name: z.string(),
      kind: z.enum(["glossary_term", "architecture_component", "flow"]),
      artifactId: z.string(),
      artifactType: z.enum(["glossary", "architecture", "flow_map"]),
      summary: z.string(),
      score: z.number(),
      matchedTerms: z.array(z.string()),
      evidence: z.array(EvidenceOutputSchema),
    }),
  ),
  note: z.string().optional(),
};

export function registerSearchCodebaseContext(
  server: McpServer,
  store: ArtifactStore,
  config: ServerConfig,
): void {
  server.registerTool(
    "search_codebase_context",
    {
      title: "Search codebase context",
      description:
        "Keyword-search the loaded Open Mind context (glossary terms, architecture components, flows). Returns ranked entries, each with file:line evidence from the analyzed codebase.",
      inputSchema: {
        query: z.string().min(1).describe("Free-text search query, e.g. 'idempotency duplicate orders'"),
        maxResults: z
          .number()
          .int()
          .min(1)
          .max(20)
          .optional()
          .describe("Maximum number of results (default 5)"),
      },
      outputSchema,
    },
    async (input) => jsonToolResult(searchCodebaseContext(store, config, input)),
  );
}
