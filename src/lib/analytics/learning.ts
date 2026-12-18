import type { AnalyticsEvent } from "./events";
import { ruleProposals } from "./rule-proposals";

/**
 * What AutoGrant learned from its own drafts, and the one change it asks the
 * owner to approve.
 *
 * The catalogue is fixed and reviewed. The site picks the rules its own counts
 * point at, shows the evidence, and waits: the writer prompt changes only when
 * the owner says yes. Each rule is written so it can never ask the writer for a
 * fact the founder did not supply.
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
      "Every paragraph longer than three sentences must carry one figure from the supplied facts, one named place, partner or document, or one stated way to measure the change. Never invent a figure to meet this rule: use a bracketed placeholder instead.",
  },
  figures_not_in_supplied_facts: {
    id: "figures_not_in_supplied_facts",
    learned: "a figure the founder did not supply",
    change:
      "make the figure rule stricter: any number with no supplied source becomes a placeholder",
    why: "A number a reviewer cannot check is the fastest way to lose trust in the whole application.",
    instruction:
      "Use a figure only when it appears in the supplied intake answers, budget or Vault evidence. Every other number becomes a bracketed placeholder shaped like the finished sentence.",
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
      "For every scored criterion, answer in this order: the need, your approach, the evidence that the approach can work, and how the funder will measure the change. Use only the supplied facts. When a fact is missing, write a bracketed placeholder instead of a general claim about what could work.",
  },
};

/** Three drafts with the same finding is the smallest honest sample. */
export const LEARNING_MIN_DRAFTS = 3;

export type LearningStatus = "collecting" | "waiting" | "approved";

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
};

/**
 * The rules the counts point at, with the owner's decisions applied.
 *
 * `approvedIds` comes from the owner's saved decisions. Nothing here writes a
 * rule; this function only reports.
 */
export function learningReport(
  events: readonly AnalyticsEvent[],
  approvedIds: readonly string[] = [],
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
