import type { AnalyticsEvent } from "./events";

/**
 * What the drafts suggest changing, in plain words.
 *
 * This is the owner-approved writing-rule loop, and it stops here on purpose:
 * the site reads its own results and proposes one rule. The owner reads it,
 * approves or rejects the rule, and runs the baseline drafts. Nothing changes
 * by itself, so a bad week of data can never rewrite the writer.
 */

export type RuleProposal = {
  /** The audit finding code, as an internal name. */
  code: string;
  /** The same finding in plain words, for the owner's page. */
  label: string;
  /** Drafts that carried the finding, counting each draft once. */
  drafts: number;
  /** One rule to try, or the neutral default for an unknown code. */
  suggestion: string;
};

const DEFAULT_SUGGESTION =
  "Read three drafts with this finding, change one rule, and re-run the baseline drafts before shipping.";

type CodeInfo = { label: string; suggestion: string };

/** One place for a finding's plain label and the rule it suggests. Eight codes
 * name a rule for the writer; the rest are an action for the founder, so they
 * share the default suggestion. */
const CODE_INFO: Record<string, CodeInfo> = {
  paragraphs_without_detail: {
    label: "A paragraph with no detail",
    suggestion:
      "Ask the writer for one number or one named detail in every long paragraph. Re-run the baseline drafts.",
  },
  figures_not_in_supplied_facts: {
    label: "A number with no source",
    suggestion:
      "Tighten the figure rule: a number the founder did not supply must be removed or asked for, never invented. Re-run the baseline drafts.",
  },
  banned_terms_found: {
    label: "Inflated wording",
    suggestion:
      "Add the recurring term to bannedPhrases, then re-run the baseline drafts to prove nothing else moved.",
  },
  repetitive_lengths_or_sentences: {
    label: "Repeated sentence or paragraph length",
    suggestion:
      "Ask for varied sentence and paragraph length in the writer prompt. Re-run the baseline drafts.",
  },
  bullet_heavy: {
    label: "A page of bullets",
    suggestion:
      "Ask the writer for connected paragraphs, and keep a list only where the funder asks for one. Re-run the baseline drafts.",
  },
  repeated_paragraph_openers: {
    label: "Paragraphs that start the same way",
    suggestion:
      "Ask the writer to open each paragraph in a different way. Re-run the baseline drafts.",
  },
  long_sentences: {
    label: "A sentence that runs long",
    suggestion: "Ask the writer for one clear idea in each sentence. Re-run the baseline drafts.",
  },
  weak_criteria: {
    label: "A scored criterion under 60",
    suggestion:
      "Ask the writer to answer each criterion in order: the need, the approach, the evidence, and the measure. Re-run the baseline drafts.",
  },
  budget_item_narrative_mismatch: {
    label: "A budget line the narrative does not mention",
    suggestion: DEFAULT_SUGGESTION,
  },
  budget_total_narrative_mismatch: {
    label: "A total the narrative does not match",
    suggestion: DEFAULT_SUGGESTION,
  },
  budget_amount_narrative_mismatch: {
    label: "A narrative amount that is not in the budget",
    suggestion: DEFAULT_SUGGESTION,
  },
  equipment_line_narrative_mismatch: {
    label: "An equipment line the narrative does not match",
    suggestion: DEFAULT_SUGGESTION,
  },
  space_budget_exceeded: {
    label: "A section over its word space budget",
    suggestion: DEFAULT_SUGGESTION,
  },
  required_evidence_missing: {
    label: "Required evidence that is not in the Vault",
    suggestion: DEFAULT_SUGGESTION,
  },
  missing_headings: {
    label: "A required heading that is missing",
    suggestion: DEFAULT_SUGGESTION,
  },
};

/**
 * Review codes that describe the draft itself. A review code for a missing input
 * (no budget, no verified rubric) is an action for the founder, not a rule for
 * the writer, so it never becomes a proposal.
 */
const REVIEW_QUALITY_CODES = new Set([
  "paragraphs_without_detail",
  "bullet_heavy",
  "repetitive_lengths_or_sentences",
  "repeated_paragraph_openers",
  "long_sentences",
]);

/**
 * Events that carry draft finding codes and counts only. Exports, saved edits,
 * regenerations and discards all show the same small problems coming back, so
 * every action on one draft counts once for a finding. Older events without a
 * draft id fall back to their own event id.
 */
export const DRAFT_EVIDENCE_EVENTS = new Set([
  "application_package_exported",
  "proposal_sections_saved",
  "proposal_section_regenerated",
  "proposal_edits_discarded",
  "proposal_document_generated",
  "proposal_summary_generated",
]);

/** True when an event carries draft finding counts only. */
export function isDraftEvidenceEvent(event: AnalyticsEvent): boolean {
  return DRAFT_EVIDENCE_EVENTS.has(event.eventName);
}

export function draftKey(event: AnalyticsEvent): string {
  const draftId = event.properties?.["draft_id"];
  return typeof draftId === "string" && draftId.trim()
    ? `draft:${draftId.trim()}`
    : `event:${event.id}`;
}

/** Finding codes carried by one event, counted once per draft by the callers. */
export function findingCodesInEvent(event: AnalyticsEvent): Set<string> {
  const seen = new Set<string>();
  const weak = event.properties?.["weak_criteria"];
  if (typeof weak === "number" && weak > 0) seen.add("weak_criteria");
  for (const key of ["problem_codes", "review_codes"] as const) {
    const raw = event.properties?.[key];
    if (typeof raw !== "string") continue;
    for (const part of raw.split(",")) {
      const code = part.trim();
      if (!code) continue;
      if (key === "review_codes" && !REVIEW_QUALITY_CODES.has(code)) continue;
      seen.add(code);
    }
  }
  return seen;
}

/** The most common findings across drafts, with one suggested rule each. */
export function ruleProposals(events: readonly AnalyticsEvent[], limit = 3): RuleProposal[] {
  const draftsByCode = new Map<string, Set<string>>();
  for (const event of events) {
    if (!isDraftEvidenceEvent(event)) continue;
    // A scored criterion under 60 is stored as a count, not a code, so it is
    // counted from that number. One draft counts once, however many criteria
    // were weak.
    const key = draftKey(event);
    for (const code of findingCodesInEvent(event)) {
      const drafts = draftsByCode.get(code) ?? new Set<string>();
      drafts.add(key);
      draftsByCode.set(code, drafts);
    }
  }
  return [...draftsByCode.entries()]
    .map(([code, drafts]) => ({ code, drafts: drafts.size }))
    .sort((a, b) => b.drafts - a.drafts || a.code.localeCompare(b.code))
    .slice(0, limit)
    .map(({ code, drafts }) => ({
      code,
      label: CODE_INFO[code]?.label ?? code.replace(/_/gu, " "),
      drafts,
      suggestion: CODE_INFO[code]?.suggestion ?? DEFAULT_SUGGESTION,
    }));
}
