import { tokenizeTerms, type TermToken } from "../artifacts/artifact-loader.js";
import type {
  ArtifactStore,
  Confidence,
  ContextEntry,
  Evidence,
} from "../artifacts/artifact-types.js";

/**
 * Deterministic, lexical claim checking against the loaded artifacts.
 *
 * This is intentionally NOT semantic entailment (MVP scope, documented in the
 * README). The rules:
 *
 * 1. Extract significant terms from the claim.
 * 2. Find "candidate" entries whose name tokens overlap the claim (i.e. the
 *    claim talks about entities the artifacts actually cover).
 * 3. No candidates -> insufficient_evidence: the sources say nothing about
 *    the claim's subject, so they can neither confirm nor refute it.
 * 4. Compute coverage = fraction of claim terms found anywhere in the
 *    candidates' names, text, or evidence snippets.
 *      coverage >= supportThreshold   -> supported (with citations)
 *      coverage <  relevanceThreshold -> unsupported (sources describe the
 *                                        subject but not the claimed behavior)
 *      otherwise                      -> insufficient_evidence
 *
 * The validator never fabricates support: a "supported" status always
 * carries file:line evidence from the matched entries, and evidence is
 * empty for every other status.
 */

export type ClaimStatus = "supported" | "unsupported" | "insufficient_evidence";

export interface ClaimValidationResult {
  status: ClaimStatus;
  /** Claim terms (original spelling) found in the matched entries. */
  matchedTerms: string[];
  /** File:line citations. Non-empty only for "supported". */
  evidence: Evidence[];
  reason: string;
  confidence: Confidence;
}

export interface ClaimValidatorOptions {
  supportThreshold: number;
  relevanceThreshold: number;
}

const MIN_SIGNIFICANT_TERMS = 2;
const MAX_CITED_ENTRIES = 3;
const MAX_EVIDENCE_PER_ENTRY = 2;

function entryHasToken(entry: ContextEntry, token: string): boolean {
  return entry.nameTokens.has(token) || entry.textTokens.has(token);
}

/** Deduplicate by normalized token, keeping the first original spelling. */
function uniqueTerms(claim: string): TermToken[] {
  const seen = new Map<string, TermToken>();
  for (const term of tokenizeTerms(claim)) {
    if (!seen.has(term.token)) {
      seen.set(term.token, term);
    }
  }
  return [...seen.values()];
}

export function validateClaim(
  store: ArtifactStore,
  claim: string,
  options: ClaimValidatorOptions,
): ClaimValidationResult {
  const terms = uniqueTerms(claim);

  if (terms.length < MIN_SIGNIFICANT_TERMS) {
    return {
      status: "insufficient_evidence",
      matchedTerms: [],
      evidence: [],
      reason:
        "The claim contains too few significant terms to check against the artifacts. " +
        "Rephrase it with concrete component, term, or behavior names.",
      confidence: "low",
    };
  }

  const candidates = store.entries.filter((entry) =>
    terms.some(({ token }) => entry.nameTokens.has(token)),
  );

  if (candidates.length === 0) {
    return {
      status: "insufficient_evidence",
      matchedTerms: [],
      evidence: [],
      reason:
        "No loaded artifact mentions any entity from this claim, so the sources can " +
        "neither confirm nor refute it.",
      confidence: "low",
    };
  }

  const matched = terms.filter(({ token }) =>
    candidates.some((entry) => entryHasToken(entry, token)),
  );
  const missing = terms.filter((term) => !matched.includes(term));
  const coverage = matched.length / terms.length;
  const matchedTerms = matched.map(({ original }) => original);
  const missingList = missing.map(({ original }) => original).join(", ");

  const ranked = candidates
    .map((entry) => ({
      entry,
      hits: terms.filter(({ token }) => entryHasToken(entry, token)).length,
    }))
    .filter(({ hits }) => hits > 0)
    .sort((a, b) => b.hits - a.hits || a.entry.name.localeCompare(b.entry.name));
  const topEntries = ranked.slice(0, MAX_CITED_ENTRIES).map(({ entry }) => entry);
  const relatedNames = [...new Set(topEntries.map((entry) => entry.name))].join(", ");

  if (coverage >= options.supportThreshold) {
    const evidence = topEntries.flatMap((entry) =>
      entry.evidence.slice(0, MAX_EVIDENCE_PER_ENTRY),
    );
    return {
      status: "supported",
      matchedTerms,
      evidence,
      reason:
        `${matched.length} of ${terms.length} claim terms appear in artifacts describing ` +
        `${relatedNames}. See the cited file:line evidence.`,
      confidence: coverage === 1 ? "high" : "medium",
    };
  }

  if (coverage < options.relevanceThreshold) {
    return {
      status: "unsupported",
      matchedTerms,
      evidence: [],
      reason:
        `The artifacts describe ${relatedNames} but never mention: ${missingList}. ` +
        "The loaded sources do not support this claim.",
      confidence: "medium",
    };
  }

  return {
    status: "insufficient_evidence",
    matchedTerms,
    evidence: [],
    reason:
      `Only partial term coverage (${matched.length} of ${terms.length}; missing: ` +
      `${missingList}). The loaded sources neither support nor clearly refute this claim.`,
    confidence: "low",
  };
}
