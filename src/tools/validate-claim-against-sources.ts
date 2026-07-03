import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ArtifactStore } from "../artifacts/artifact-types.js";
import type { ServerConfig } from "../config.js";
import {
  validateClaim,
  type ClaimValidationResult,
} from "../validation/claim-validator.js";
import { EvidenceOutputSchema, jsonToolResult } from "./shared.js";

export function validateClaimAgainstSources(
  store: ArtifactStore,
  config: ServerConfig,
  claim: string,
): ClaimValidationResult {
  return validateClaim(store, claim, {
    supportThreshold: config.supportThreshold,
    relevanceThreshold: config.relevanceThreshold,
  });
}

const outputSchema = {
  claim: z.string(),
  verdict: z.enum(["supported", "unsupported", "insufficient_evidence"]),
  termCoverage: z.number(),
  matchedTerms: z.array(z.string()),
  missingTerms: z.array(z.string()),
  relatedEntries: z.array(z.string()),
  evidence: z.array(EvidenceOutputSchema.extend({ citedFor: z.string() })),
  reasoning: z.string(),
};

export function registerValidateClaimAgainstSources(
  server: McpServer,
  store: ArtifactStore,
  config: ServerConfig,
): void {
  server.registerTool(
    "validate_claim_against_sources",
    {
      title: "Validate a claim against sources",
      description:
        "Check a natural-language claim about the codebase against the loaded Open Mind artifacts. Returns a verdict of supported (with file:line evidence), unsupported (relevant sources exist but do not back the claim), or insufficient_evidence (the sources do not cover the claim's subject). Matching is lexical, not semantic — see the README for limits.",
      inputSchema: {
        claim: z
          .string()
          .min(1)
          .describe(
            "A single factual claim to verify, e.g. 'The WebhookDispatcher retries failed deliveries with exponential backoff.'",
          ),
      },
      outputSchema,
    },
    async ({ claim }) => jsonToolResult(validateClaimAgainstSources(store, config, claim)),
  );
}
