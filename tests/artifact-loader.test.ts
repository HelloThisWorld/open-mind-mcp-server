import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildContextEntries,
  loadArtifacts,
  loadArtifactsFromDir,
  nameTokens,
  tokenize,
} from "../src/artifacts/artifact-loader";
import { sampleArtifacts } from "../src/artifacts/sample-artifacts";
import { DEFAULT_ARTIFACTS_DIR } from "../src/config";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "open-mind-artifacts-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("tokenize", () => {
  it("lowercases, drops stopwords, and singularizes", () => {
    expect(tokenize("The WebhookDispatcher retries failed deliveries")).toEqual([
      "webhookdispatcher",
      "retry",
      "failed",
      "delivery",
    ]);
  });

  it("keeps compound identifiers whole", () => {
    expect(tokenize("PaymentGateway")).toEqual(["paymentgateway"]);
  });
});

describe("nameTokens", () => {
  it("includes camelCase parts and aliases", () => {
    const tokens = nameTokens("IdempotencyKey", ["Idempotency-Key header"]);
    expect(tokens.has("idempotencykey")).toBe(true);
    expect(tokens.has("idempotency")).toBe(true);
    expect(tokens.has("key")).toBe(true);
    expect(tokens.has("header")).toBe(true);
  });
});

describe("loadArtifacts", () => {
  it("loads the bundled example artifacts", () => {
    const store = loadArtifacts(DEFAULT_ARTIFACTS_DIR);
    expect(store.source).toBe(DEFAULT_ARTIFACTS_DIR);
    expect(store.warnings).toEqual([]);
    expect(store.artifacts).toHaveLength(3);
    expect(store.artifacts.map((artifact) => artifact.type).sort()).toEqual([
      "architecture",
      "flow_map",
      "glossary",
    ]);
    expect(store.entries.length).toBeGreaterThan(0);
    for (const entry of store.entries) {
      expect(entry.evidence.length).toBeGreaterThan(0);
    }
  });

  it("keeps the bundled examples in sync with the embedded samples", () => {
    const store = loadArtifacts(DEFAULT_ARTIFACTS_DIR);
    const fromDisk = [...store.artifacts].sort((a, b) => a.id.localeCompare(b.id));
    const embedded = [...sampleArtifacts].sort((a, b) => a.id.localeCompare(b.id));
    expect(fromDisk).toEqual(embedded);
  });

  it("falls back to embedded samples when the directory is missing", () => {
    const store = loadArtifacts(join(tmpdir(), "definitely-does-not-exist-2f9a"));
    expect(store.source).toBe("embedded-samples");
    expect(store.artifacts).toHaveLength(sampleArtifacts.length);
    expect(store.warnings.some((warning) => warning.includes("not found"))).toBe(true);
  });

  it("falls back to embedded samples when the directory has no valid artifacts", () => {
    const dir = makeTempDir();
    writeFileSync(join(dir, "broken.json"), "{ not json", "utf8");
    const store = loadArtifacts(dir);
    expect(store.source).toBe("embedded-samples");
    expect(store.warnings.some((warning) => warning.includes("invalid JSON"))).toBe(true);
  });
});

describe("loadArtifactsFromDir", () => {
  it("rejects artifacts that fail schema validation", () => {
    const dir = makeTempDir();
    writeFileSync(
      join(dir, "bad-schema.json"),
      JSON.stringify({ id: "x", type: "glossary" }),
      "utf8",
    );
    const { artifacts, warnings } = loadArtifactsFromDir(dir);
    expect(artifacts).toEqual([]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("does not match the artifact schema");
  });

  it("rejects artifacts that violate citation policy", () => {
    const dir = makeTempDir();
    const artifact = {
      id: "glossary-bad-citation",
      type: "glossary",
      title: "Bad citation",
      sourceRepo: "example/repo",
      generatedAt: "2026-01-01T00:00:00Z",
      generator: "open-mind@0.0.0",
      entries: [
        {
          term: "Thing",
          definition: "A thing.",
          evidence: [
            {
              // Absolute path: structurally valid but violates citation policy.
              filePath: "C:/somewhere/thing.ts",
              startLine: 1,
              snippet: "const thing = 1;",
              confidence: 0.9,
            },
          ],
        },
      ],
    };
    writeFileSync(join(dir, "bad-citation.json"), JSON.stringify(artifact), "utf8");
    const { artifacts, warnings } = loadArtifactsFromDir(dir);
    expect(artifacts).toEqual([]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("citation policy");
  });

  it("skips duplicate artifact ids", () => {
    const dir = makeTempDir();
    const [glossary] = sampleArtifacts;
    writeFileSync(join(dir, "a.json"), JSON.stringify(glossary), "utf8");
    writeFileSync(join(dir, "b.json"), JSON.stringify(glossary), "utf8");
    const { artifacts, warnings } = loadArtifactsFromDir(dir);
    expect(artifacts).toHaveLength(1);
    expect(warnings.some((warning) => warning.includes("duplicate artifact id"))).toBe(true);
  });
});

describe("buildContextEntries", () => {
  it("creates one entry per term, component, and flow", () => {
    const entries = buildContextEntries(sampleArtifacts);
    const byKind = new Map<string, number>();
    for (const entry of entries) {
      byKind.set(entry.kind, (byKind.get(entry.kind) ?? 0) + 1);
    }
    expect(byKind.get("glossary_term")).toBe(4);
    expect(byKind.get("architecture_component")).toBe(5);
    expect(byKind.get("flow")).toBe(2);
  });

  it("aggregates flow step evidence onto the flow entry", () => {
    const entries = buildContextEntries(sampleArtifacts);
    const checkout = entries.find((entry) => entry.name === "order_checkout_flow");
    expect(checkout).toBeDefined();
    expect(checkout!.evidence.length).toBeGreaterThanOrEqual(5);
  });
});
