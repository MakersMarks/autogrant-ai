import type { AnalyticsEvent } from "./events";
import {
  draftKey,
  findingCodesInEvent,
  isDraftEvidenceEvent,
  ruleProposals,
} from "./rule-proposals";

/**
 * Owner-approved writing rules. The catalogue is fixed and reviewed. The site
 * picks the rules its own counts point at, shows the evidence, and waits: the
 * writer prompt changes only when the owner says yes. Each rule is written so
 * it can never ask the writer for a fact the founder did not supply.
 */

/** A rule the site may adopt, with the exact words the writer receives. */
type LearningRule = {
  /** The audit finding code this rule answers. */
  id: string;
  /** What the counts showed, without the numbers. */
  learned: string;
  /** What will change, in plain words. */
  change: string;
  /** Why it helps the founder. */
  why: string;
  /** The sentence added to the writer prompt once the owner approves it. */
  instruction: string;
};

const RULES: Record<string, LearningRule> = {
  paragraphs_without_detail: {
    id: "paragraphs_without_detail",
    learned:
      "a long paragraph with no number, no named place or partner, and no way to measure the change",
    change:
      "add one line to the writer prompt: a long paragraph needs one supplied figure, one named detail, or one stated measure",
    why: "A reviewer skims for a number or a name. A paragraph without one reads as filler, and filler scores low.",
    instruction:
      "Every paragraph longer than three sentences must carry one figure from the supplied facts, one named place, partner or document, or one stated way to measure the change. Never invent a figure to meet this rule. If a required fact is missing, do not write the claim and do not add a bracket. The studio must ask for the fact or block that section. Leave out a nonessential detail. Never invent it.",
  },
  figures_not_in_supplied_facts: {
    id: "figures_not_in_supplied_facts",
    learned: "a figure the founder did not supply",
    change:
      "make the figure rule stricter: any number with no supplied source must be removed or asked for, never invented",
    why: "A number a reviewer cannot check is the fastest way to lose trust in the whole application.",
    instruction:
      "Use a figure only when it appears in the supplied intake answers, budget or Vault evidence. If a required fact is missing, do not write the claim and do not add a bracket. The studio must ask for the fact or block that section. Leave out a nonessential detail. Never invent it.",
  },
  banned_terms_found: {
    id: "banned_terms_found",
    learned: "the same inflated term coming back",
    change: "name that term as banned so the writer stops using it",
    why: "Inflated words read as a pitch, not a plan. They cost the founder credibility on the first page.",
    instruction:
      "Do not use inflated or self-praising wording. Describe what the business does and what the money changes, in plain words.",
  },
  repetitive_lengths_or_sentences: {
    id: "repetitive_lengths_or_sentences",
    learned: "repeated sentence and paragraph lengths, so the draft read as machine-written",
    change: "ask the writer for varied sentence and paragraph length",
    why: "Even rhythm is the clearest sign of machine prose. Varied length reads as a person wrote it.",
    instruction:
      "Vary sentence and paragraph length. Mix one short sentence with longer ones, and do not start consecutive paragraphs the same way.",
  },
  bullet_heavy: {
    id: "bullet_heavy",
    learned: "a page built from bullets instead of connected writing",
    change: "ask the writer for paragraphs, and a list only where the funder asks for one",
    why: "A funder reads prose for a score. A page of bullets hides the reasoning and reads as a draft, not a plan.",
    instruction:
      "Write connected paragraphs. Use a bullet list only where the funder asks for a list, or where the applicant supplied one. Each paragraph must still read as one idea in plain words.",
  },
  repeated_paragraph_openers: {
    id: "repeated_paragraph_openers",
    learned: "consecutive paragraphs that open with the same words",
    change: "ask the writer to open each paragraph in a different way",
    why: "Repeated openers make a draft sound templated. A reviewer sees the shape before the point and skims past it.",
    instruction:
      "Open every paragraph with different words. Never start consecutive paragraphs with the same word pair or the same stock phrase.",
  },
  long_sentences: {
    id: "long_sentences",
    learned: "sentences that run past 35 words",
    change: "ask the writer for one clear idea in each sentence",
    why: "A long sentence buries the point. A reviewer who has to read a line twice may miss the proof inside it.",
    instruction:
      "Keep most sentences short and put one clear idea in each sentence. Split any sentence longer than about 30 words. Keep a funder's technical term only where the notice uses it.",
  },
  weak_criteria: {
    id: "weak_criteria",
    learned: "a scored criterion under 60 in the funder's own rubric",
    change:
      "ask the writer to answer each criterion in order: need, approach, evidence, and the measure",
    why: "A reviewer scores one criterion at a time. An answer that skips the measure, or the evidence behind it, loses points even when the writing is clear.",
    instruction:
      "For every scored criterion, answer in this order: the need, your approach, the evidence that the approach can work, and how the funder will measure the change. Use only the supplied facts. If a required fact is missing, do not write the claim and do not add a bracket. The studio must ask for the fact or block that section. Leave out a nonessential detail. Never invent it.",
  },
};

/** Three drafts with the same finding is the smallest honest sample. */
export const LEARNING_MIN_DRAFTS = 3;

export type LearningStatus = "collecting" | "waiting" | "approved";

export type RuleProofStatus = "no_baseline" | "collecting" | "proven_drop" | "not_proven";

export type RuleProof = {
  status: RuleProofStatus;
  beforeDrafts: number;
  beforeHits: number;
  afterDrafts: number;
  afterHits: number;
  rateBefore: number | null;
  rateAfter: number | null;
  /** One plain sentence for the owner page. */
  summary: string;
};

