import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { loadArtifactStore } from "../src/artifacts/artifact-loader";
import { loadConfig, SAMPLE_ARTIFACTS_DIR } from "../src/config";
import { createServer } from "../src/server";
import { explainArchitectureComponent } from "../src/tools/explain-architecture-component";
import { getSymbolEvidence } from "../src/tools/get-symbol-evidence";
import { listAvailableArtifacts } from "../src/tools/list-available-artifacts";
import { searchCodebaseContext } from "../src/tools/search-codebase-context";
import { validateClaimAgainstSources } from "../src/tools/validate-claim-against-sources";

const config = loadConfig({});
const store = loadArtifactStore(SAMPLE_ARTIFACTS_DIR);

describe("list_available_artifacts", () => {
  it("returns artifact metadata with entry counts and the repository", () => {
    const result = listAvailableArtifacts(store);
    expect(result.status).toBe("ok");
    expect(result.artifacts.map((artifact) => artifact.type).sort()).toEqual([
      "architecture",
      "flows",
      "glossary",
      "source-index",
    ]);
    const glossary = result.artifacts.find((artifact) => artifact.type === "glossary");
    expect(glossary?.file).toBe("glossary.json");
    expect(glossary?.entryCount).toBe(store.glossary.entries.length);
    expect(result.repository.name).toBe("sample-repo");
    expect(result.repository.commit).toBeNull();
  });
});

describe("search_codebase_context", () => {
  it("returns ranked matches with file:line evidence", () => {
    const result = searchCodebaseContext(store, config, { query: "payment retry backoff" });
    expect(result.status).toBe("ok");
    expect(result.results.length).toBeGreaterThan(0);
    const names = result.results.map((entry) => entry.name);
    expect(names).toContain("RetryPolicy");
    for (const entry of result.results) {
      expect(entry.evidence.length).toBeGreaterThan(0);
      expect(entry.evidence[0]!.file).toBeTruthy();
      expect(entry.evidence[0]!.line).toBeGreaterThan(0);
      expect(entry.evidence[0]!.snippet).toBeTruthy();
      expect(["high", "medium", "low"]).toContain(entry.confidence);
    }
  });

  it("returns status=no_results for unknown topics", () => {
    const result = searchCodebaseContext(store, config, {
      query: "kubernetes ingress annotations",
    });
    expect(result.status).toBe("no_results");
    expect(result.results).toEqual([]);
  });

  it("respects the limit parameter", () => {
    const result = searchCodebaseContext(store, config, { query: "order", limit: 2 });
    expect(result.results.length).toBeLessThanOrEqual(2);
  });
});

describe("get_symbol_evidence", () => {
  it("returns supported with evidence for a known glossary term", () => {
    const result = getSymbolEvidence(store, "RetryPolicy");
    expect(result.status).toBe("supported");
    expect(result.evidence.length).toBeGreaterThan(0);
    expect(result.evidence[0]!.file).toBe("docs/GLOSSARY.md");
    expect(result.evidence[0]!.line).toBeGreaterThan(0);
    expect(result.evidence[0]!.snippet).toContain("RetryPolicy");
    expect(result.confidence).toBe("high");
  });

  it("returns supported for a known source symbol", () => {
    const result = getSymbolEvidence(store, "createOrder");
    expect(result.status).toBe("supported");
    expect(result.evidence[0]!.file).toBe("src/services/order-service.ts");
  });

  it("matches case-insensitively", () => {
    const result = getSymbolEvidence(store, "retrypolicy");
    expect(result.status).toBe("supported");
  });

  it("returns insufficient_evidence with empty evidence for unknown symbols", () => {
    const result = getSymbolEvidence(store, "QuantumFluxCapacitor");
    expect(result.status).toBe("insufficient_evidence");
    expect(result.evidence).toEqual([]);
    expect(result.confidence).toBe("low");
  });
});

