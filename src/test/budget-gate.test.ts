import { describe, expect, it } from "vitest";
import {
  budgetFingerprint,
  budgetGateStatus,
  budgetRequiredByFunder,
  calculateBudget,
  type BudgetInput,
} from "@/lib/budget";

const budget = (overrides: Partial<BudgetInput> = {}): BudgetInput => ({
  track: "small_business",
  equipment: [
    {
      vendor: "Lab Supply Co.",
      quantity: 2,
      unitCost: 100,
      freight: 15,
      tax: 5,
      purpose: "Purchase lab supplies for the pilot.",
      milestone: "Complete the first 20 pilot tests.",
      basis: "Vendor quote Q-104",
    },
  ],
  institutional: [
    {
      category: "Personnel",
      basis: "20 hours at $50 per hour",
      amount: 1000,
      purpose: "Pay a project coordinator.",
      milestone: "Finish community enrollment by month 3.",
    },
  ],
  awardCeiling: 2000,
  costSharingPercentage: 20,
  ...overrides,
});

const planningBudget = (): BudgetInput =>
  budget({
    institutional: [
      {
        category: "Local launch marketing",
        basis: "Estimate: 30% share of the $1,000.00 remaining project cost.",
        amount: 1000,
        purpose: "Bring the first local customers.",
        milestone: "Month 2: start local outreach.",
        suggested: true,
        planningEstimate: true,
        estimateConfirmed: false,
      },
    ],
  });

describe("budgetRequiredByFunder", () => {
  it("does not force a budget when the Funder rules do not ask for one", () => {
    expect(budgetRequiredByFunder({})).toBe(false);
    expect(
      budgetRequiredByFunder({
        requiredDocuments: [{ label: "Cover Letter" }, { type: "project_narrative" }],
      }),
    ).toBe(false);
    expect(
      budgetRequiredByFunder({
        administrativeRequirements: [
          { category: "format", requirement: "Use 12 point type." },
          { category: "budget", requirement: "No matching funds are required." },
        ],
      }),
    ).toBe(true); // A budget-category rule is still a budget rule.
    expect(
      budgetRequiredByFunder({
        administrativeRequirements: [
          { category: "other", requirement: "No matching funds are required." },
          { category: "other", requirement: "No match requirement applies." },
        ],
      }),
    ).toBe(false);
  });

  it("requires a budget for budget documents, budget justifications, and match rules", () => {
    expect(
      budgetRequiredByFunder({ requiredDocuments: [{ documentType: "budget_justification" }] }),
    ).toBe(true);
    expect(
      budgetRequiredByFunder({ requiredDocuments: [{ label: "Project Budget Worksheet" }] }),
    ).toBe(true);
    expect(budgetRequiredByFunder({ costSharingPercentage: 10 })).toBe(true);
    expect(budgetRequiredByFunder({ matchRequired: true })).toBe(true);
    expect(
      budgetRequiredByFunder({
        administrativeRequirements: [{ category: "budget", requirement: "Show the match." }],
      }),
    ).toBe(true);
    expect(
      budgetRequiredByFunder({
        administrativeRequirements: [
          { category: "other", requirement: "Submit a budget narrative with the application." },
        ],
      }),
    ).toBe(true);
    expect(
      budgetRequiredByFunder({
        budgetRequired: false,
        requiredDocuments: [{ documentType: "budget_justification" }],
      }),
    ).toBe(false);
  });
});

