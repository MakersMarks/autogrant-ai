import { describe, expect, it } from "vitest";
import {
  buildBudgetJustification,
  calculateBudget,
  federalBudgetCategoryNames,
  type BudgetInput,
  type FederalBudgetCosts,
} from "@/lib/budget";

const budget = (overrides: Partial<BudgetInput> = {}): BudgetInput => ({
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

describe("budget justification basis", () => {
  it("cites the store, link and read date when a unit price came from a page", () => {
    const input = budget();
    input.equipment[0] = {
      ...input.equipment[0]!,
      priceSource:
        "minervabeauty.com, “Hydraulic Styling Chair”, https://www.minervabeauty.com/chair, price read December 9, 2026",
    };
    const justification = buildBudgetJustification(input, calculateBudget(input));
    expect(justification).toContain(
      "Basis: minervabeauty.com, “Hydraulic Styling Chair”, https://www.minervabeauty.com/chair, price read December 9, 2026.",
    );
  });

  it("cites the applicant quote basis when no store page was read", () => {
    const input = budget();
    const justification = buildBudgetJustification(input, calculateBudget(input));
    expect(justification).toContain("Basis: Vendor quote Q-104.");
    expect(justification).not.toContain("price read");
  });
});

describe("fixed award tie-out", () => {
  it("blocks a budget that does not add up to the exact award", () => {
    const result = calculateBudget(budget({ exactAward: 1000 }));
    expect(result.valid).toBe(false);
    expect(result.errors).toContain(
      "This program awards $1,000.00. The request is $976.00, so the budget is $24.00 short.",
    );
  });

  it("accepts a budget that matches the exact award to the cent", () => {
    const result = calculateBudget(budget({ exactAward: 976 }));
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });
});

describe("budget calculations", () => {
  it("calculates equipment and institutional totals, grant request, and match", () => {
    const result = calculateBudget(budget());
    expect(result).toMatchObject({
      valid: true,
      equipmentTotal: 220,
      institutionalTotal: 1000,
      totalProjectCost: 1220,
      grantRequest: 976,
      requiredMatch: 244,
    });
  });

  it("rejects negative and non-finite line item values", () => {
    const result = calculateBudget(
      budget({
        equipment: [
          {
            vendor: "Vendor",
            quantity: -1,
            unitCost: Number.POSITIVE_INFINITY,
            freight: 0,
            tax: 0,
          },
        ],
      }),
    );
    expect(result.valid).toBe(false);
    expect(result.errors.join(" ")).toContain("quantity must be a nonnegative finite number");
    expect(result.errors.join(" ")).toContain("unit cost must be a nonnegative finite number");
  });

  it("enforces the award ceiling on the calculated grant request", () => {
    const result = calculateBudget(budget({ awardCeiling: 900, costSharingPercentage: 0 }));
    expect(result.valid).toBe(false);
    expect(result.errors).toContain("Grant request exceeds the entered award ceiling.");
  });

  it("requires a valid match percentage and allows explicitly absent terms", () => {
    expect(calculateBudget(budget({ costSharingPercentage: 101 })).valid).toBe(false);
    const withoutTerms = calculateBudget(
      budget({ awardCeiling: null, costSharingPercentage: null }),
    );
    expect(withoutTerms).toMatchObject({ valid: true, grantRequest: 1220, requiredMatch: 0 });
    expect(
      buildBudgetJustification(
        budget({ awardCeiling: null, costSharingPercentage: null }),
        withoutTerms,
      ),
    ).toContain("No cost-sharing percentage was entered");
  });

  it("requires descriptions for nonzero costs", () => {
    const result = calculateBudget(
      budget({
        equipment: [{ vendor: "", quantity: 1, unitCost: 1, freight: 0, tax: 0 }],
        institutional: [{ category: "", basis: "", amount: 1 }],
      }),
    );
    expect(result.valid).toBe(false);
    expect(result.errors).toContain("Equipment item 1: vendor is required for a nonzero cost.");
    expect(result.errors).toContain(
      "Institutional item 1: category is required for a nonzero cost.",
    );
    expect(result.errors).toContain("Institutional item 1: basis is required for a nonzero cost.");
    expect(result.errors).toContain(
      "Equipment item 1: project purpose is required for a nonzero cost.",
    );
    expect(result.errors).toContain(
      "Equipment item 1: project milestone is required for a nonzero cost.",
    );
    expect(result.errors).toContain(
      "Institutional item 1: project purpose is required for a nonzero cost.",
    );
    expect(result.errors).toContain(
      "Institutional item 1: project milestone is required for a nonzero cost.",
    );
  });

  it("includes applicant-entered purposes and milestones in the saved justification", () => {
    const input = budget();
    const result = calculateBudget(input);
    const justification = buildBudgetJustification(input, result);
    expect(justification).toContain("line total $220.00");
    expect(justification).toContain("Purpose: Purchase lab supplies for the pilot.");
    expect(justification).toContain("Milestone: Complete the first 20 pilot tests.");
    expect(justification).toContain("Purpose: Pay a project coordinator.");
    expect(justification).toContain("Milestone: Finish community enrollment by month 3.");
    expect(justification).not.toMatch(/\.\./u);
  });

  it("explains a deliberately lean request only when the founder keeps the wishlist", () => {
    const kept = budget({ awardCeiling: 1500, costSharingPercentage: 0, requestStrategy: "keep" });
    const keptCalc = calculateBudget(kept);
    expect(keptCalc.valid).toBe(true);
    expect(keptCalc.grantRequest).toBe(1220);
    expect(buildBudgetJustification(kept, keptCalc)).toContain(
      "The request is intentionally $280.00 below the ceiling to cover only the direct costs needed to start.",
    );

    const ordinary = budget({ awardCeiling: 1500, costSharingPercentage: 0 });
    expect(buildBudgetJustification(ordinary, calculateBudget(ordinary))).not.toContain(
      "intentionally",
    );

    const atCeiling = budget({
      awardCeiling: 1220,
      costSharingPercentage: 0,
      requestStrategy: "keep",
    });
    expect(buildBudgetJustification(atCeiling, calculateBudget(atCeiling))).not.toContain(
      "intentionally",
    );
  });

  it("blocks an unreplaced Maximize Grant planning line", () => {
    const input = budget({
      institutional: [
        {
          category: "Local launch marketing",
          basis: "Estimate: 30% share of the $1,000.00 remaining project cost.",
          amount: 1000,
          purpose: "Reach local customers.",
          milestone: "Month 2: first local outreach.",
          suggested: true,
          planningEstimate: true,
          estimateConfirmed: false,
        },
      ],
    });
    const result = calculateBudget(input);
    expect(result.valid).toBe(false);
    expect(result.errors.join(" ")).toContain(
      "planning estimate must be replaced with your own quote or documented basis and confirmed",
    );
  });

  it("accepts a planning line after the applicant replaces and confirms the basis", () => {
    const planning = budget({
      institutional: [
        {
          category: "Local launch marketing",
          basis: "Estimate: 30% share of the $1,000.00 remaining project cost.",
          amount: 1000,
          purpose: "Reach local customers.",
          milestone: "Month 2: first local outreach.",
          suggested: true,
          planningEstimate: true,
          estimateConfirmed: false,
        },
      ],
    });
    const replaced = {
      ...planning,
      institutional: planning.institutional.map((item) => ({
        ...item,
        basis: "Vendor quote M-2026, dated December 18, 2026.",
        planningEstimate: false,
        estimateConfirmed: true,
      })),
    };
    expect(calculateBudget(replaced).valid).toBe(true);
    expect(buildBudgetJustification(replaced, calculateBudget(replaced))).toContain(
      "Applicant-confirmed estimate.",
    );
  });

  it("rejects a confirmation that still carries the automatic split basis", () => {
    const input = budget({
      institutional: [
        {
          category: "Local launch marketing",
          basis: "Estimate: 30% share of the $1,000.00 remaining project cost.",
          amount: 1000,
          purpose: "Reach local customers.",
          milestone: "Month 2: first local outreach.",
          planningEstimate: false,
          estimateConfirmed: true,
        },
      ],
    });
    const result = calculateBudget(input);
    expect(result.valid).toBe(false);
    expect(result.errors.join(" ")).toContain(
      "replace the automatic planning basis with your own quote or documented estimate",
    );
  });

  it("requires a store basis or the applicant's own quote on an equipment line", () => {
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
    });
    const result = calculateBudget(input);
    expect(result.valid).toBe(false);
    expect(result.errors.join(" ")).toContain(
      "add a store basis or your own quote or documented basis",
    );
  });

  it("calculates federal category totals separately from small-business quote rows", () => {
    const federalCosts = Object.fromEntries(
      federalBudgetCategoryNames.map((category) => [category, 0]),
    ) as FederalBudgetCosts;
    federalCosts.Personnel = 1200;
    federalCosts.Equipment = 800;
    const input = budget({
      track: "federal",
      federalCosts,
      equipment: [{ vendor: "", quantity: Number.NaN, unitCost: 0, freight: 0, tax: 0 }],
      institutional: [{ category: "", basis: "", amount: Number.NaN }],
    });

    const result = calculateBudget(input);
    expect(result).toMatchObject({
      valid: true,
      equipmentTotal: 0,
      institutionalTotal: 2000,
      totalProjectCost: 2000,
    });
    expect(buildBudgetJustification(input, result)).toContain("Personnel $1,200.00");
    expect(buildBudgetJustification(input, result)).toContain("not the official SF-424A form");
  });
});