describe("explain_architecture_component", () => {
  it("explains a known component with evidence and responsibilities", () => {
    const result = explainArchitectureComponent(store, "src/events");
    expect(result.status).toBe("supported");
    expect(result.answer).toContain("src/events");
    expect(result.responsibilities.length).toBeGreaterThan(0);
    expect(result.evidence.length).toBeGreaterThan(0);
    expect(result.evidence[0]!.file).toBeTruthy();
    expect(result.evidence[0]!.line).toBeGreaterThan(0);
  });

  it("does not invent unknown components and names the known ones", () => {
    const result = explainArchitectureComponent(store, "BillingEngine");
    expect(result.status).toBe("insufficient_evidence");
    expect(result.evidence).toEqual([]);
    expect(result.responsibilities).toEqual([]);
    expect(result.answer).toContain("do not describe");
    expect(result.answer).toContain("src/events");
  });
});

describe("validate_claim_against_sources", () => {
  it("supports a claim that matches the sources, with citations", () => {
    const result = validateClaimAgainstSources(
      store,
      config,
      "The EventPublisher retries failed deliveries and parks exhausted events in the dead letter queue.",
    );
    expect(result.status).toBe("supported");
    expect(result.evidence.length).toBeGreaterThan(0);
    expect(result.evidence[0]!.file).toBeTruthy();
    expect(result.evidence[0]!.line).toBeGreaterThan(0);
    expect(result.matchedTerms).toContain("EventPublisher");
  });

  it("marks a claim about a known entity but unknown behavior as unsupported", () => {
    const result = validateClaimAgainstSources(
      store,
      config,
      "The PaymentGateway writes cardholder data to Postgres.",
    );
    expect(result.status).toBe("unsupported");
    expect(result.evidence).toEqual([]);
    expect(result.matchedTerms).toContain("PaymentGateway");
    expect(result.reason).toContain("never mention");
  });

  it("returns insufficient_evidence for claims outside the sources", () => {
    const result = validateClaimAgainstSources(
      store,
      config,
      "The deployment pipeline signs container images with cosign.",
    );
    expect(result.status).toBe("insufficient_evidence");
    expect(result.evidence).toEqual([]);
  });

  it("returns insufficient_evidence for vague claims", () => {
    const result = validateClaimAgainstSources(store, config, "It works.");
    expect(result.status).toBe("insufficient_evidence");
  });

  it("never returns supported without evidence", () => {
    const claims = [
      "The EventPublisher retries failed deliveries and parks exhausted events in the dead letter queue.",
      "The PaymentGateway writes cardholder data to Postgres.",
      "The deployment pipeline signs container images with cosign.",
      "Orders are validated.",
    ];
    for (const claim of claims) {
      const result = validateClaimAgainstSources(store, config, claim);
      if (result.status === "supported") {
        expect(result.evidence.length).toBeGreaterThan(0);
      } else {
        expect(result.evidence).toEqual([]);
      }
    }
  });
});

describe("determinism", () => {
  it("returns identical output for identical input across repeated calls", () => {
    const freshStore = loadArtifactStore(SAMPLE_ARTIFACTS_DIR);
    const runs = [store, freshStore].map((s) => ({
      list: listAvailableArtifacts(s),
      search: searchCodebaseContext(s, config, { query: "payment retry backoff" }),
      symbol: getSymbolEvidence(s, "RetryPolicy"),
      component: explainArchitectureComponent(s, "src/events"),
      claim: validateClaimAgainstSources(
        s,
        config,
        "The EventPublisher retries failed deliveries and parks exhausted events in the dead letter queue.",
      ),
    }));
    expect(JSON.stringify(runs[0])).toBe(JSON.stringify(runs[1]));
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
    expect((list.structuredContent as { status: string }).status).toBe("ok");

    const search = await client.callTool({
      name: "search_codebase_context",
      arguments: { query: "idempotency" },
    });
    const searchPayload = search.structuredContent as {
      status: string;
      results: Array<{ evidence: Array<{ file: string }> }>;
    };
    expect(searchPayload.status).toBe("ok");
    expect(searchPayload.results[0]?.evidence[0]?.file).toBeTruthy();

    const verdict = await client.callTool({
      name: "validate_claim_against_sources",
      arguments: { claim: "The PaymentGateway writes cardholder data to Postgres." },
    });
    expect((verdict.structuredContent as { status: string }).status).toBe("unsupported");

    // The text block mirrors structuredContent for text-only MCP clients.
    const content = verdict.content as Array<{ type: string; text: string }>;
    expect(JSON.parse(content[0]!.text).status).toBe("unsupported");

    await client.close();
  });
});
