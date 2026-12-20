import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ai/ai.server", () => ({
  generateWithGemini: vi.fn(async () => {
    throw new Error("AI offline");
  }),
  generateCopilotWithTools: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { extractGrantRequirements } from "@/lib/ai/ai.functions";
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

  it("keeps published criteria from the full-text pass when the AI review fails", async () => {
    const criteriaOnly = [
      "REVIEW CRITERIA",
      "Nature of the venture (30 points).",
      "Key personnel and qualifications (20 points).",
      "Work plan and budget (20 points).",
      "Priority (10 points).",
      "This program supports new businesses in Iowa.",
      "Applications are reviewed by a panel of local reviewers.",
    ].join("\n");
    const bom = await extractGrantRequirements({
      grantId: "criteria-only",
      grantTitle: "Criteria Only Grant",
      sources: [{ url: "https://example.org/grant", text: criteriaOnly }],
    });
    expect(bom.rubricCriteria?.map((item) => item.criterion)).toEqual([
      "Nature of the venture",
      "Key personnel and qualifications",
      "Work plan and budget",
      "Priority",
    ]);
  });

  it("uses published criteria as the document outline when no document is named", () => {
    expect(
      requiredDocumentsFromNotice(
        {
          ...notice,
          rubricCriteria: [
            {
              criterion: "Community impact (30 points)",
              weightPercent: 30,
              evidenceQuote: "Community impact (30 points)",
            },
            {
              criterion: "Team experience",
              weightPercent: 20,
              evidenceQuote: "Team experience (20 points)",
            },
          ],
        },
        "institutional",
        { verifiedOnly: true },
      ),
    ).toMatchObject([
      {
        type: "portal_answers",
        headings: ["Community impact", "Team experience"],
        assumed: false,
      },
    ]);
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

  it("blocks pre-launch drafting for both Shophand listings from their published operating rule", () => {
    for (const id of ["shophand-small-business-boost", "shophand-small-business-boost-grant"]) {
      expect(
        draftVerdict(
          {
            id,
            title: "Shophand Small Business Boost Grant",
            funder: "Shophand",
            eligibilityReason: "",
            summaryText:
              "Shophand awards cash to a U.S. for-profit business that is already operating.",
            prerequisites: ["Actively operating business"],
          },
          { lifecycle_stage: "Idea / Pre-Launch", entity_type: "Sole Proprietor / Creator" },
          null,
          "software",
        ),
      ).toMatchObject({ status: "blocked", reason: expect.stringContaining("actively operating") });
    }
  });
});
