import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type {
  ArtifactStore,
  Confidence,
  ContextEntry,
  Evidence,
} from "../artifacts/artifact-types.js";
import { ConfidenceOutputSchema, EvidenceOutputSchema, registerJsonTool } from "./shared.js";

export interface SymbolEvidenceResult {
  status: "supported" | "insufficient_evidence";
  symbol: string;
  evidence: Evidence[];
  confidence: Confidence;
}

const MAX_EVIDENCE = 8;
const CONFIDENCE_RANK: Record<Confidence, number> = { high: 0, medium: 1, low: 2 };

/** Prefer curated glossary/architecture matches over raw index rows. */
const TYPE_PRIORITY: Record<ContextEntry["type"], number> = {
  glossary: 0,
  architecture: 1,
  source: 2,
  flow: 3,
};

export function getSymbolEvidence(store: ArtifactStore, symbol: string): SymbolEvidenceResult {
  const normalized = symbol.trim().toLowerCase();

  const matches = store.entries
    .filter((entry) => entry.name.toLowerCase() === normalized)
    .sort((a, b) => TYPE_PRIORITY[a.type] - TYPE_PRIORITY[b.type]);

  if (matches.length === 0) {
    // Honest miss: no invented evidence, lowest confidence.
    return { status: "insufficient_evidence", symbol, evidence: [], confidence: "low" };
  }

  const seen = new Set<string>();
  const evidence: Evidence[] = [];
  for (const match of matches) {
    for (const item of match.evidence) {
      const key = `${item.file}:${item.line}`;
      if (!seen.has(key)) {
        seen.add(key);
        evidence.push(item);
      }
      if (evidence.length >= MAX_EVIDENCE) {
        break;
      }
    }
    if (evidence.length >= MAX_EVIDENCE) {
      break;
    }
  }

  // The strongest matched entry determines the answer's confidence.
  const confidence = matches
    .map((match) => match.confidence)
    .sort((a, b) => CONFIDENCE_RANK[a] - CONFIDENCE_RANK[b])[0]!;

  return { status: "supported", symbol, evidence, confidence };
}

const outputSchema = {
  status: z.enum(["supported", "insufficient_evidence"]),
  symbol: z.string(),
  evidence: z.array(EvidenceOutputSchema),
  confidence: ConfidenceOutputSchema,
};

export function registerGetSymbolEvidence(server: McpServer, store: ArtifactStore): void {
  registerJsonTool(
    server,
    store,
    "get_symbol_evidence",
    {
      title: "Get evidence for a symbol or term",
      description:
        "Look up a symbol, glossary term, component, or flow by exact name (case-insensitive) and return its file:line evidence with verbatim snippets. Returns status=insufficient_evidence with empty evidence when the loaded artifacts do not cover the symbol — never an invented citation.",
      inputSchema: {
        symbol: z.string().min(1).describe("Symbol or term to look up, e.g. 'RetryPolicy'"),
      },
      outputSchema,
    },
    ({ symbol }: { symbol: string }) => getSymbolEvidence(store, symbol),
  );
}
