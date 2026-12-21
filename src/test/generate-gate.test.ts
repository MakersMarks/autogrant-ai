import { describe, expect, it } from "vitest";
import {
  generateGateBlockers,
  packageGateBlockers,
} from "@/lib/drafting/generate-gate";
import type { FunderRequirements } from "@/lib/ai/proposal-policy";
import type { RedTeamResult } from "@/lib/ai/red-team";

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
});
