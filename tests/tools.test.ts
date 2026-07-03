import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { buildContextEntries } from "../src/artifacts/artifact-loader";
import type { ArtifactStore } from "../src/artifacts/artifact-types";
import { sampleArtifacts } from "../src/artifacts/sample-artifacts";
import { loadConfig } from "../src/config";
import { createServer } from "../src/server";
import { explainArchitectureComponent } from "../src/tools/explain-architecture-component";
import { getSymbolEvidence } from "../src/tools/get-symbol-evidence";
import { listAvailableArtifacts } from "../src/tools/list-available-artifacts";
import { searchCodebaseContext } from "../src/tools/search-codebase-context";
import { validateClaimAgainstSources } from "../src/tools/validate-claim-against-sources";

const config = loadConfig({});
const store: ArtifactStore = {
  source: "embedded-samples",
  artifacts: sampleArtifacts,
  entries: buildContextEntries(sampleArtifacts),
  warnings: [],
};

describe("list_available_artifacts", () => {
  it("lists every artifact with type and entry count", () => {
    const result = listAvailableArtifacts(store);
    expect(result.artifactCount).toBe(3);
    expect(result.artifacts.map((artifact) => artifact.type).sort()).toEqual([
      "architecture",
      "flow_map",
      "glossary",
    ]);
    const glossary = result.artifacts.find((artifact) => artifact.type === "glossary");
    expect(glossary?.entryCount).toBe(4);
  });
});

describe("search_codebase_context", () => {
  it("returns ranked matches with file:line evidence", () => {
    const result = searchCodebaseContext(store, config, {
      query: "idempotency duplicate orders",
    });
    expect(result.resultCount).toBeGreaterThan(0);
    const top = result.results[0];
    expect(top?.name).toBe("IdempotencyKey");
    expect(top?.evidence[0]?.filePath).toBe("src/api/middleware/idempotency.ts");
    expect(top?.evidence[0]?.startLine).toBe(12);
  });

  it("returns an empty result set for unknown topics", () => {
    const result = searchCodebaseContext(store, config, { query: "kubernetes ingress annotations" });
    expect(result.resultCount).toBe(0);
    expect(result.results).toEqual([]);
    expect(result.note).toBeDefined();
  });

  it("respects maxResults", () => {
    const result = searchCodebaseContext(store, config, { query: "order", maxResults: 2 });
    expect(result.results.length).toBeLessThanOrEqual(2);
  });
});

describe("get_symbol_evidence", () => {
  it("returns evidence for a known symbol", () => {
    const result = getSymbolEvidence(store, "RetryPolicy");
    expect(result.found).toBe(true);
    const evidence = result.matches[0]?.evidence[0];
    expect(evidence?.filePath).toBe("src/webhooks/retry-policy.ts");
    expect(evidence?.startLine).toBe(6);
    expect(evidence?.snippet).toContain("RETRY_DELAYS_MS");
    expect(evidence?.confidence).toBeGreaterThan(0);
  });

  it("matches aliases case-insensitively", () => {
    const result = getSymbolEvidence(store, "backoff policy");
    expect(result.found).toBe(true);
    expect(result.matches[0]?.name).toBe("RetryPolicy");
  });

  it("returns found=false with suggestions for unknown symbols", () => {
    const result = getSymbolEvidence(store, "OrderService");
    expect(result.found).toBe(false);
    expect(result.matches).toEqual([]);
    expect(result.suggestions.length).toBeGreaterThan(0);
  });
});

describe("explain_architecture_component", () => {
  it("explains a known component with evidence and related flows", () => {
    const result = explainArchitectureComponent(store, "WebhookDispatcher");
    expect(result.found).toBe(true);
    expect(result.explanation).toContain("exponential backoff");
    expect(result.evidence?.[0]?.filePath).toBe("src/webhooks/webhook-dispatcher.ts");
    expect(result.relatedFlows).toContain("webhook_delivery_flow");
  });

  it("does not invent unknown components", () => {
    const result = explainArchitectureComponent(store, "BillingEngine");
    expect(result.found).toBe(false);
    expect(result.explanation).toBeUndefined();
    expect(result.availableComponents).toContain("PaymentGateway");
  });
});

