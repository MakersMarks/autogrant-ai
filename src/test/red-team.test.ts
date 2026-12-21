import { describe, expect, it } from "vitest";
import {
  evaluateProposalRedTeam,
  redTeamFindingIsProblem,
  redTeamRubricWeights,
  type RedTeamInput,
} from "@/lib/ai/red-team";
import type { GrantRequirementBOM } from "@/lib/ai/rfp-parser";

const bom: GrantRequirementBOM = {
  grantId: "grant-1",
  grantTitle: "Community Innovation Grant",
  formatting: { submissionMedium: "portal_text_fields", wordCountLimit: 100 },
  aiDraftableDocuments: [
    {
      documentType: "project_narrative",
      requiredHeadings: ["Project Need", "Project Plan"],
      wordLimitsPerSection: { "Project Need": 20 },
    },
  ],
  userRequiredEvidence: [
    {
      evidenceId: "quote-1",
      name: "Vendor quote",
      category: "vendor_quote",
      isMandatory: true,
      reason: "Confirm project costs",
      autoMatchVaultTag: "quote",
    },
  ],
};

const completeProposal = [
  "## 1. Project Need",
  "Local clinics report long scheduling delays. The pilot will document baseline wait times.",
  "",
  "## 2. Project Plan",
  "We will build a scheduling tool and test it with three clinics. Staff will review results monthly.",
  "The grant request is $8,000 and includes a required match of $2,000, with $2,500 committed.",
].join("\n");

