import { describe, expect, it } from "vitest";
import { requiredDocumentsFromNotice } from "@/lib/ai/document-standards";
import { draftVerdict } from "@/lib/grants/draft-fit";
import type { GrantRequirementBOM } from "@/lib/ai/rfp-parser";

const notice: GrantRequirementBOM = {
  grantId: "shophand-small-business-boost-grant",
  grantTitle: "Shophand",
  formatting: { submissionMedium: "portal_text_fields" },
  aiDraftableDocuments: [],
  userRequiredEvidence: [],
};

describe("funder-sourced Studio", () => {
  it("does not list a default document as required when the form is unavailable", () => {
    expect(requiredDocumentsFromNotice(null, "institutional", { verifiedOnly: true })).toEqual([]);
    expect(requiredDocumentsFromNotice(notice, "institutional", { verifiedOnly: true })).toEqual(
      [],
    );
  });

  it("uses even one source question and its published limits", () => {
    const question = "Describe your main business challenge.";
    expect(
      requiredDocumentsFromNotice(
        {
          ...notice,
          extractedPrompts: [
            { question, evidenceQuote: question, maxWords: 100, maxCharacters: 500 },
          ],
        },
        "institutional",
        { verifiedOnly: true },
      ),
    ).toMatchObject([
      {
        type: "portal_answers",
        headings: [question],
        wordLimits: { [question]: 100 },
        characterLimits: { [question]: 500 },
        assumed: false,
      },
    ]);
  });

  it("blocks pre-launch drafting for both Shophand listings", () => {
    for (const id of ["shophand-small-business-boost", "shophand-small-business-boost-grant"]) {
      expect(
        draftVerdict(
          {
            id,
            title: "Shophand Small Business Boost Grant",
            funder: "Shophand",
            eligibilityReason: "",
          },
          { lifecycle_stage: "Idea / Pre-Launch", entity_type: "Sole Proprietor / Creator" },
          null,
          "software",
        ),
      ).toMatchObject({ status: "blocked", reason: expect.stringContaining("actively operating") });
    }
  });
});
