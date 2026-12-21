import { describe, expect, it } from "vitest";
import {
  generateGateBlockers,
  packageGateBlockers,
} from "@/lib/drafting/generate-gate";
import type { FunderRequirements } from "@/lib/ai/proposal-policy";
import type { GrantRequirementBOM } from "@/lib/ai/rfp-parser";
import { evaluateProposalRedTeam, type RedTeamResult } from "@/lib/ai/red-team";
import { buildGrantPlaybook } from "@/lib/grants/grant-playbook";

const verifiedRequirements = {
  grantId: "g1",
  grantTitle: "Test Grant",
  dossierState: "verified" as const,
  formatting: { submissionMedium: "portal_text_fields" as const },
  aiDraftableDocuments: [],
  extractedPrompts: [
    {
      question: "Describe the local need and the plan you will deliver in the first year.",
      evidenceQuote: "Describe the local need and the plan you will deliver in the first year.",
    },
  ],
  userRequiredEvidence: [],
} as unknown as FunderRequirements;

const base = {
  dossierState: "verified" as const,
  dossierMissing: [],
  requirements: verifiedRequirements,
  deadlinePassed: false,
  readChecked: true,
  eligibilityReason: null,
  track: "new" as const,
  factsText: "Legal status and EIN: Iowa LLC, registered May 2026.",
  budgetRequired: false,
  budgetStatus: null,
  preflightWarnings: [],
};

describe("generate gate", () => {
  it("blocks an unverified dossier or a notice with no structure", () => {
    const partial = generateGateBlockers({
      ...base,
      dossierState: "partial",
      dossierMissing: ["Scoring rubric"],
      requirements: null,
    });
    expect(partial.map((blocker) => blocker.id)).toContain("dossier-state");
    expect(partial.find((blocker) => blocker.id === "dossier-state")?.message).toContain(
      "Scoring rubric",
    );
    expect(partial.map((blocker) => blocker.id)).toContain("requirements");
  });

  it("lets pasted portal questions draft from a partial dossier", () => {
    const pasted = {
      ...verifiedRequirements,
      dossierState: "partial",
      extractedPrompts: [
        {
          question: "Describe your business.",
          evidenceQuote: "Describe your business.",
          userProvided: true,
        },
      ],
    } as unknown as FunderRequirements;
    const blockers = generateGateBlockers({
      ...base,
      dossierState: "partial",
      dossierMissing: [
        "Some application questions were pasted from the funder portal. Confirm the exact wording, limits and weights in the portal before you submit",
      ],
      requirements: pasted,
      factsText: `${base.factsText}\nFunder question 1: We serve 40 farms in Linn County.`,
    });
    expect(blockers.map((blocker) => blocker.id)).not.toContain("dossier-state");
  });

  it("asks for the Funder's own prompt before drafting", () => {
    const blockers = generateGateBlockers(base);
    expect(blockers.map((blocker) => blocker.id)).toContain("interview");
    expect(blockers.find((blocker) => blocker.id === "interview")?.message).toContain(
      "Describe the local need",
    );
  });

  it("opens when the legal gate, Funder prompt, dossier and budget pass", () => {
    const blockers = generateGateBlockers({
      ...base,
      factsText: `${base.factsText}\nFunder question 1: We serve 40 farms in Linn County.`,
    });
    expect(blockers).toEqual([]);
  });

  it("blocks Generate when the Funder requires a budget and it is missing", () => {
    const blockers = generateGateBlockers({
      ...base,
      factsText: `${base.factsText}\nFunder question 1: We serve 40 farms in Linn County.`,
      budgetRequired: true,
      budgetStatus: {
        required: true,
        ready: false,
        complete: false,
        blockers: [{ code: "missing-budget", message: "This Funder requires a budget." }],
        warnings: [],
      },
    });
    expect(blockers.map((blocker) => blocker.id)).toContain("budget:missing-budget");
  });

  const innovationBom = {
    ...verifiedRequirements,
    rubricCriteria: [{ criterion: "Innovation and creativity", weightPercent: 30 }],
  } as unknown as GrantRequirementBOM;
  const innovationRequirements = innovationBom as unknown as FunderRequirements;
  const answeredPrompt = `${base.factsText}\nFunder question 1: We serve 40 farms in Linn County.`;

  it("blocks a high-weight rubric criterion that no prompt or evidence covers", () => {
    const blockers = generateGateBlockers({
      ...base,
      requirements: innovationRequirements,
      factsText: answeredPrompt,
    });
    const interview = blockers.find((blocker) => blocker.id === "interview");
    expect(interview?.message).toContain("Innovation and creativity");
    expect(interview?.message).toContain("30%");
    expect(interview?.fix).toBe("interview");
  });

  it("unlocks a high-weight criterion proven by profile, budget or Vault evidence", () => {
    const blockers = generateGateBlockers({
      ...base,
      requirements: innovationRequirements,
      factsText: answeredPrompt,
      evidenceText: "Vault: 2026 innovation and creativity pilot report with 12 customers",
    });
    expect(blockers).toEqual([]);
  });

  it("still blocks when the saved answer for a high-weight criterion is vague", () => {
    const blockers = generateGateBlockers({
      ...base,
      requirements: innovationRequirements,
      factsText: `${answeredPrompt}\nCriterion evidence — Innovation and creativity: We are a top-tier team.`,
    });
    const interview = blockers.find((blocker) => blocker.id === "interview");
    expect(interview?.message).toContain("Innovation and creativity");
  });

  it("requires a criterion with explicit reviewer instructions even below 20% weight", () => {
    const bom = {
      ...verifiedRequirements,
      rubricCriteria: [
        {
          criterion: "Leadership",
          weightPercent: 10,
          evidenceQuote: "Leadership (10 points). Reviewers score named leaders and dates.",
        },
      ],
    } as unknown as GrantRequirementBOM;
    const playbook = buildGrantPlaybook({
      grantId: "g1",
      title: "Test Grant",
      bom,
    });
    expect(playbook.criteria[0]?.reviewerInstructions).toBe(
      "Reviewers score named leaders and dates",
    );
    const blockers = generateGateBlockers({
      ...base,
      requirements: bom as unknown as FunderRequirements,
      playbook,
      factsText: answeredPrompt,
    });
    const interview = blockers.find((blocker) => blocker.id === "interview");
    expect(interview?.message).toContain("Leadership");
    expect(interview?.message).toContain("reviewer instructions");
  });
});