export type LearningItem = {
  id: string;
  /** What the site learned, with the real count in it. */
  learned: string;
  /** What it wants to change. */
  change: string;
  /** Why that change should help. */
  why: string;
  /** Drafts in this window with this finding. */
  drafts: number;
  /** collecting: too few; waiting: ready for a yes; approved: in the writer prompt. */
  status: LearningStatus;
  /** Before/after proof for an approved rule. */
  proof?: RuleProof;
};

/** Percent as a whole number for a plain before/after sentence. */
function percent(rate: number) {
  return `${Math.round(rate * 100)}%`;
}

/**
 * Before/after check for one approved rule. Drafts are grouped by the time
 * they were first seen. A rule is proven only when the finding rate falls on
 * at least three later drafts; otherwise the report says "not proven".
 */
export function ruleProof(
  events: readonly AnalyticsEvent[],
  code: string,
  approvedAt?: string | Date | null,
): RuleProof {
  const approvalTime =
    approvedAt instanceof Date
      ? approvedAt.getTime()
      : typeof approvedAt === "string" && approvedAt.trim()
        ? Date.parse(approvedAt)
        : Number.NaN;
  const empty = (summary: string, status: RuleProofStatus = "collecting"): RuleProof => ({
    status,
    beforeDrafts: 0,
    beforeHits: 0,
    afterDrafts: 0,
    afterHits: 0,
    rateBefore: null,
    rateAfter: null,
    summary,
  });
  if (!Number.isFinite(approvalTime)) {
    return empty("Not proven yet. The approval time was not recorded.");
  }
  const firstSeen = new Map<string, number>();
  const hitSeen = new Map<string, number>();
  for (const event of events) {
    if (!isDraftEvidenceEvent(event)) continue;
    const at = Date.parse(event.createdAt);
    if (!Number.isFinite(at)) continue;
    const key = draftKey(event);
    const prior = firstSeen.get(key);
    if (prior === undefined || at < prior) firstSeen.set(key, at);
    if (findingCodesInEvent(event).has(code)) {
      const firstHit = hitSeen.get(key);
      if (firstHit === undefined || at < firstHit) hitSeen.set(key, at);
    }
  }
  const belongsAfter = (time: number | undefined) =>
    time !== undefined && time >= approvalTime;
  const beforeDrafts = [...firstSeen.values()].filter(
    (time) => time < approvalTime,
  ).length;
  const afterDrafts = [...firstSeen.values()].filter((time) => belongsAfter(time)).length;
  const beforeHits = [...firstSeen.keys()].filter((key) => {
    const seen = firstSeen.get(key);
    const hit = hitSeen.get(key);
    return seen !== undefined && seen < approvalTime && hit !== undefined && hit < approvalTime;
  }).length;
  const afterHits = [...firstSeen.keys()].filter((key) => {
    const seen = firstSeen.get(key);
    const hit = hitSeen.get(key);
    return belongsAfter(seen) && belongsAfter(hit);
  }).length;
  const rateBefore = beforeDrafts ? beforeHits / beforeDrafts : null;
  const rateAfter = afterDrafts ? afterHits / afterDrafts : null;
  const base = { beforeDrafts, beforeHits, afterDrafts, afterHits, rateBefore, rateAfter };
  if (!beforeDrafts || beforeHits === 0) {
    return {
      ...base,
      status: "no_baseline",
      summary:
        "Not proven yet. The baseline needs at least one draft with this finding before approval.",
    };
  }
  if (afterDrafts < LEARNING_MIN_DRAFTS) {
    return {
      ...base,
      status: "collecting",
      summary: `Not proven yet. It needs ${LEARNING_MIN_DRAFTS} drafts after approval; ${afterDrafts} so far.`,
    };
  }
  if (rateBefore !== null && rateAfter !== null && rateAfter < rateBefore) {
    return {
      ...base,
      status: "proven_drop",
      summary: `The finding rate fell from ${percent(rateBefore)} before approval to ${percent(rateAfter)} after approval (${beforeDrafts} before, ${afterDrafts} after).`,
    };
  }
  return {
    ...base,
    status: "not_proven",
    summary: `Not proven. The finding rate did not fall (${rateBefore === null ? "unknown" : percent(rateBefore)} before, ${rateAfter === null ? "unknown" : percent(rateAfter)} after).`,
  };
}

/**
 * The rules the counts point at, with the owner's decisions applied.
 *
 * `approvedIds` comes from the owner's saved decisions. Nothing here writes a
 * rule; this function only reports.
 */
export function learningReport(
  events: readonly AnalyticsEvent[],
  approvedIds: readonly string[] = [],
  approvalTimes: Readonly<Record<string, string>> = {},
): LearningItem[] {
  const approved = new Set(approvedIds);
  const items: LearningItem[] = [];
  for (const proposal of ruleProposals(events, 10)) {
    const rule = RULES[proposal.code];
    if (!rule) continue;
    const drafts = proposal.drafts;
    items.push({
      id: rule.id,
      learned: `${drafts} ${drafts === 1 ? "draft" : "drafts"} had ${rule.learned}.`,
      change: rule.change,
      why: rule.why,
      drafts,
      status: approved.has(rule.id)
        ? "approved"
        : drafts >= LEARNING_MIN_DRAFTS
          ? "waiting"
          : "collecting",
      ...(approved.has(rule.id)
        ? { proof: ruleProof(events, rule.id, approvalTimes[rule.id]) }
        : {}),
    });
  }
  return items.sort((a, b) => b.drafts - a.drafts || a.id.localeCompare(b.id));
}

/** The prompt lines for the rules the owner approved, and only those. */
export function approvedInstructions(approvedIds: readonly string[]): string[] {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const id of approvedIds) {
    const rule = RULES[id];
    if (!rule || seen.has(id)) continue;
    seen.add(id);
    lines.push(rule.instruction);
  }
  return lines;
}
