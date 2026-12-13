import { describe, expect, it } from "vitest";
import { scoreAgainstFunderRubric } from "@/lib/drafting/rubric-score";
import { evaluateProposalRedTeam } from "@/lib/ai/red-team";
import type { GrantRequirementBOM } from "@/lib/ai/rfp-parser";

const draft = [
  "## 1. Community Need",
  "In Scott County, 41% of households with children under six cannot find licensed care. Community data from the Iowa Department of Health and Human Services shows 2,314 licensed slots in 2024 for 6,800 children.",
  "",
  "## 2. Approach",
  "We will renovate two rooms and open 24 new slots by March 2027.",
].join("\n");

describe("funder rubric scorecard", () => {
  it("scores a criterion in the section that answers it", () => {
    const result = scoreAgainstFunderRubric({
      text: draft,
      criteria: [{ criterion: "Community need and data", weightPercent: 60 }],
    });

    const item = result?.criteria[0];
    expect(item?.sectionTitle).toBe("1. Community Need");
    expect(item?.score).toBeGreaterThanOrEqual(60);
    expect(item?.score).toBeLessThanOrEqual(100);
    expect(item?.matchedTerms).toContain("community");
    expect(item?.matchedTerms).toContain("data");
    expect(item?.figures).toBeGreaterThan(0);
    expect(item?.note).toContain("1. Community Need");
  });

  it("flags a section whose answer comes late, and passes one that opens with it", () => {
    const early = scoreAgainstFunderRubric({
      text: draft,
      criteria: [{ criterion: "Community need and data", weightPercent: 60 }],
    });
    expect(early?.criteria[0]?.opensWithEvidence).toBe(true);
    expect(early?.criteria[0]?.note).not.toContain("first two sentences");

    const late = scoreAgainstFunderRubric({
      text: [
        "## 1. Community Need",
        "There is a problem here that matters to everyone in the region.",
        "We hear about it every day from parents who call our office.",
        "We counted 6,800 children and 2,314 licensed slots in 2024.",
      ].join("\n"),
      criteria: [{ criterion: "Community need and data", weightPercent: 60 }],
    });
    expect(late?.criteria[0]?.opensWithEvidence).toBe(false);
    expect(late?.criteria[0]?.note).toContain("first two sentences");
  });

  it("gives an unanswered criterion zero and names no section", () => {
    const result = scoreAgainstFunderRubric({
      text: draft,
      criteria: [{ criterion: "Letters of support from partners", weightPercent: 20 }],
    });

    const item = result?.criteria[0];
    expect(item?.sectionTitle).toBeNull();
    expect(item?.score).toBe(0);
    expect(item?.note).toContain("No section answers");
  });

  it("weights only the criteria the funder gave a weight", () => {
    const result = scoreAgainstFunderRubric({
      text: draft,
      criteria: [
        { criterion: "Community need and data", weightPercent: 60 },
        { criterion: "Evaluation plan", weightPercent: 40 },
        { criterion: "Professional presentation" },
      ],
    });

    expect(result?.criteria).toHaveLength(3);
    expect(result?.publishedWeight).toBe(100);
    const weighted = (result?.criteria ?? []).filter(
      (item) => typeof item.weightPercent === "number",
    );
    const expected = Math.round(
      weighted.reduce((sum, item) => sum + (item.weightPercent ?? 0) * item.score, 0) /
        (result?.publishedWeight ?? 1),
    );
    expect(result?.weightedScore).toBe(expected);
  });

  it("returns no scorecard when the notice published no criteria", () => {
    expect(scoreAgainstFunderRubric({ text: draft, criteria: [] })).toBeNull();
  });

  it("counts one repeated criterion once", () => {
    const result = scoreAgainstFunderRubric({
      text: draft,
      criteria: [
        { criterion: "Community need and data", weightPercent: 50 },
        { criterion: "community NEED and data", weightPercent: 50 },
      ],
    });
    expect(result?.criteria).toHaveLength(1);
    expect(result?.publishedWeight).toBe(50);
  });

  it("is part of the red-team result the studio already shows", () => {
    const bom: GrantRequirementBOM = {
      grantId: "grant-1",
      grantTitle: "Community Innovation Grant",
      formatting: { submissionMedium: "portal_text_fields" },
      aiDraftableDocuments: [{ documentType: "project_narrative", requiredHeadings: [] }],
      userRequiredEvidence: [],
      rubricCriteria: [
        {
          criterion: "Community need and data",
          evidenceQuote: "Community need and data are worth 60 points.",
          weightPercent: 60,
        },
      ],
    };
    const result = evaluateProposalRedTeam({ proposalText: draft, bom });
    expect(result.funderRubric?.criteria[0]?.criterion).toBe("Community need and data");
    expect(result.funderRubric?.criteria[0]?.sectionTitle).toBe("1. Community Need");
  });
});
