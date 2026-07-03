import type { Evidence, OpenMindArtifact } from "../artifacts/artifact-types.js";

/**
 * Citation policy checks that go beyond structural (zod) validation.
 *
 * The artifact loader rejects any artifact that fails these checks, so every
 * evidence record served by a tool is guaranteed to carry a usable
 * file:line citation.
 */

export interface CitationIssue {
  /** Where in the artifact the problem was found, e.g. "entries[2].evidence[0]". */
  location: string;
  message: string;
}

const ABSOLUTE_PATH = /^(?:[a-zA-Z]:)?[\\/]/;

export function validateEvidence(evidence: Evidence, location: string): CitationIssue[] {
  const issues: CitationIssue[] = [];
  const { filePath, startLine, endLine, snippet, confidence } = evidence;

  if (filePath.trim().length === 0) {
    issues.push({ location, message: "filePath must not be empty" });
  } else if (ABSOLUTE_PATH.test(filePath)) {
    issues.push({
      location,
      message: `filePath must be relative to the analyzed repository root, got "${filePath}"`,
    });
  } else if (filePath.split(/[\\/]/).includes("..")) {
    issues.push({ location, message: `filePath must not contain "..", got "${filePath}"` });
  }

  if (!Number.isInteger(startLine) || startLine < 1) {
    issues.push({ location, message: `startLine must be a positive integer, got ${startLine}` });
  }
  if (endLine !== undefined) {
    if (!Number.isInteger(endLine) || endLine < 1) {
      issues.push({ location, message: `endLine must be a positive integer, got ${endLine}` });
    } else if (endLine < startLine) {
      issues.push({ location, message: `endLine (${endLine}) must be >= startLine (${startLine})` });
    }
  }

  if (snippet.trim().length === 0) {
    issues.push({ location, message: "snippet must not be empty or whitespace-only" });
  }

  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
    issues.push({ location, message: `confidence must be within [0, 1], got ${confidence}` });
  }

  return issues;
}

function validateEvidenceList(evidence: Evidence[], location: string): CitationIssue[] {
  if (evidence.length === 0) {
    return [{ location, message: "at least one evidence record is required" }];
  }
  return evidence.flatMap((item, i) => validateEvidence(item, `${location}[${i}]`));
}

/** Validate every citation in an artifact. Returns an empty array when the artifact is clean. */
export function validateArtifactCitations(artifact: OpenMindArtifact): CitationIssue[] {
  switch (artifact.type) {
    case "glossary":
      return artifact.entries.flatMap((entry, i) =>
        validateEvidenceList(entry.evidence, `entries[${i}].evidence`),
      );
    case "architecture":
      return artifact.components.flatMap((component, i) =>
        validateEvidenceList(component.evidence, `components[${i}].evidence`),
      );
    case "flow_map":
      return artifact.flows.flatMap((flow, i) =>
        flow.steps.flatMap((step, j) =>
          validateEvidenceList(step.evidence, `flows[${i}].steps[${j}].evidence`),
        ),
      );
  }
}
