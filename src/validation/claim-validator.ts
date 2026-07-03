import { tokenizeTerms, type TermToken } from "../artifacts/artifact-loader.js";
import type { ArtifactStore, ContextEntry, Evidence } from "../artifacts/artifact-types.js";

/**
 * Deterministic, lexical claim checking against the loaded artifacts.
 *
 * This is intentionally NOT semantic entailment (demo-level, documented in
 * the README). The rules:
 *
 * 1. Extract significant terms from the claim.
 * 2. Find "candidate" entries whose name/alias tokens overlap the claim
 *    (i.e. the claim talks about entities the artifacts actually cover).
 * 3. No candidates -> insufficient_evidence: the sources say nothing about
 *    the claim's subject, so they can neither confirm nor refute it.
 * 4. Compute coverage = fraction of claim terms found anywhere in the
 *    candidates' names, text, or evidence snippets.
 *      coverage >= supportThreshold  -> supported (with citations)
 *      coverage <  relevanceThreshold -> unsupported (sources describe the
 *                                        subject but not the claimed behavior)
 *      otherwise                      -> insufficient_evidence
 *
 * The validator never fabricates support: a "supported" verdict always
 * carries file:line evidence from the matched entries.
 */

export type ClaimVerdict = "supported" | "unsupported" | "insufficient_evidence";

export interface CitedEvidence extends Evidence {
  /** Name of the glossary term, component, or flow this citation belongs to. */
  citedFor: string;
}

export interface ClaimValidationResult {
  claim: string;
  verdict: ClaimVerdict;
  /** Fraction of significant claim terms found in the matched entries (0..1). */
  termCoverage: number;
  /** Claim terms (original spelling) found in the matched entries. */
  matchedTerms: string[];
  /** Claim terms (original spelling) not found anywhere in the matched entries. */
  missingTerms: string[];
  /** Entries the claim was checked against (by name). */
  relatedEntries: string[];
  /** File:line citations. Non-empty only for "supported" verdicts. */
  evidence: CitedEvidence[];
  reasoning: string;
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

  const result = (
    verdict: ClaimVerdict,
    termCoverage: number,
    matched: TermToken[],
    missing: TermToken[],
    relatedEntries: string[],
    evidence: CitedEvidence[],
    reasoning: string,
  ): ClaimValidationResult => ({
    claim,
    verdict,
    termCoverage,
    matchedTerms: matched.map(({ original }) => original),
    missingTerms: missing.map(({ original }) => original),
    relatedEntries,
    evidence,
    reasoning,
  });

  if (terms.length < MIN_SIGNIFICANT_TERMS) {
    return result(
      "insufficient_evidence",
      0,
      [],
      terms,
      [],
      [],
      "The claim contains too few significant terms to check against the artifacts. Rephrase it with concrete component, term, or behavior names.",
    );
  }

  const candidates = store.entries.filter((entry) =>
    terms.some(({ token }) => entry.nameTokens.has(token)),
  );

  if (candidates.length === 0) {
    return result(
      "insufficient_evidence",
      0,
      [],
      terms,
      [],
      [],
      "No loaded artifact mentions any entity from this claim, so the sources can neither confirm nor refute it.",
    );
  }

  const matched = terms.filter(({ token }) =>
    candidates.some((entry) => entryHasToken(entry, token)),
  );
  const missing = terms.filter((term) => !matched.includes(term));
  const coverage = matched.length / terms.length;
  const termCoverage = Math.round(coverage * 100) / 100;

  const ranked = candidates
    .map((entry) => ({
      entry,
      hits: terms.filter(({ token }) => entryHasToken(entry, token)).length,
    }))
    .filter(({ hits }) => hits > 0)
    .sort((a, b) => b.hits - a.hits || a.entry.name.localeCompare(b.entry.name));
  const topEntries = ranked.slice(0, MAX_CITED_ENTRIES).map(({ entry }) => entry);
  const relatedEntries = topEntries.map((entry) => entry.name);
  const missingList = missing.map(({ original }) => original).join(", ");

  if (coverage >= options.supportThreshold) {
    const evidence = topEntries.flatMap((entry) =>
      entry.evidence
        .slice(0, MAX_EVIDENCE_PER_ENTRY)
        .map((item) => ({ ...item, citedFor: entry.name })),
    );
    return result(
      "supported",
      termCoverage,
      matched,
      missing,
      relatedEntries,
      evidence,
      `${matched.length} of ${terms.length} claim terms appear in artifacts describing ${relatedEntries.join(", ")}. See the cited file:line evidence.`,
    );
  }

  if (coverage < options.relevanceThreshold) {
    return result(
      "unsupported",
      termCoverage,
      matched,
      missing,
      relatedEntries,
      [],
      `The artifacts describe ${relatedEntries.join(", ")} but never mention: ${missingList}. The loaded sources do not support this claim.`,
    );
  }

  return result(
    "insufficient_evidence",
    termCoverage,
    matched,
    missing,
    relatedEntries,
    [],
    `Only partial term coverage (${matched.length} of ${terms.length}; missing: ${missingList}). The loaded sources neither support nor clearly refute this claim.`,
  );
}
