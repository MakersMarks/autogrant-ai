import { describe, expect, it } from "vitest";
import { evaluateProposalRedTeam } from "@/lib/ai/red-team";
import { genericParagraphs } from "@/lib/drafting/specific-detail";
import type { GrantRequirementBOM } from "@/lib/ai/rfp-parser";

/**
 * A baseline, not an award winner. Each draft uses the founder's own facts, a
 * named place or partner and a number, and no inflated wording. The checks
 * below must keep passing when a prompt or a rule changes, so a change that
 * lowers quality fails here before it reaches a founder.
 */

const federal = [
  "## 1. Community Need and Data",
  "In Scott County, 41% of households with a child under six cannot find licensed infant care. The Iowa Department of Health and Human Services counted 2,314 licensed slots in 2024 for 6,800 children, so the community need is measured, not described.",
  "",
  "## 2. Approach",
  "We will open two infant rooms in the Cedar Rapids building by March 2027. The project adds 24 slots, and each room follows the state's infant ratio of one teacher to four children.",
].join("\n");

const foundation = [
  "## Need",
  "Families in our neighborhood call the bakery asking for free birthday cakes for children in foster care. Last year we made 212 cakes for 96 families, and every family came through a caseworker at Four Oaks.",
  "",
  "## Project Design and Approach",
  "The project design keeps the same approach: a caseworker sends a name and a date, and our team bakes and delivers the cake within seven days. We will add a second oven in June 2027 to reach 300 cakes a year.",
].join("\n");

const sbir = [
  "## Technical Approach and Feasibility",
  "The technical approach has three steps. Our sensor measures soil nitrate in 90 seconds with a printed electrode. In the first 18 months we will build three prototypes and test them on 12 Iowa fields with the Cedar Rapids co-op, which gives the feasibility work a real operating environment.",
  "",
  "## Commercial Potential",
  "The commercial plan sells the sensor to agricultural co-ops at $1,200 per unit. We have 4 co-ops that signed letters of interest, and the first paid pilot starts in August 2027.",
].join("\n");

function bom(criteria: { criterion: string; weightPercent: number }[]): GrantRequirementBOM {
  return {
    grantId: "baseline",
    grantTitle: "Baseline grant",
    formatting: { submissionMedium: "portal_text_fields" },
    aiDraftableDocuments: [{ documentType: "project_narrative", requiredHeadings: [] }],
    userRequiredEvidence: [],
    rubricCriteria: criteria.map((item) => ({
      ...item,
      evidenceQuote: `${item.criterion} is worth ${item.weightPercent} points.`,
    })),
  };
}

const cases = [
  {
    name: "federal narrative",
    text: federal,
    criteria: [{ criterion: "Community need and data", weightPercent: 60 }],
  },
  {
    name: "foundation narrative",
    text: foundation,
    criteria: [{ criterion: "Project design and approach", weightPercent: 50 }],
  },
  {
    name: "SBIR technical narrative",
    text: sbir,
    criteria: [{ criterion: "Technical approach and feasibility", weightPercent: 50 }],
  },
];

describe("draft baseline", () => {
  it("does not treat a real service name as inflated wording", () => {
    const text = `${foundation}\n\nWe train foster parents through a six-week course.`;
    const result = evaluateProposalRedTeam({ proposalText: text, bom: bom([]) });
    const writing = result.modules.find((module) => module.id === "writing");
    expect(writing?.findings.map((finding) => finding.code)).not.toContain("banned_terms_found");
  });

  for (const item of cases) {
    it(`keeps the ${item.name} passing the banned-term, detail and rubric checks`, () => {
      const result = evaluateProposalRedTeam({ proposalText: item.text, bom: bom(item.criteria) });
      const writing = result.modules.find((module) => module.id === "writing");
      expect(writing?.findings.map((finding) => finding.code)).not.toContain("banned_terms_found");
      expect(writing?.findings.map((finding) => finding.code)).toContain("paragraphs_specific");
      expect(genericParagraphs(item.text)).toEqual([]);
      for (const criterion of result.funderRubric?.criteria ?? []) {
        expect(criterion.score).toBeGreaterThanOrEqual(60);
        expect(criterion.opensWithEvidence).toBe(true);
      }
    });
  }
});
