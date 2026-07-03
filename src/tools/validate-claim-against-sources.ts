import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ArtifactStore } from "../artifacts/artifact-types.js";
import type { ServerConfig } from "../config.js";
import { validateClaim } from "../validation/claim-validator.js";
import { ConfidenceOutputSchema, EvidenceOutputSchema, registerJsonTool } from "./shared.js";

export interface ValidateClaimResult {
  status: "supported" | "unsupported" | "insufficient_evidence";
  claim: string;
  matchedTerms: string[];
  evidence: Array<{ file: string; line: number; snippet: string }>;
  reason: string;
  confidence: "high" | "medium" | "low";
}

export function validateClaimAgainstSources(
  store: ArtifactStore,
  config: ServerConfig,
  claim: string,
): ValidateClaimResult {
  const result = validateClaim(store, claim, {
    supportThreshold: config.supportThreshold,
    relevanceThreshold: config.relevanceThreshold,
  });
  return { claim, ...result };
}

const outputSchema = {
  status: z.enum(["supported", "unsupported", "insufficient_evidence"]),
  claim: z.string(),
  matchedTerms: z.array(z.string()),
  evidence: z.array(EvidenceOutputSchema),
  reason: z.string(),
  confidence: ConfidenceOutputSchema,
};

export function registerValidateClaimAgainstSources(
  server: McpServer,
  store: ArtifactStore,
  config: ServerConfig,
): void {
  registerJsonTool(
    server,
    store,
    "validate_claim_against_sources",
    {
      title: "Validate a claim against the sources",
      description:
        "Deterministically check a natural-language claim about the codebase against the loaded artifacts. Returns status=supported with file:line evidence, status=unsupported when the artifacts describe the claim's subject but not the claimed behavior, or status=insufficient_evidence when the sources do not cover the subject. Evidence is never invented.",
      inputSchema: {
        claim: z
          .string()
          .min(1)
          .describe(
            'The claim to check, e.g. "The EventPublisher retries failed deliveries with exponential backoff."',
          ),
      },
      outputSchema,
    },
    ({ claim }: { claim: string }) => validateClaimAgainstSources(store, config, claim),
  );
}
