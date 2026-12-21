import { describe, expect, it } from "vitest";
import { auditBudgetFor, matchRequiredForCostShare } from "@/lib/drafting/audit-budget";
import { calculateBudget, type BudgetCalculation, type BudgetInput } from "@/lib/budget";

const budgetInput = (costSharingPercentage: number | null): BudgetInput => ({
  track: "small_business",
  equipment: [],
  institutional: [
    {
      category: "Project costs",
      basis: "Estimate",
      amount: 1_000,
      purpose: "Equipment",
      milestone: "Launch",
    },
  ],
  awardCeiling: 1_000,
  costSharingPercentage,
  exactAward: 1_000,
});

const calculation: BudgetCalculation = {
  valid: true,
  errors: [],
  equipmentTotal: 0,
  institutionalTotal: 1_000,
  totalProjectCost: 1_000,
  grantRequest: 1_000,
  requiredMatch: 0,
};

describe("auditBudgetFor", () => {
  it("does not require matching funds when cost share is zero or blank", () => {
    for (const value of [0, null]) {
      const budget = auditBudgetFor({
        budgetInput: budgetInput(value),
        budgetCalculation: calculation,
        lineItems: [],
      });
      expect(budget.matchRequired).toBe(false);
      expect(budget.requiredMatchAmount).toBeUndefined();
      expect(budget.matchRate).toBeUndefined();
      expect(budget.requestedAmount).toBe(1_000);
    }
    expect(matchRequiredForCostShare(0)).toBe(false);
    expect(matchRequiredForCostShare(null)).toBe(false);
    expect(matchRequiredForCostShare(undefined)).toBe(false);
  });

  it("keeps a required match and its rate when cost share is positive", () => {
    const budget = auditBudgetFor({
      budgetInput: budgetInput(20),
      budgetCalculation: { ...calculation, requiredMatch: 200 },
      lineItems: [{ label: "Equipment", amount: 1_000 }],
    });
    expect(budget).toMatchObject({
      matchRequired: true,
      requestedAmount: 1_000,
      requiredMatchAmount: 200,
      matchRate: 0.2,
      ceiling: 1_000,
    });
    expect(matchRequiredForCostShare(20)).toBe(true);
  });

  it("passes calculated totals and equipment lines for narrative reconciliation", () => {
    const input: BudgetInput = {
      track: "small_business",
      equipment: [
        {
          vendor: "Cedar Vending",
          quantity: 2,
          unitCost: 1_500,
          freight: 100,
          tax: 0,
          purpose: "Make the pilot product",
          milestone: "Pilot launch",
          basis: "Written quote",
        },
      ],
      institutional: [
        {
          category: "Project costs",
          basis: "Estimate",
          amount: 1_000,
          purpose: "Train staff",
          milestone: "Launch month",
        },
      ],
      awardCeiling: 5_000,
      costSharingPercentage: 20,
      exactAward: null,
    };
    const calculation = calculateBudget(input);
    const budget = auditBudgetFor({
      budgetInput: input,
      budgetCalculation: calculation,
      lineItems: [{ label: "Project costs", amount: 1_000 }],
    });
    expect(budget).toMatchObject({
      requestedAmount: 3_280,
      requiredMatchAmount: 820,
      totalProjectCost: 4_100,
      equipmentTotal: 3_100,
      institutionalTotal: 1_000,
    });
    expect(budget.equipmentLines?.[0]).toMatchObject({
      vendor: "Cedar Vending",
      quantity: 2,
      unitCost: 1_500,
      freight: 100,
      tax: 0,
      lineTotal: 3_100,
    });
  });
});
