/**
 * What still has to be true before a draft is marked submission-ready.
 *
 * Two failures cost real points and are visible in the text itself: a bracketed
 * placeholder the founder never filled, and a scored criterion that no section
 * answers or that carries no fact. The list is deterministic, so the same draft
 * always shows the same reasons and nothing is guessed.
 *
 * A criterion with no matching section is a warning, not a permanent lock. The
 * criterion text may not map to any heading the founder can write, so the
 * founder can confirm past it with a note that says why. Placeholders stay
 * hard blocks: a bracket is always a missing fact the founder can fill in.
 */

import { criterionSectionIndex } from "@/lib/ai/proposal-policy";

export type SubmissionBlockerKind = "placeholder" | "unanswered" | "no-proof";

export type SubmissionBlocker = {
  kind: SubmissionBlockerKind;
  /** "block" stops the button; "warn" can be confirmed past with a note. */
  severity: "block" | "warn";
  /** One sentence the founder can act on. */
  detail: string;
  /** The published criterion this item is about, when there is one. */
  criterion?: string;
};

/** A bracket the writer leaves for a missing fact: "[City]", "[$X,XXX]". */
const BRACKET = /\[([^\]\n]{1,80})\](?!\()/gu;

/** Distinct bracketed placeholders, in the order they appear. */
export function findBracketPlaceholders(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(BRACKET)) {
    const value = match[0]?.trim() ?? "";
    // A citation marker such as "[1]" is not a missing fact.
    if (!value || /^\[\s*\d+\s*\]$/u.test(value)) continue;
    found.add(value);
    if (found.size >= 40) break;
  }
  return [...found];
}

function draftSections(text: string): { title: string; body: string }[] {
  const parts = text.split(/^##\s+(.+)$/gmu);
  const sections: { title: string; body: string }[] = [];
  for (let index = 1; index < parts.length; index += 2) {
    sections.push({ title: (parts[index] ?? "").trim(), body: (parts[index + 1] ?? "").trim() });
  }
  return sections;
}

/**
 * Every reason the draft is not ready. `criteria` comes from the saved read of
 * the notice; without it only the placeholders can be checked, so the list says
 * nothing about criteria rather than pretending they pass.
 */
export function submissionBlockers(input: {
  text: string;
  criteria?: readonly string[] | undefined;
}): SubmissionBlocker[] {
  const text = input.text ?? "";
  const blockers: SubmissionBlocker[] = findBracketPlaceholders(text).map((placeholder) => ({
    kind: "placeholder",
    severity: "block",
    detail: `Fill in ${placeholder} with a real fact.`,
  }));

  const criteria = (input.criteria ?? []).map((item) => item.trim()).filter(Boolean);
  if (!criteria.length) return blockers;

  const sections = draftSections(text);
  const titles = sections.map((section) => section.title);
  for (const criterion of criteria) {
    const owner = titles.length ? criterionSectionIndex(titles, criterion) : -1;
    if (owner < 0) {
      blockers.push({
        kind: "unanswered",
        severity: "warn",
        criterion,
        detail: `No section answers “${criterion}”. Add that answer before you submit.`,
      });
      continue;
    }
    const body = sections[owner]?.body ?? "";
    // A number, a date or an amount is the proof a reviewer can check. A
    // section of promises alone is what loses the criterion.
    if (!/\d/u.test(body)) {
      blockers.push({
        kind: "no-proof",
        severity: "block",
        criterion,
        detail: `“${titles[owner]}” has no number, date or amount to prove “${criterion}”.`,
      });
    }
  }
  return blockers;
}

/** Stable key for a confirmation note, so a note follows its own warning only. */
export function checklistNoteKey(item: SubmissionBlocker): string {
  return `${item.kind}:${(item.criterion ?? item.detail).trim().slice(0, 300)}`;
}

/**
 * The items still stopping submission-ready. A saved note clears a warning the
 * founder chose to accept; it never clears a placeholder or a missing fact.
 */
export function blockingSubmissionItems(
  blockers: readonly SubmissionBlocker[],
  notes: Readonly<Record<string, string>> = {},
): SubmissionBlocker[] {
  return blockers.filter((item) => {
    if (item.severity === "block") return true;
    return !(notes[checklistNoteKey(item)] ?? "").trim();
  });
}
