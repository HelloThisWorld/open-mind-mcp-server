import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type {
  ArchitectureArtifact,
  Evidence,
  FlowsArtifact,
  GlossaryArtifact,
  SourceIndexArtifact,
} from "../artifacts/artifact-types.js";

/**
 * Citation policy checks that go beyond structural (zod) validation.
 *
 * Two layers:
 *  1. Shape policy — file paths must be repo-relative and traversal-free,
 *     line numbers positive. (Structural basics are already enforced by zod.)
 *  2. Source verification — when the analyzed source tree is available
 *     locally, the cited line must actually exist in the cited file.
 *
 * Per the contract, none of this fails the server: issues are surfaced as
 * warnings so a store generated on another machine (sources absent) still
 * loads with shape-only validation.
 */

export interface CitationIssue {
  /** Where in the artifacts the problem was found, e.g. "glossary.entries[2].evidence[0]". */
  location: string;
  message: string;
}

const DRIVE_PREFIX = /^[a-zA-Z]:[\\/]/;

/** Shape policy for one evidence record. Empty array = clean. */
export function validateEvidenceShape(evidence: Evidence, location: string): CitationIssue[] {
  const issues: CitationIssue[] = [];
  const { file, line, snippet } = evidence;

  if (file.trim().length === 0) {
    issues.push({ location, message: "evidence file path must not be empty" });
  } else if (isAbsolute(file) || DRIVE_PREFIX.test(file) || file.startsWith("/") || file.startsWith("\\")) {
    issues.push({
      location,
      message: `evidence file path must be relative to the repository root, got "${file}"`,
    });
  } else if (file.split(/[\\/]/).includes("..")) {
    issues.push({ location, message: `evidence file path must not contain "..", got "${file}"` });
  }

  if (!Number.isInteger(line) || line < 1) {
    issues.push({ location, message: `evidence line must be a positive integer, got ${line}` });
  }

  if (snippet.trim().length === 0) {
    issues.push({ location, message: "evidence snippet must not be empty" });
  }

  return issues;
}

/**
 * Verify one evidence record against the local source tree. Only called when
 * a source root is configured; a missing source file is a warning (shape-only
 * validation applies), never a failure.
 */
export function verifyEvidenceAgainstSource(
  evidence: Evidence,
  location: string,
  sourceRoot: string,
): CitationIssue[] {
  const path = join(sourceRoot, evidence.file);
  if (!existsSync(path)) {
    return [
      {
        location,
        message:
          `cited source file "${evidence.file}" is not available under ${sourceRoot}; ` +
          `shape-only validation applied`,
      },
    ];
  }
  let lineCount: number;
  try {
    lineCount = readFileSync(path, "utf8").split("\n").length;
  } catch {
    return [
      {
        location,
        message: `cited source file "${evidence.file}" could not be read; shape-only validation applied`,
      },
    ];
  }
  if (evidence.line > lineCount) {
    return [
      {
        location,
        message:
          `cites ${evidence.file}:${evidence.line} but the file has only ${lineCount} line(s); ` +
          `the artifacts may be stale — regenerate them with Open Mind`,
      },
    ];
  }
  return [];
}

function validateEvidenceList(
  evidence: Evidence[],
  location: string,
  sourceRoot?: string,
): CitationIssue[] {
  return evidence.flatMap((item, i) => {
    const loc = `${location}[${i}]`;
    const issues = validateEvidenceShape(item, loc);
    // only verify well-shaped citations against the source tree
    if (issues.length === 0 && sourceRoot) {
      issues.push(...verifyEvidenceAgainstSource(item, loc, sourceRoot));
    }
    return issues;
  });
}

export interface CitationCheckInput {
  glossary: GlossaryArtifact;
  architecture: ArchitectureArtifact;
  flows: FlowsArtifact;
  sourceIndex: SourceIndexArtifact;
}

/**
 * Validate every citation across the loaded artifacts. Returns warnings; an
 * empty array means every citation passed shape policy (and source
 * verification, when a source root was provided).
 */
export function validateStoreCitations(
  artifacts: CitationCheckInput,
  sourceRoot?: string,
): CitationIssue[] {
  const issues: CitationIssue[] = [];

  artifacts.glossary.entries.forEach((entry, i) => {
    issues.push(...validateEvidenceList(entry.evidence, `glossary.entries[${i}].evidence`, sourceRoot));
  });

  artifacts.architecture.components.forEach((component, i) => {
    issues.push(
      ...validateEvidenceList(component.evidence, `architecture.components[${i}].evidence`, sourceRoot),
    );
  });

  artifacts.flows.flows.forEach((flow, i) => {
    flow.steps.forEach((step, j) => {
      issues.push(
        ...validateEvidenceList(step.evidence, `flows.flows[${i}].steps[${j}].evidence`, sourceRoot),
      );
    });
  });

  artifacts.sourceIndex.files.forEach((file, i) => {
    file.symbols.forEach((symbol, j) => {
      issues.push(
        ...validateEvidenceList(
          [{ file: file.path, line: symbol.line, snippet: symbol.snippet }],
          `sourceIndex.files[${i}].symbols[${j}]`,
          sourceRoot,
        ),
      );
    });
  });

  return issues;
}
