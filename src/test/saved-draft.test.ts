import { describe, expect, it } from "vitest";
import { restoreSavedDraftDocuments } from "@/lib/drafting/saved-draft";

describe("restoreSavedDraftDocuments", () => {
  const narrative =
    "## 1. Community & Market Need\n\nWe serve 120 families in Cedar Rapids.\n\n## 2. Target Population\n\nLocal families and students.";

  it("restores all sections to the one document the notice asks for", () => {
    const docs = restoreSavedDraftDocuments(narrative, [
      { type: "statement_of_need", headings: ["Community & Market Need", "Target Population"] },
    ]);
    expect(Object.keys(docs)).toEqual(["statement_of_need"]);
    expect(docs.statement_of_need?.sections.map((section) => section.title)).toEqual([
      "Community & Market Need",
      "Target Population",
    ]);
    expect(docs.statement_of_need?.sections[0]?.body).toContain("120 families");
  });

  it("splits saved sections across matching notice documents without losing extra text", () => {
    const docs = restoreSavedDraftDocuments(narrative, [
      { type: "executive_summary", headings: ["Summary"] },
      { type: "statement_of_need", headings: ["Community & Market Need"] },
      { type: "evaluation_plan", headings: ["Evaluation"] },
    ]);
    expect(docs.statement_of_need?.sections.map((section) => section.title)).toEqual([
      "Community & Market Need",
      "Target Population",
    ]);
    expect(docs.executive_summary).toBeUndefined();
    expect(docs.evaluation_plan).toBeUndefined();
  });

  it("uses the fallback document when the notice has no document list", () => {
    const docs = restoreSavedDraftDocuments(narrative, [], "portal_answers");
    expect(docs.portal_answers?.sections).toHaveLength(2);
  });
});
