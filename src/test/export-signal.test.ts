import { describe, expect, it } from "vitest";
import { draftSignal } from "@/lib/analytics/export-signal";
import { evaluateProposalRedTeam } from "@/lib/ai/red-team";
import type { GrantRequirementBOM } from "@/lib/ai/rfp-parser";

const filler =
  "Our team is deeply committed to serving every family with care, respect and a strong focus on quality, and we believe that this work matters to the whole region in a lasting way.";

const bom: GrantRequirementBOM = {
  grantId: "signal",
  grantTitle: "Signal grant",
  formatting: { submissionMedium: "portal_text_fields" },
  aiDraftableDocuments: [{ documentType: "project_narrative", requiredHeadings: [] }],
  userRequiredEvidence: [],
  rubricCriteria: [],
};

describe("export signal", () => {
  it("counts documents, words and problems without sending text", () => {
    const signal = draftSignal({
      documents: 2,
      text: "We will open 24 slots in Scott County by March 2027.",
      audit: {
        modules: [
          {
            findings: [
              { code: "banned_terms_found" },
              { code: "paragraphs_specific" },
              { code: "figures_grounded" },
            ],
          },
        ],
        funderRubric: { criteria: [{ score: 71 }, { score: 44 }] },
      },
    });
    expect(signal["documents"]).toBe(2);
    expect(signal["words"]).toBe(11);
    expect(signal["audit_problems"]).toBe(1);
    expect(signal["weak_criteria"]).toBe(1);
    expect(signal["problem_codes"]).toBe("banned_terms_found");
    for (const value of Object.values(signal)) {
      expect(String(value)).not.toContain("Scott County");
    }
  });

  it("reports the generic paragraph as a review, not a failed check", () => {
    const text = ["## Approach", "", filler].join("\n");
    const audit = evaluateProposalRedTeam({ proposalText: text, bom });
    const writing = audit.modules.find((module) => module.id === "writing");
    expect(writing?.findings.map((finding) => finding.code)).toContain("paragraphs_without_detail");
    const signal = draftSignal({ documents: 1, text, audit });
    expect(signal["audit_problems"]).toBe(0);
    expect(String(signal["review_codes"])).toContain("paragraphs_without_detail");
  });

  it("counts a saved edit without sending the text", () => {
    const signal = draftSignal({ documents: 2, text: "We will open 24 slots.", editedSections: 3 });
    expect(signal).toEqual({ documents: 2, edited_sections: 3, words: 5 });
  });

  it("records the draft id without sending any draft text", () => {
    const signal = draftSignal({
      documents: 1,
      text: "We will open 24 slots.",
      editedSections: 1,
      draftId: " app-1 ",
    });
    expect(signal["draft_id"]).toBe("app-1");
  });

  it("records no audit count when nothing was audited", () => {
    const signal = draftSignal({ documents: 1, text: "", audit: null });
    expect(signal["words"]).toBe(0);
    expect(signal).not.toHaveProperty("audit_problems");
    expect(signal).not.toHaveProperty("weak_criteria");
    expect(signal).not.toHaveProperty("problem_codes");
  });

  it("keeps at most twelve finding codes and removes duplicates", () => {
    const signal = draftSignal({
      documents: 1,
      text: "Text with one number 2027.",
      audit: {
        modules: [
          {
            findings: [
              { code: "banned_terms_found" },
              { code: "banned_terms_found" },
              { code: "figures_not_in_supplied_facts" },
            ],
          },
        ],
        funderRubric: null,
      },
    });
    expect(signal["problem_codes"]).toBe("banned_terms_found,figures_not_in_supplied_facts");
  });
});