describe("validate_claim_against_sources", () => {
  it("supports a claim that matches the sources, with citations", () => {
    const result = validateClaimAgainstSources(
      store,
      config,
      "The WebhookDispatcher retries failed deliveries with exponential backoff.",
    );
    expect(result.verdict).toBe("supported");
    expect(result.evidence.length).toBeGreaterThan(0);
    expect(result.evidence[0]?.filePath).toBeDefined();
    expect(result.evidence[0]?.startLine).toBeGreaterThan(0);
  });

  it("marks a claim about a known entity but unknown behavior as unsupported", () => {
    const result = validateClaimAgainstSources(
      store,
      config,
      "The PaymentGateway writes card numbers to Postgres.",
    );
    expect(result.verdict).toBe("unsupported");
    expect(result.evidence).toEqual([]);
    expect(result.relatedEntries).toContain("PaymentGateway");
  });

  it("returns insufficient_evidence for claims outside the sources", () => {
    const result = validateClaimAgainstSources(
      store,
      config,
      "The deployment pipeline signs container images with cosign.",
    );
    expect(result.verdict).toBe("insufficient_evidence");
    expect(result.evidence).toEqual([]);
  });

  it("returns insufficient_evidence for vague claims", () => {
    const result = validateClaimAgainstSources(store, config, "It works.");
    expect(result.verdict).toBe("insufficient_evidence");
  });

  it("never returns supported without evidence", () => {
    const claims = [
      "The WebhookDispatcher retries failed deliveries with exponential backoff.",
      "The PaymentGateway writes card numbers to Postgres.",
      "The deployment pipeline signs container images with cosign.",
      "Orders are validated.",
    ];
    for (const claim of claims) {
      const result = validateClaimAgainstSources(store, config, claim);
      if (result.verdict === "supported") {
        expect(result.evidence.length).toBeGreaterThan(0);
      } else {
        expect(result.evidence).toEqual([]);
      }
    }
  });
});

describe("MCP server integration (in-memory transport)", () => {
  async function connectedClient(): Promise<Client> {
    const server = createServer(config, store);
    const client = new Client({ name: "test-client", version: "0.0.1" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);
    return client;
  }

  it("exposes all five tools", async () => {
    const client = await connectedClient();
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "explain_architecture_component",
      "get_symbol_evidence",
      "list_available_artifacts",
      "search_codebase_context",
      "validate_claim_against_sources",
    ]);
    await client.close();
  });

  it("returns structured content over the protocol", async () => {
    const client = await connectedClient();

    const list = await client.callTool({ name: "list_available_artifacts", arguments: {} });
    expect(list.isError).toBeFalsy();
    expect((list.structuredContent as { artifactCount: number }).artifactCount).toBe(3);

    const search = await client.callTool({
      name: "search_codebase_context",
      arguments: { query: "idempotency" },
    });
    const searchPayload = search.structuredContent as {
      results: Array<{ evidence: Array<{ filePath: string }> }>;
    };
    expect(searchPayload.results[0]?.evidence[0]?.filePath).toContain("idempotency");

    const verdict = await client.callTool({
      name: "validate_claim_against_sources",
      arguments: { claim: "The PaymentGateway writes card numbers to Postgres." },
    });
    expect((verdict.structuredContent as { verdict: string }).verdict).toBe("unsupported");

    // The text block mirrors structuredContent for text-only MCP clients.
    const content = verdict.content as Array<{ type: string; text: string }>;
    expect(JSON.parse(content[0]!.text).verdict).toBe("unsupported");

    await client.close();
  });
});
