import { describe, expect, it } from "vitest";
import type { Evidence } from "../src/artifacts/artifact-types";
import { sampleArtifacts } from "../src/artifacts/sample-artifacts";
import {
  validateArtifactCitations,
  validateEvidence,
} from "../src/validation/citation-validator";

const validEvidence: Evidence = {
  filePath: "src/api/order-api.ts",
  startLine: 31,
  endLine: 38,
  snippet: 'router.post("/orders", idempotency, validate(orderSchema), enqueueOrder);',
  confidence: 0.93,
};

describe("validateEvidence", () => {
  it("accepts a well-formed citation", () => {
    expect(validateEvidence(validEvidence, "test")).toEqual([]);
  });

  it("accepts a single-line citation without endLine", () => {
    const { endLine: _endLine, ...single } = validEvidence;
    expect(validateEvidence(single, "test")).toEqual([]);
  });

  it("rejects an empty file path", () => {
    const issues = validateEvidence({ ...validEvidence, filePath: "   " }, "test");
    expect(issues.some((issue) => issue.message.includes("filePath"))).toBe(true);
  });

  it("rejects absolute file paths", () => {
    for (const filePath of ["C:/src/a.ts", "/src/a.ts", "\\src\\a.ts"]) {
      const issues = validateEvidence({ ...validEvidence, filePath }, "test");
      expect(issues.some((issue) => issue.message.includes("relative"))).toBe(true);
    }
  });

  it("rejects paths containing ..", () => {
    const issues = validateEvidence({ ...validEvidence, filePath: "src/../../etc/passwd" }, "test");
    expect(issues).toHaveLength(1);
  });

  it("rejects non-positive or non-integer line numbers", () => {
    expect(validateEvidence({ ...validEvidence, startLine: 0 }, "test")).not.toEqual([]);
    expect(validateEvidence({ ...validEvidence, startLine: -3 }, "test")).not.toEqual([]);
    expect(validateEvidence({ ...validEvidence, startLine: 1.5 }, "test")).not.toEqual([]);
  });

  it("rejects endLine before startLine", () => {
    const issues = validateEvidence({ ...validEvidence, startLine: 40, endLine: 38 }, "test");
    expect(issues.some((issue) => issue.message.includes(">= startLine"))).toBe(true);
  });

  it("rejects whitespace-only snippets", () => {
    const issues = validateEvidence({ ...validEvidence, snippet: "  \n " }, "test");
    expect(issues.some((issue) => issue.message.includes("snippet"))).toBe(true);
  });

  it("rejects confidence outside [0, 1]", () => {
    expect(validateEvidence({ ...validEvidence, confidence: 1.2 }, "test")).not.toEqual([]);
    expect(validateEvidence({ ...validEvidence, confidence: -0.1 }, "test")).not.toEqual([]);
  });

  it("reports the provided location on issues", () => {
    const issues = validateEvidence({ ...validEvidence, confidence: 2 }, "entries[1].evidence[0]");
    expect(issues[0]?.location).toBe("entries[1].evidence[0]");
  });
});

describe("validateArtifactCitations", () => {
  it("passes every bundled sample artifact", () => {
    for (const artifact of sampleArtifacts) {
      expect(validateArtifactCitations(artifact)).toEqual([]);
    }
  });

  it("locates issues inside nested flow steps", () => {
    const flowMap = sampleArtifacts.find((artifact) => artifact.type === "flow_map");
    if (!flowMap || flowMap.type !== "flow_map") {
      throw new Error("flow_map sample missing");
    }
    const broken = structuredClone(flowMap);
    broken.flows[0]!.steps[0]!.evidence[0]!.confidence = 5;
    const issues = validateArtifactCitations(broken);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.location).toBe("flows[0].steps[0].evidence[0]");
  });
});
