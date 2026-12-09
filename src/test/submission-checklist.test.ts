import { describe, expect, it } from "vitest";
import { findBracketPlaceholders, submissionBlockers } from "@/lib/drafting/submission-checklist";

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
  });

  it("blocks a criterion that no section answers", () => {
    const blockers = submissionBlockers({
      text: "## Budget and match\nWe request $25,000.",
      criteria: ["Work plan and timeline"],
    });
    expect(blockers.map((item) => item.kind)).toContain("unanswered");
  });

  it("checks only placeholders when the notice has not been read", () => {
    const blockers = submissionBlockers({ text: "We serve [City].", criteria: [] });
    expect(blockers).toHaveLength(1);
    expect(blockers[0]?.kind).toBe("placeholder");
  });
});
