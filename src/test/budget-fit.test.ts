import { describe, expect, it } from "vitest";
import {
  calculateBudget,
  federalBudgetCategoryNames,
  fitBudgetToCeiling,
  maximizeBudgetToCeiling,
  type BudgetInput,
  type EquipmentBudgetItem,
  type FederalBudgetCosts,
} from "@/lib/budget";

/** Every SF-424A category, because the type carries all of them. */
const federal = (amounts: Record<string, number>): FederalBudgetCosts =>
  Object.fromEntries(
    federalBudgetCategoryNames.map((name) => [name, amounts[name] ?? 0]),
  ) as FederalBudgetCosts;

const equipment = (over: Partial<EquipmentBudgetItem> = {}): EquipmentBudgetItem => ({
  vendor: "Salon Supply",
  quantity: 1,
  unitCost: 500,
  freight: 0,
  tax: 0,
  purpose: "Serve more clients",
  milestone: "Open the second chair",
  basis: "Vendor quote Q-104",
  ...over,
});

/** Replace every planning line with the applicant's own confirmed basis. */
const confirmPlanning = (input: BudgetInput): BudgetInput => ({
  ...input,
  institutional: input.institutional.map((item) =>
    item.planningEstimate
      ? {
          ...item,
          basis: `Vendor quote for ${item.category}`,
          planningEstimate: false,
          estimateConfirmed: true,
        }
      : item,
  ),
});

const budget = (over: Partial<BudgetInput> = {}): BudgetInput => ({
  track: "small_business",
  equipment: [],
  institutional: [],
  awardCeiling: null,
  costSharingPercentage: null,
  ...over,
});

