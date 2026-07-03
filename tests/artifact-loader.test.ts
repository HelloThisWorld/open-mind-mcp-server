import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  ArtifactLoadError,
  buildContextEntries,
  loadArtifactStore,
  nameTokens,
  tokenize,
} from "../src/artifacts/artifact-loader";
import { SAMPLE_ARTIFACTS_DIR } from "../src/config";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "open-mind-artifacts-"));
  tempDirs.push(dir);
  return dir;
}

/** Copy the bundled sample artifacts into a temp dir we can mutate. */
function copySamples(): string {
  const dir = makeTempDir();
  for (const file of readdirSync(SAMPLE_ARTIFACTS_DIR)) {
    copyFileSync(join(SAMPLE_ARTIFACTS_DIR, file), join(dir, file));
  }
  return dir;
}

function patchJson(dir: string, file: string, patch: (doc: any) => void): void {
  const path = join(dir, file);
  const doc = JSON.parse(readFileSync(path, "utf8"));
  patch(doc);
  writeFileSync(path, JSON.stringify(doc, null, 2));
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("tokenize", () => {
  it("lowercases, drops stopwords, and singularizes", () => {
    expect(tokenize("The EventPublisher retries failed deliveries")).toEqual([
      "eventpublisher",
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
  it("includes camelCase parts", () => {
    const tokens = nameTokens("IdempotencyKey");
    expect(tokens.has("idempotencykey")).toBe(true);
    expect(tokens.has("idempotency")).toBe(true);
    expect(tokens.has("key")).toBe(true);
  });
});

describe("loadArtifactStore", () => {
  it("loads the bundled sample artifacts", () => {
    const store = loadArtifactStore(SAMPLE_ARTIFACTS_DIR);
    expect(store.manifest.schemaVersion).toBe("1.0.0");
    expect(store.manifest.generator.name).toBe("open-mind");
    expect(store.manifest.repository.name).toBe("sample-repo");
    expect(store.glossary.entries.length).toBeGreaterThanOrEqual(5);
    expect(store.architecture.components.length).toBeGreaterThanOrEqual(3);
    expect(store.flows.flows.length).toBeGreaterThanOrEqual(1);
    expect(store.sourceIndex.files.length).toBeGreaterThanOrEqual(10);
    expect(store.warnings).toEqual([]);
  });

  it("builds one context entry per term, component, flow, and source symbol", () => {
    const store = loadArtifactStore(SAMPLE_ARTIFACTS_DIR);
    const symbolCount = store.sourceIndex.files.reduce(
      (sum, file) => sum + file.symbols.length,
      0,
    );
    expect(store.entries.length).toBe(
      store.glossary.entries.length +
        store.architecture.components.length +
        store.flows.flows.length +
        symbolCount,
    );
    // every indexed entry keeps its evidence
    expect(store.entries.every((entry) => entry.evidence.length >= 1)).toBe(true);
  });

  it("fails with a clear error when the directory does not exist", () => {
    expect(() => loadArtifactStore(join(tmpdir(), "definitely-missing-artifacts")))
      .toThrowError(/Artifacts directory not found/);
  });

  it("fails with a clear error when manifest.json is missing", () => {
    const dir = copySamples();
    unlinkSync(join(dir, "manifest.json"));
    expect(() => loadArtifactStore(dir)).toThrowError(/manifest\.json not found/);
  });

  it("fails with a clear error when a referenced artifact file is missing", () => {
    const dir = copySamples();
    unlinkSync(join(dir, "glossary.json"));
    expect(() => loadArtifactStore(dir)).toThrowError(
      /glossary\.json.*missing|missing: glossary\.json/,
    );
  });

  it("rejects an unsupported major schema version in the manifest", () => {
    const dir = copySamples();
    patchJson(dir, "manifest.json", (doc) => {
      doc.schemaVersion = "2.0.0";
    });
    expect(() => loadArtifactStore(dir)).toThrowError(
      /unsupported artifact schema version "2\.0\.0".*supports schema version 1\.x/,
    );
  });

  it("accepts any 1.x minor schema version", () => {
    const dir = copySamples();
    patchJson(dir, "manifest.json", (doc) => {
      doc.schemaVersion = "1.4.2";
    });
    expect(() => loadArtifactStore(dir)).not.toThrow();
  });

  it("rejects an unsupported major schema version in an artifact file", () => {
    const dir = copySamples();
    patchJson(dir, "flows.json", (doc) => {
      doc.schemaVersion = "3.0.0";
    });
    expect(() => loadArtifactStore(dir)).toThrowError(/flows\.json.*unsupported/);
  });

  it("rejects artifacts that do not match the schema", () => {
    const dir = copySamples();
    patchJson(dir, "glossary.json", (doc) => {
      doc.entries[0].evidence = []; // evidence is mandatory for glossary entries
    });
    expect(() => loadArtifactStore(dir)).toThrowError(/glossary\.json.*schema/);
  });

  it("throws ArtifactLoadError instances", () => {
    const dir = copySamples();
    unlinkSync(join(dir, "manifest.json"));
    try {
      loadArtifactStore(dir);
      expect.unreachable("loadArtifactStore should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(ArtifactLoadError);
    }
  });

  it("collects citation warnings without failing the load", () => {
    const dir = copySamples();
    patchJson(dir, "glossary.json", (doc) => {
      doc.entries[0].evidence[0].file = "../outside/etc/passwd";
    });
    const store = loadArtifactStore(dir);
    expect(store.warnings.length).toBeGreaterThan(0);
    expect(store.warnings[0]).toMatch(/must not contain/);
  });
});

describe("buildContextEntries", () => {
  it("derives source entries with the file path as evidence", () => {
    const store = loadArtifactStore(SAMPLE_ARTIFACTS_DIR);
    const entries = buildContextEntries(store);
    const createOrder = entries.find(
      (entry) => entry.type === "source" && entry.name === "createOrder",
    );
    expect(createOrder).toBeDefined();
    expect(createOrder!.evidence[0]!.file).toBe("src/services/order-service.ts");
    expect(createOrder!.evidence[0]!.line).toBeGreaterThan(0);
  });
});