describe("deterministic proposal red-team rubric", () => {
  it("uses the five fixed module weights and awards a complete, compliant proposal 100", () => {
    const weights = Object.values(redTeamRubricWeights);
    expect(weights).toEqual([25, 25, 20, 15, 15]);
    expect(weights.reduce((sum, weight) => sum + weight, 0)).toBe(100);

    const input: RedTeamInput = {
      proposalText: completeProposal,
      bom,
      availableEvidenceIds: ["quote-1"],
      budget: {
        requestedAmount: 8000,
        ceiling: 10000,
        matchRequired: true,
        requiredMatchAmount: 2000,
        committedMatchAmount: 2500,
      },
    };
    const result = evaluateProposalRedTeam(input);

    expect(result.score).toBe(100);
    expect(result.maxScore).toBe(100);
    expect(result.assessment).toContain("deterministic heuristic");
    expect(result.modules.map(({ weight }) => weight)).toEqual([25, 25, 20, 15, 15]);
  });

  it("reports missing headings, mandatory evidence, word-limit issues, and budget shortfalls", () => {
    const result = evaluateProposalRedTeam({
      proposalText: "## Project Need\n" + Array(25).fill("word").join(" "),
      bom,
      availableEvidenceIds: [],
      budget: {
        requestedAmount: 12000,
        ceiling: 10000,
        matchRequired: true,
        requiredMatchAmount: 2000,
        committedMatchAmount: 500,
      },
    });

    expect(result.score).toBeLessThan(100);
    expect(
      result.modules.find(({ id }) => id === "structure")?.findings.map(({ code }) => code),
    ).toContain("missing_headings");
    expect(
      result.modules.find(({ id }) => id === "structure")?.findings.map(({ code }) => code),
    ).toContain("section_word_limit_exceeded");
    expect(result.modules.find(({ id }) => id === "evidence")?.findings[0]?.code).toBe(
      "required_evidence_missing",
    );
    expect(result.modules.find(({ id }) => id === "budgetCeiling")?.findings[0]?.code).toBe(
      "ceiling_exceeded",
    );
    expect(result.modules.find(({ id }) => id === "matchConsistency")?.findings[0]?.code).toBe(
      "match_shortfall",
    );
    expect(
      result.fiveCs.find(({ id }) => id === "compliance")?.findings.map(({ code }) => code),
    ).not.toContain("ceiling_exceeded");
    expect(
      result.fiveCs.find(({ id }) => id === "consistency")?.findings.map(({ code }) => code),
    ).toContain("ceiling_exceeded");
  });

  it("matches required evidence against the Vault slot tag extracted from the solicitation", () => {
    const result = evaluateProposalRedTeam({
      proposalText: completeProposal,
      bom,
      availableEvidenceIds: ["quote"],
    });

    expect(result.modules.find(({ id }) => id === "evidence")?.findings[0]?.code).toBe(
      "required_evidence_available",
    );
  });

  it("handles empty text, unconfigured limits, and optional match information deterministically", () => {
    const result = evaluateProposalRedTeam({
      proposalText: "",
      bom: {
        ...bom,
        formatting: { submissionMedium: "portal_text_fields" },
        aiDraftableDocuments: [{ documentType: "project_narrative", requiredHeadings: [] }],
        userRequiredEvidence: [],
      },
    });

    expect(result.modules.find(({ id }) => id === "writing")?.score).toBe(0);
    expect(result.modules.find(({ id }) => id === "evidence")?.score).toBe(25);
    expect(result.modules.find(({ id }) => id === "budgetCeiling")?.score).toBe(15);
    expect(result.modules.find(({ id }) => id === "matchConsistency")?.score).toBe(15);
    expect(
      result.modules.find(({ id }) => id === "structure")?.findings.map(({ code }) => code),
    ).toContain("word_limits_unspecified");
  });

  it("penalizes configured banned phrases, repeated lengths, and bullet-heavy text", () => {
    const result = evaluateProposalRedTeam({
      proposalText: [
        "## Project Need",
        "- delve into the problem",
        "- This is a repeated sentence.",
        "- This is a repeated sentence.",
        "",
        "## Project Plan",
        "- Short plan.",
      ].join("\n"),
      bom: {
        ...bom,
        formatting: { submissionMedium: "portal_text_fields" },
        aiDraftableDocuments: [{ documentType: "project_narrative", requiredHeadings: [] }],
        userRequiredEvidence: [],
      },
    });

    const writing = result.modules.find(({ id }) => id === "writing");
    expect(writing?.score).toBeLessThan(20);
    expect(writing?.findings.map(({ code }) => code)).toEqual(
      expect.arrayContaining(["banned_terms_found", "varied_lengths", "bullet_heavy"]),
    );
  });

  it("flags uncovered verified funder prompts and criteria instead of treating the general rubric as complete", () => {
    const result = evaluateProposalRedTeam({
      proposalText: completeProposal,
      bom: {
        ...bom,
        extractedPrompts: [
          {
            question: "How will project activities improve measurable rural access?",
            evidenceQuote: "Describe measurable improvements to rural access.",
          },
        ],
        rubricCriteria: [
          {
            criterion: "Project outcomes and evaluation",
            evidenceQuote: "Projects will be evaluated on outcomes and evaluation methods.",
            weightPercent: 25,
          },
        ],
      },
    });
    const structure = result.modules.find(({ id }) => id === "structure");
    expect(structure?.findings.map(({ code }) => code)).toContain("funder_prompts_unverified");
    expect(structure?.findings.map(({ code }) => code)).toContain("funder_criteria_unverified");
    expect(structure?.findings.map(({ code }) => code)).toContain(
      "funder_prompt_or_criterion_coverage_approximate",
    );
  });

  it("reports a budget line item whose amount or narrative activity is missing", () => {
    const result = evaluateProposalRedTeam({
      proposalText: `${completeProposal}\nWe will purchase equipment for the project.`,
      bom,
      budget: {
        requestedAmount: 8000,
        lineItems: [
          {
            label: "Scheduling software",
            amount: 3500,
            purpose: "Build the scheduling platform",
            milestone: "Pilot launch",
          },
        ],
      },
    });
    const budget = result.modules.find(({ id }) => id === "budgetCeiling");
    expect(budget?.findings.map(({ code }) => code)).toContain("budget_item_narrative_mismatch");
  });

  it("maps the audit to the 5 Cs", () => {
    const result = evaluateProposalRedTeam({
      proposalText: completeProposal,
      bom,
      availableEvidenceIds: ["quote-1"],
      sourceFacts: ["$8,000", "$2,000", "$2,500"],
      budget: {
        requestedAmount: 8000,
        ceiling: 10000,
        matchRequired: true,
        requiredMatchAmount: 2000,
        committedMatchAmount: 2500,
        lineItems: [{ label: "Scheduling tool", amount: 8000, purpose: "Build a scheduling tool" }],
      },
    });

    expect(result.fiveCs.map(({ id }) => id)).toEqual([
      "compliance",
      "completeness",
      "coherence",
      "consistency",
      "correctness",
    ]);
    expect(result.fiveCs.find(({ id }) => id === "compliance")?.status).toBe("pass");
    expect(result.fiveCs.find(({ id }) => id === "coherence")?.status).toBe("pass");
    expect(result.fiveCs.find(({ id }) => id === "consistency")?.status).toBe("pass");
    expect(result.fiveCs.find(({ id }) => id === "correctness")?.status).toBe("pass");
    expect(result.fiveCs.find(({ id }) => id === "completeness")?.status).toBe("review");
  });

  it("marks missing headings and evidence as compliance and completeness failures", () => {
    const result = evaluateProposalRedTeam({
      proposalText: "## Project Need\nshort",
      bom,
      availableEvidenceIds: [],
    });

    expect(result.fiveCs.find(({ id }) => id === "compliance")?.status).toBe("fail");
    expect(result.fiveCs.find(({ id }) => id === "completeness")?.status).toBe("fail");
  });

  it("marks an unchecked figure set as a correctness review, not a pass", () => {
    const result = evaluateProposalRedTeam({
      proposalText: completeProposal,
      bom,
      availableEvidenceIds: ["quote-1"],
      budget: {
        requestedAmount: 8000,
        ceiling: 10000,
        matchRequired: true,
        requiredMatchAmount: 2000,
        committedMatchAmount: 2500,
        lineItems: [{ label: "Scheduling tool", amount: 8000, purpose: "Build a scheduling tool" }],
      },
    });

    const correctness = result.fiveCs.find(({ id }) => id === "correctness");
    expect(correctness?.status).toBe("review");
    expect(correctness?.findings.map(({ code }) => code)).toContain("figures_not_checked");
  });

  it("marks banned terms as a coherence failure and a budget mismatch as a consistency failure", () => {
    const coherence = evaluateProposalRedTeam({
      proposalText: "## Project Need\ndelve into the problem.",
      bom: {
        ...bom,
        aiDraftableDocuments: [{ documentType: "project_narrative", requiredHeadings: [] }],
        userRequiredEvidence: [],
      },
      availableEvidenceIds: [],
    });
    expect(coherence.fiveCs.find(({ id }) => id === "coherence")?.status).toBe("fail");

    const consistency = evaluateProposalRedTeam({
      proposalText: completeProposal,
      bom,
      availableEvidenceIds: ["quote-1"],
      budget: {
        requestedAmount: 9000,
        ceiling: 10000,
        matchRequired: true,
        requiredMatchAmount: 2000,
        committedMatchAmount: 500,
      },
    });
    expect(consistency.fiveCs.find(({ id }) => id === "consistency")?.status).toBe("fail");
  });

  it("uses one owner for pass, review, and fix findings", () => {
    expect(redTeamFindingIsProblem("missing_headings")).toBe(true);
    expect(redTeamFindingIsProblem("figures_not_checked")).toBe(false);
    expect(redTeamFindingIsProblem("headings_present")).toBe(false);
  });

  it("checks extracted prompt-level word and character limits", () => {
    const result = evaluateProposalRedTeam({
      proposalText: "## Describe project impact\nThis answer has six exact words.",
      bom: {
        ...bom,
        extractedPrompts: [
          {
            question: "Describe project impact",
            evidenceQuote: "Describe project impact in the application.",
            maxWords: 5,
            maxCharacters: 20,
          },
        ],
      },
    });
    const findings = result.modules.find(({ id }) => id === "structure")?.findings;

    expect(findings?.map(({ code }) => code)).toContain("prompt_word_limit_exceeded");
    expect(findings?.map(({ code }) => code)).toContain("prompt_character_limit_exceeded");
  });

  it("reconciles budget totals, narrative amounts, and equipment lines against calculateBudget values", () => {
    const budget = {
      requestedAmount: 8000,
      requiredMatchAmount: 2000,
      committedMatchAmount: 2500,
      totalProjectCost: 10000,
      equipmentTotal: 3500,
      institutionalTotal: 6500,
      ceiling: 10000,
      matchRequired: true,
      lineItems: [
        {
          label: "Scheduling software",
          amount: 6500,
          purpose: "Build the scheduling platform",
          milestone: "Pilot launch",
        },
      ],
      equipmentLines: [
        {
          vendor: "Cedar Vending",
          quantity: 2,
          unitCost: 1700,
          freight: 100,
          tax: 0,
          lineTotal: 3500,
        },
      ],
    };
    const alignedText = [
      "## Project Need",
      "We serve 96 clinics in Linn County. Baseline wait times average 14 days.",
      "## Project Plan",
      "The grant request is $8,000.00. The total project cost is $10,000.00.",
      "We commit $2,500.00 in cash against the required match of $2,000.00 for this project.",
      "Equipment total is $3,500.00. Institutional total is $6,500.00 for the first pilot.",
      "Cedar Vending: 2 unit(s) at $1,700.00 each, plus $100.00 freight and $0.00 tax; line total $3,500.00.",
      "Purpose: Build the scheduling platform. Milestone: Pilot launch.",
      "Scheduling software costs $6,500.00. Purpose: Build the scheduling platform for the new pilot. Milestone: Pilot launch and train staff.",
    ].join("\n\n");
    const aligned = evaluateProposalRedTeam({
      proposalText: alignedText,
      bom,
      availableEvidenceIds: ["quote-1"],
      budget,
    });
    const alignedBudget = aligned.modules.find(({ id }) => id === "budgetCeiling");
    const alignedCodes = alignedBudget?.findings.map(({ code }) => code) ?? [];
    expect(alignedCodes).not.toContain("budget_amount_narrative_mismatch");
    expect(alignedCodes).not.toContain("budget_total_narrative_mismatch");
    expect(alignedCodes).not.toContain("equipment_line_narrative_mismatch");
    expect(aligned.reviewerReadiness.criticalCount).toBe(0);

    const brokenText = alignedText
      .replace("$10,000.00", "$12,000.00")
      .replace("line total $3,500.00", "line total $3,000.00");
    const broken = evaluateProposalRedTeam({
      proposalText: brokenText,
      bom,
      availableEvidenceIds: ["quote-1"],
      budget,
    });
    const brokenCodes =
      broken.modules.find(({ id }) => id === "budgetCeiling")?.findings.map(({ code }) => code) ?? [];
    expect(brokenCodes).toContain("budget_total_narrative_mismatch");
    expect(brokenCodes).toContain("budget_amount_narrative_mismatch");
    expect(brokenCodes).toContain("equipment_line_narrative_mismatch");
    expect(broken.reviewerReadiness.status).toBe("blocked");
    expect(
      broken.reviewerReadiness.fixes.some(
        (fix) => fix.severity === "critical" && fix.suggestion.length > 0,
      ),
    ).toBe(true);
  });

  it("flags a section over its point-weighted space budget", () => {
    const result = evaluateProposalRedTeam({
      proposalText: [
        "## Project Need",
        "We serve 96 clinics.",
        "",
        "## Project Plan",
        Array(12).fill("word").join(" "),
      ].join("\n"),
      bom: {
        ...bom,
        formatting: { submissionMedium: "portal_text_fields" },
        aiDraftableDocuments: [
          { documentType: "project_narrative", requiredHeadings: ["Project Need", "Project Plan"] },
        ],
        userRequiredEvidence: [],
      },
      spaceBudget: {
        totalWords: 20,
        sections: [{ title: "Project Plan", targetWords: 6, sharePercent: 30 }],
      },
    });
    const structure = result.modules.find(({ id }) => id === "structure");
    const finding = structure?.findings.find(({ code }) => code === "space_budget_exceeded");
    expect(finding?.message).toContain("space budget is 6 words (30%");
    expect(redTeamFindingIsProblem("space_budget_exceeded")).toBe(true);
    expect(result.reviewerReadiness.criticalCount).toBeGreaterThan(0);
  });

  it("checks a space budget when the draft heading is shorter than the question title", () => {
    const result = evaluateProposalRedTeam({
      proposalText: [
        "## Community & Market Need",
        Array(40).fill("word").join(" "),
        "",
        "## Approach",
        "We serve 96 farms and will train six staff.",
      ].join("\n"),
      bom: {
        ...bom,
        formatting: { submissionMedium: "portal_text_fields" },
        aiDraftableDocuments: [
          {
            documentType: "project_narrative",
            requiredHeadings: ["Community & Market Need", "Approach"],
          },
        ],
        userRequiredEvidence: [],
      },
      spaceBudget: {
        totalWords: 20,
        sections: [
          { title: "Describe the local need and the market you serve.", targetWords: 10, sharePercent: 60 },
          { title: "Describe your plan.", targetWords: 10, sharePercent: 40 },
        ],
      },
    });
    const structure = result.modules.find(({ id }) => id === "structure");
    const findings = structure?.findings.filter(({ code }) => code === "space_budget_exceeded") ?? [];
    expect(
      findings.some((finding) =>
        finding.message.includes(
          "Community & Market Need has 40 words; its space budget is 10 words (60% ",
        ),
      ),
    ).toBe(true);
  });

  it("catches a role-stated budget amount that conflicts with calculateBudget", () => {
    const result = evaluateProposalRedTeam({
      proposalText: [
        "## Project Need",
        "We serve 96 clinics in Linn County.",
        "",
        "## Project Plan",
        "The total project cost is $8,000. The grant request is $8,000.",
        "",
        "## Budget Justification",
        "The total project cost is $10,000. The applicant requests $8,000.",
      ].join("\n"),
      bom,
      budget: {
        requestedAmount: 8000,
        totalProjectCost: 10000,
        equipmentTotal: 0,
        institutionalTotal: 0,
      },
    });
    const mismatch = result.modules
      .find(({ id }) => id === "budgetCeiling")
      ?.findings.find(
        ({ code, message }) =>
          code === "budget_total_narrative_mismatch" && message.includes("total project cost"),
      );
    expect(mismatch?.message).toContain("$8,000");
    expect(mismatch?.message).toContain("$10,000");
  });
});