describe("budgetGateStatus", () => {
  it("does not block when the Funder does not require a budget", () => {
    const status = budgetGateStatus({ budget: null, required: false });
    expect(status).toMatchObject({ required: false, ready: true, blockers: [] });
  });

  it("blocks a missing required budget", () => {
    const status = budgetGateStatus({ budget: null, required: true });
    expect(status.ready).toBe(false);
    expect(status.blockers.map((item) => item.code)).toContain("missing-budget");
  });

  it("passes a valid confirmed budget", () => {
    const input = budget();
    const status = budgetGateStatus({
      budget: input,
      calculation: calculateBudget(input),
      required: true,
      rules: { awardCeiling: 2000, matchPercentage: 20 },
    });
    expect(status.ready).toBe(true);
    expect(status.blockers).toEqual([]);
  });

  it("blocks an unreplaced planning line and passes it after replacement and confirmation", () => {
    const planned = planningBudget();
    const blocked = budgetGateStatus({
      budget: planned,
      calculation: calculateBudget(planned),
      required: true,
    });
    expect(blocked.ready).toBe(false);
    expect(blocked.blockers.map((item) => item.code)).toContain("planning-estimate");

    const replaced: BudgetInput = {
      ...planned,
      institutional: planned.institutional.map((item) => ({
        ...item,
        basis: "Vendor quote M-2026, dated December 18, 2026.",
        planningEstimate: false,
        estimateConfirmed: true,
      })),
    };
    const passed = budgetGateStatus({
      budget: replaced,
      calculation: calculateBudget(replaced),
      required: true,
    });
    expect(passed.ready).toBe(true);
  });

  it("blocks an equipment line with no store basis or applicant quote", () => {
    const input = budget({
      equipment: [
        {
          vendor: "Vendor",
          quantity: 1,
          unitCost: 10,
          freight: 0,
          tax: 0,
          purpose: "Buy the item.",
          milestone: "Month 1.",
        },
      ],
      institutional: [],
      costSharingPercentage: null,
    });
    const status = budgetGateStatus({
      budget: input,
      calculation: calculateBudget(input),
      required: true,
    });
    expect(status.ready).toBe(false);
    expect(status.blockers.map((item) => item.code)).toContain("missing-basis");
  });

  it("blocks a request over the Funder's ceiling", () => {
    const input = budget({ awardCeiling: null, costSharingPercentage: 0 });
    const status = budgetGateStatus({
      budget: input,
      calculation: calculateBudget(input),
      required: true,
      rules: { awardCeiling: 500 },
    });
    expect(status.ready).toBe(false);
    expect(status.blockers.map((item) => item.code)).toContain("over-ceiling");
  });

  it("blocks an exact-award shortfall and a match shortfall", () => {
    const input = budget({ exactAward: null });
    const exact = budgetGateStatus({
      budget: input,
      calculation: calculateBudget(input),
      required: true,
      rules: { exactAward: 1000 },
    });
    expect(exact.ready).toBe(false);
    expect(exact.blockers.map((item) => item.code)).toContain("exact-award-mismatch");

    const noMatch = budget({ costSharingPercentage: null });
    const match = budgetGateStatus({
      budget: noMatch,
      calculation: calculateBudget(noMatch),
      required: true,
      rules: { matchPercentage: 25 },
    });
    expect(match.ready).toBe(false);
    expect(match.blockers.map((item) => item.code)).toContain("match-shortfall");

    const requiredMatch = budgetGateStatus({
      budget: noMatch,
      calculation: calculateBudget(noMatch),
      required: true,
      rules: { matchRequired: true },
    });
    expect(requiredMatch.blockers.map((item) => item.code)).toContain("match-shortfall");
  });

  it("blocks a line the notice excludes and only warns on general unallowable rules", () => {
    const input = budget({
      institutional: [
        {
          category: "Debt repayment",
          basis: "Monthly loan payment",
          amount: 500,
          purpose: "Pay off the owner credit card balance.",
          milestone: "Clear the balance by month 6.",
        },
      ],
      awardCeiling: 2000,
    });
    const blocked = budgetGateStatus({
      budget: input,
      calculation: calculateBudget(input),
      required: true,
      rules: { unallowableCosts: ["debt repayment", "alcohol"] },
    });
    expect(blocked.ready).toBe(false);
    expect(blocked.blockers.map((item) => item.code)).toContain("unallowable-cost");

    const warned = budgetGateStatus({
      budget: input,
      calculation: calculateBudget(input),
      required: true,
      rules: {},
    });
    expect(warned.blockers.map((item) => item.code)).not.toContain("unallowable-cost");
    expect(warned.warnings.join(" ")).toMatch(/Debt and owner payments/);
  });

  it("changes the fingerprint when a budget line changes", () => {
    const input = budget();
    const changed = budget({
      institutional: [{ ...input.institutional[0]!, amount: 1200 }],
    });
    expect(budgetFingerprint(input)).not.toBe(budgetFingerprint(changed));
    expect(budgetFingerprint(null)).toBe("");
  });
});
