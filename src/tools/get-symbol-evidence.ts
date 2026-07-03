import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { nameTokens } from "../artifacts/artifact-loader.js";
import type { ArtifactStore, ContextEntry, Evidence } from "../artifacts/artifact-types.js";
import { EvidenceOutputSchema, jsonToolResult } from "./shared.js";

export interface SymbolEvidenceMatch {
  name: string;
  kind: ContextEntry["kind"];
  artifactId: string;
  evidence: Evidence[];
}

export interface SymbolEvidenceResult {
  symbol: string;
  found: boolean;
  matchCount: number;
  matches: SymbolEvidenceMatch[];
  /** Names of near-miss entries, offered only when nothing matched. */
  suggestions: string[];
}

function matchesSymbol(entry: ContextEntry, symbol: string, symbolTokens: string[]): boolean {
  const normalized = symbol.trim().toLowerCase();
  if (entry.name.toLowerCase() === normalized) {
    return true;
  }
  if (entry.aliases.some((alias) => alias.toLowerCase() === normalized)) {
    return true;
  }
  return symbolTokens.length > 0 && symbolTokens.every((token) => entry.nameTokens.has(token));
}

export function getSymbolEvidence(store: ArtifactStore, symbol: string): SymbolEvidenceResult {
  // Tokenize like an entry name (camelCase-aware) so "OrderService" can
  // still suggest OrderApi and InventoryService via its parts.
  const symbolTokens = [...nameTokens(symbol)];
  const matches = store.entries
    .filter((entry) => matchesSymbol(entry, symbol, symbolTokens))
    .map((entry) => ({
      name: entry.name,
      kind: entry.kind,
      artifactId: entry.artifactId,
      evidence: entry.evidence,
    }));

  let suggestions: string[] = [];
  if (matches.length === 0 && symbolTokens.length > 0) {
    suggestions = store.entries
      .map((entry) => ({
        name: entry.name,
        shared: symbolTokens.filter((token) => entry.nameTokens.has(token)).length,
      }))
      .filter(({ shared }) => shared > 0)
      .sort((a, b) => b.shared - a.shared || a.name.localeCompare(b.name))
      .slice(0, 5)
      .map(({ name }) => name);
  }

  return {
    symbol,
    found: matches.length > 0,
    matchCount: matches.length,
    matches,
    suggestions,
  };
}

const outputSchema = {
  symbol: z.string(),
  found: z.boolean(),
  matchCount: z.number().int(),
  matches: z.array(
    z.object({
      name: z.string(),
      kind: z.enum(["glossary_term", "architecture_component", "flow"]),
      artifactId: z.string(),
      evidence: z.array(EvidenceOutputSchema),
    }),
  ),
  suggestions: z.array(z.string()),
};

export function registerGetSymbolEvidence(server: McpServer, store: ArtifactStore): void {
  server.registerTool(
    "get_symbol_evidence",
    {
      title: "Get evidence for a symbol or term",
      description:
        "Look up a symbol, term, or component name and return its source evidence: file path, line range, verbatim snippet, and extraction confidence. Returns found=false with suggestions when the symbol is not covered by the loaded artifacts.",
      inputSchema: {
        symbol: z.string().min(1).describe("Symbol or term to look up, e.g. 'RetryPolicy'"),
      },
      outputSchema,
    },
    async ({ symbol }) => jsonToolResult(getSymbolEvidence(store, symbol)),
  );
}
