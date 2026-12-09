import { describe, expect, it } from "vitest";
import {
  blockingSubmissionItems,
  checklistNoteKey,
  findBracketPlaceholders,
  submissionBlockers,
} from "@/lib/drafting/submission-checklist";

describe("submission checklist", () => {
  it("finds the brackets the writer leaves for missing facts", () => {
    expect(
      findBracketPlaceholders(
        "We serve [City] with [$X,XXX] and 3 staff. See [1] and [link](https://x).",
      ),
    ).toEqual(["[City]", "[$X,XXX]"]);
  });

  it("passes a criterion that has a section and a number", () => {
    const blockers = submissionBlockers({
      text: "## Budget and match\nWe request $25,000 with a $25,000 cash match.",
      criteria: ["Budget and match"],
    });
    expect(blockers).toEqual([]);
  });

  it("blocks a criterion whose section carries no number", () => {
    const blockers = submissionBlockers({
      text: "## Work plan and timeline\nWe will complete the work on schedule.",
      criteria: ["Work plan and timeline"],
    });
    expect(blockers.map((item) => item.kind)).toContain("no-proof");
    expect(blockers[0]?.detail).toContain("no number, date or amount");
    expect(blockers[0]?.severity).toBe("block");
  });

  it("warns about a criterion that no section answers", () => {
    const blockers = submissionBlockers({
      text: "## Budget and match\nWe request $25,000.",
      criteria: ["Work plan and timeline"],
    });
    expect(blockers.map((item) => item.kind)).toContain("unanswered");
    expect(blockers[0]?.severity).toBe("warn");
    expect(blockers[0]?.criterion).toBe("Work plan and timeline");
  });

  it("checks only placeholders when the notice has not been read", () => {
    const blockers = submissionBlockers({ text: "We serve [City].", criteria: [] });
    expect(blockers).toHaveLength(1);
    expect(blockers[0]?.kind).toBe("placeholder");
  });
});

describe("confirming past a warning", () => {
  const blockers = submissionBlockers({
    text: "## Budget and match\nWe request $25,000.",
    criteria: ["Work plan and timeline", "Budget and match"],
  });
  const warning = blockers.find((item) => item.kind === "unanswered");

  it("keeps a warning open until the founder writes a note", () => {
    expect(blockingSubmissionItems(blockers)).toHaveLength(1);
    expect(blockingSubmissionItems(blockers, { [checklistNoteKey(warning!)]: "  " })).toHaveLength(
      1,
    );
  });

  it("clears the warning the note is about and keeps the other one", () => {
    const twoWarnings = submissionBlockers({
      text: "## Budget and match\nWe request $25,000.",
      criteria: ["Work plan and timeline", "Community support"],
    });
    const [first, second] = twoWarnings;
    const remaining = blockingSubmissionItems(twoWarnings, {
      [checklistNoteKey(first!)]: "The portal answers this in a separate field.",
    });
    expect(remaining.map((item) => checklistNoteKey(item))).toEqual([
      checklistNoteKey(second!),
    ]);

    expect(
      blockingSubmissionItems(twoWarnings, {
        [checklistNoteKey(first!)]: "Portal field.",
        [checklistNoteKey(second!)]: "Named in the cover letter.",
      }),
    ).toHaveLength(0);
  });

  it("never clears a bracketed placeholder with a note", () => {
    const mixed = submissionBlockers({
      text: "## Need\nWe serve [City] families.\n\n## Work plan and timeline\nWe start in May.",
      criteria: ["Community support"],
    });
    const warningNote = mixed.find((item) => item.severity === "warn");
    const remaining = blockingSubmissionItems(mixed, {
      [checklistNoteKey(warningNote!)]: "Handled in the portal.",
    });
    expect(remaining.map((item) => item.kind)).toEqual(["placeholder"]);
  });
});
