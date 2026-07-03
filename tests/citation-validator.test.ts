import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadArtifactStore } from "../src/artifacts/artifact-loader";
import type { Evidence } from "../src/artifacts/artifact-types";
import { SAMPLE_ARTIFACTS_DIR } from "../src/config";
import {
  validateEvidenceShape,
  validateStoreCitations,
  verifyEvidenceAgainstSource,
} from "../src/validation/citation-validator";

const validEvidence: Evidence = {
  file: "src/events/retry-policy.ts",
  line: 6,
  snippet: "export const RETRY_DELAYS_MS = [1_000, 4_000, 16_000, 64_000, 256_000];",
};

const tempDirs: string[] = [];

function makeSourceRoot(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "open-mind-sources-"));
  tempDirs.push(dir);
  for (const [path, content] of Object.entries(files)) {
    const full = join(dir, path);
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, content);
  }
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("validateEvidenceShape", () => {
  it("accepts a well-formed citation", () => {
    expect(validateEvidenceShape(validEvidence, "test")).toEqual([]);
  });

  it("rejects an empty file path", () => {
    const issues = validateEvidenceShape({ ...validEvidence, file: "   " }, "test");
    expect(issues.some((issue) => issue.message.includes("empty"))).toBe(true);
  });

  it("rejects absolute file paths", () => {
    for (const file of ["C:/src/a.ts", "/src/a.ts", "\\src\\a.ts"]) {
      const issues = validateEvidenceShape({ ...validEvidence, file }, "test");
      expect(issues.some((issue) => issue.message.includes("relative"))).toBe(true);
    }
  });

  it("rejects paths containing ..", () => {
    const issues = validateEvidenceShape(
      { ...validEvidence, file: "src/../../etc/passwd" },
      "test",
    );
    expect(issues.some((issue) => issue.message.includes(".."))).toBe(true);
  });

  it("rejects non-positive line numbers", () => {
    const issues = validateEvidenceShape({ ...validEvidence, line: 0 }, "test");
    expect(issues.some((issue) => issue.message.includes("positive"))).toBe(true);
  });

  it("rejects whitespace-only snippets", () => {
    const issues = validateEvidenceShape({ ...validEvidence, snippet: "  " }, "test");
    expect(issues.some((issue) => issue.message.includes("snippet"))).toBe(true);
  });
});

describe("verifyEvidenceAgainstSource", () => {
  it("passes when the cited line exists in the local file", () => {
    const root = makeSourceRoot({ "src/a.ts": "line one\nline two\nline three\n" });
    const issues = verifyEvidenceAgainstSource(
      { file: "src/a.ts", line: 3, snippet: "line three" },
      "test",
      root,
    );
    expect(issues).toEqual([]);
  });

  it("warns when the cited line is beyond the end of the file", () => {
    const root = makeSourceRoot({ "src/a.ts": "line one\nline two\n" });
    const issues = verifyEvidenceAgainstSource(
      { file: "src/a.ts", line: 99, snippet: "line ninety-nine" },
      "test",
      root,
    );
    expect(issues.length).toBe(1);
    expect(issues[0]!.message).toMatch(/only \d+ line/);
  });

  it("warns (does not fail) when the source file is unavailable locally", () => {
    const root = makeSourceRoot({});
    const issues = verifyEvidenceAgainstSource(validEvidence, "test", root);
    expect(issues.length).toBe(1);
    expect(issues[0]!.message).toMatch(/not available|shape-only/);
  });
});

describe("validateStoreCitations", () => {
  it("reports zero issues for the bundled sample artifacts (shape-only)", () => {
    const store = loadArtifactStore(SAMPLE_ARTIFACTS_DIR);
    expect(validateStoreCitations(store)).toEqual([]);
  });

  it("verifies citations against a real source tree when provided", () => {
    const store = loadArtifactStore(SAMPLE_ARTIFACTS_DIR);
    // Only one cited file exists locally and it is long enough for any citation
    // into it; every other citation degrades to a shape-only warning.
    const root = makeSourceRoot({
      "docs/GLOSSARY.md": Array.from({ length: 50 }, (_, i) => `line ${i + 1}`).join("\n"),
    });
    const issues = validateStoreCitations(store, root);
    expect(issues.length).toBeGreaterThan(0);
    expect(issues.every((issue) => /not available|only \d+ line/.test(issue.message))).toBe(true);
    expect(issues.some((issue) => issue.message.includes("docs/GLOSSARY.md"))).toBe(false);
  });
});