describe("package gate", () => {
  const passing = {
    readiness: { ready: true, blocking: [] },
    dossierState: "verified" as const,
    requirements: verifiedRequirements,
    audit: null,
    budgetRequired: false,
    budgetStatus: null,
    openPlaceholders: [],
    scaffoldSections: [],
    applicantApproved: true,
  };

  it("passes only after approval with no bracket, scaffold or blocker", () => {
    expect(packageGateBlockers(passing)).toEqual([]);
    const blocked = packageGateBlockers({
      ...passing,
      applicantApproved: false,
      openPlaceholders: ["[City]"],
    });
    expect(blocked.map((blocker) => blocker.id)).toEqual(
      expect.arrayContaining(["approval", "brackets"]),
    );
  });

  it("blocks export on a critical audit finding", () => {
    const audit = {
      modules: [
        {
          id: "structure",
          weight: 25,
          score: 0,
          findings: [{ code: "missing_headings", message: "Missing required heading: Need." }],
        },
      ],
      funderRubric: null,
    } as unknown as RedTeamResult;
    const blocked = packageGateBlockers({ ...passing, audit });
    expect(blocked.map((blocker) => blocker.id)).toContain("audit:missing_headings");
  });

  it("blocks export when a high-weight criterion has no proof", () => {
    const audit = {
      modules: [],
      funderRubric: {
        weightedScore: 40,
        publishedWeight: 40,
        criteria: [
          {
            criterion: "Community need",
            weightPercent: 40,
            score: 40,
            sectionTitle: null,
            opensWithEvidence: false,
            note: "No matching section was found.",
          },
        ],
      },
    } as unknown as RedTeamResult;
    const blocked = packageGateBlockers({ ...passing, audit });
    expect(blocked.map((blocker) => blocker.id)).toContain("rubric:Community need");
  });

  it("blocks export on preflight budget and space-budget failures", () => {
    const audit = evaluateProposalRedTeam({
      proposalText: "## Plan\nWe will buy tools for $9,999.",
      bom: {
        ...verifiedRequirements,
        aiDraftableDocuments: [],
        userRequiredEvidence: [],
      } as unknown as GrantRequirementBOM,
      budget: { requestedAmount: 8000, ceiling: 10000 },
      spaceBudget: {
        sections: [{ title: "Plan", targetWords: 2, sharePercent: 20 }],
      },
    });
    const blocked = packageGateBlockers({ ...passing, audit });
    expect(blocked.map((blocker) => blocker.id)).toEqual(
      expect.arrayContaining([
        "audit:budget_total_narrative_mismatch",
        "audit:budget_amount_narrative_mismatch",
        "audit:space_budget_exceeded",
      ]),
    );
    expect(blocked.every((blocker) => blocker.fix === "audit")).toBe(true);
  });

  it("shows review-level low-density findings without locking export", () => {
    const filler =
      "Our team is deeply committed to serving every family with care, respect and a strong focus on quality, and we believe that this work matters to the whole region in a lasting way.";
    const audit = evaluateProposalRedTeam({
      proposalText: `## Approach\n\n${filler}`,
      bom: {
        ...verifiedRequirements,
        extractedPrompts: [],
        rubricCriteria: [],
        aiDraftableDocuments: [{ documentType: "project_narrative", requiredHeadings: [] }],
        userRequiredEvidence: [],
      } as unknown as GrantRequirementBOM,
    });
    expect(audit.reviewerReadiness.criticalCount).toBe(0);
    expect(audit.reviewerReadiness.fixes.some((fix) => fix.code === "paragraphs_without_detail")).toBe(
      true,
    );
    expect(packageGateBlockers({ ...passing, audit }).map((blocker) => blocker.id)).not.toContain(
      "audit:paragraphs_without_detail",
    );
  });

  it("treats identical paragraph lengths as a review, not an export block", () => {
    const audit = evaluateProposalRedTeam({
      proposalText: [
        "## Need",
        "Staff visit each farm twice a year.",
        "Families bring produce to market each week.",
        "Partners meet at the office every month.",
      ].join("\n\n"),
      bom: {
        ...verifiedRequirements,
        extractedPrompts: [],
        rubricCriteria: [],
        aiDraftableDocuments: [{ documentType: "project_narrative", requiredHeadings: [] }],
        userRequiredEvidence: [],
      } as unknown as GrantRequirementBOM,
    });
    const codes =
      audit.modules.find((module) => module.id === "writing")?.findings.map(({ code }) => code) ??
      [];
    expect(codes).toContain("repetitive_lengths_or_sentences");
    expect(audit.reviewerReadiness.criticalCount).toBe(0);
    expect(packageGateBlockers({ ...passing, audit }).map((blocker) => blocker.id)).not.toContain(
      "audit:repetitive_lengths_or_sentences",
    );
  });
});