describe("fitBudgetToCeiling", () => {
  it("keeps the real unit price and buys fewer units", () => {
    const input = budget({ equipment: [equipment({ quantity: 3, unitCost: 500 })] });
    const { fitted, changes } = fitBudgetToCeiling(input, 1200);

    expect(fitted.equipment[0]?.quantity).toBe(2);
    expect(fitted.equipment[0]?.unitCost).toBe(500);
    expect(changes).toHaveLength(1);

    const result = calculateBudget(fitted);
    expect(result.grantRequest).toBe(1000);
    expect(result.grantRequest).toBeLessThanOrEqual(1200);
    expect(result.valid).toBe(true);
  });

  it("leaves out a line it cannot split instead of inventing a price", () => {
    const input = budget({
      equipment: [equipment({ vendor: "Used Oven", quantity: 1, unitCost: 400 })],
    });
    const { fitted, changes } = fitBudgetToCeiling(input, 300);

    expect(fitted.equipment[0]?.quantity).toBe(0);
    expect(fitted.equipment[0]?.unitCost).toBe(0);
    expect(changes[0]).toMatch(/left out/u);
    expect(calculateBudget(fitted).grantRequest).toBe(0);
  });

  it("keeps the lines that fit and cuts the rest", () => {
    const input = budget({
      equipment: [
        equipment({ vendor: "Chair", quantity: 1, unitCost: 600 }),
        equipment({ vendor: "Dryer", quantity: 1, unitCost: 2000 }),
      ],
    });
    const { fitted } = fitBudgetToCeiling(input, 1000);

    expect(fitted.equipment[0]?.unitCost).toBe(600);
    expect(fitted.equipment[1]?.quantity).toBe(0);
    expect(calculateBudget(fitted).grantRequest).toBe(600);
  });

  it("counts the cost share so the request, not the project cost, meets the cap", () => {
    const input = budget({
      equipment: [equipment({ quantity: 3, unitCost: 1000 })],
      costSharingPercentage: 50,
    });
    const { fitted } = fitBudgetToCeiling(input, 1000);
    const result = calculateBudget(fitted);

    // A 50% match lets a $2,000 project ask for $1,000.
    expect(result.grantRequest).toBeLessThanOrEqual(1000);
    expect(result.totalProjectCost).toBe(2000);
    expect(fitted.equipment[0]?.unitCost).toBe(1000);
    expect(fitted.equipment[0]?.quantity).toBe(2);
  });

  it("scales the applicant's own federal categories to the cap", () => {
    const input = budget({
      track: "federal",
      federalCosts: federal({ Personnel: 6000, Equipment: 3000, Travel: 1000 }),
      institutional: [],
    });
    const { fitted } = fitBudgetToCeiling(input, 5000);
    const result = calculateBudget(fitted);

    expect(result.grantRequest).toBeLessThanOrEqual(5000);
    expect(result.totalProjectCost).toBeCloseTo(5000, 2);
  });

  it("never leaves a negative or over-cap budget", () => {
    const input = budget({
      equipment: [
        equipment({ unitCost: 99.99, quantity: 7, freight: 12.5, tax: 8.25 }),
        equipment({ unitCost: 1450, quantity: 2, freight: 40, tax: 96.4 }),
        equipment({ unitCost: 320, quantity: 1 }),
      ],
      institutional: [],
    });
    for (const cap of [50, 3750, 5000, 10_000]) {
      const result = calculateBudget(fitBudgetToCeiling(input, cap).fitted);
      expect(result.grantRequest).toBeLessThanOrEqual(cap + 0.001);
      expect(result.totalProjectCost).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("maximizeBudgetToCeiling", () => {
  it("adds itemized operating lines that raise a short wishlist to the ceiling", () => {
    const input = budget({ equipment: [equipment({ quantity: 1, unitCost: 10000 })] });
    const result = maximizeBudgetToCeiling(input, 15000);

    expect(result.added.map((line) => line.category)).toEqual([
      "Opening inventory and supplies",
      "Local launch marketing",
      "Licenses, permits, and insurance",
    ]);
    expect(result.added.map((line) => line.amount)).toEqual([2500, 1500, 1000]);
    expect(result.amountAdded).toBe(5000);
    expect(
      result.added.every(
        (line) => line.basis.trim() && line.purpose?.trim() && line.milestone?.trim(),
      ),
    ).toBe(true);
    expect(result.expanded.requestStrategy).toBe("maximize");
    expect(result.expanded.equipment[0]?.unitCost).toBe(10000);
    expect(
      result.expanded.institutional.every(
        (line) => line.planningEstimate && line.estimateConfirmed === false,
      ),
    ).toBe(true);

    const calc = calculateBudget(result.expanded);
    expect(calc.valid).toBe(false);
    expect(calc.errors.join(" ")).toContain("planning estimate must be replaced");
    expect(calc.totalProjectCost).toBe(15000);
    expect(calc.grantRequest).toBe(15000);

    const confirmed = calculateBudget(confirmPlanning(result.expanded));
    expect(confirmed.valid).toBe(true);
    expect(confirmed.grantRequest).toBe(15000);
  });

  it("includes the cost share in the fill so the grant request reaches the ceiling", () => {
    const input = budget({
      equipment: [equipment({ quantity: 1, unitCost: 12500 })],
      costSharingPercentage: 20,
    });
    const result = maximizeBudgetToCeiling(input, 15000);
    const calc = calculateBudget(result.expanded);

    // A 20% match needs $6,250 more project cost to raise the request by $5,000.
    expect(result.amountAdded).toBe(6250);
    expect(calc.valid).toBe(false);
    expect(calc.totalProjectCost).toBe(18750);
    expect(calc.requiredMatch).toBe(3750);
    expect(calc.grantRequest).toBe(15000);
    const confirmed = calculateBudget(confirmPlanning(result.expanded));
    expect(confirmed.valid).toBe(true);
    expect(confirmed.grantRequest).toBe(15000);
  });

  it("fills an exact-award shortfall to the cent", () => {
    const input = budget({ equipment: [equipment({ quantity: 1, unitCost: 10000 })] });
    const result = maximizeBudgetToCeiling(input, 12050);
    const calc = calculateBudget({ ...result.expanded, exactAward: 12050 });

    expect(result.amountAdded).toBe(2050);
    expect(calc.valid).toBe(false);
    expect(calc.grantRequest).toBe(12050);
    expect(calculateBudget({ ...confirmPlanning(result.expanded), exactAward: 12050 }).valid).toBe(
      true,
    );
  });

  it("does nothing when the request already reaches the ceiling", () => {
    const input = budget({ equipment: [equipment({ quantity: 1, unitCost: 15000 })] });
    const result = maximizeBudgetToCeiling(input, 15000);

    expect(result.added).toEqual([]);
    expect(result.amountAdded).toBe(0);
    expect(result.expanded).toBe(input);
  });

  it("does not fill when a 100% match leaves no grant request", () => {
    const input = budget({
      equipment: [equipment({ quantity: 1, unitCost: 10000 })],
      costSharingPercentage: 100,
    });
    const result = maximizeBudgetToCeiling(input, 15000);

    expect(result.added).toEqual([]);
    expect(result.amountAdded).toBe(0);
  });
});
