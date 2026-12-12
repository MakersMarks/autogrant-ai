import { beforeEach, describe, expect, it } from "vitest";
import { clearBudgets, loadBudget, loadRecentBudget, saveBudget } from "@/lib/budget-store";
import type { BudgetInput } from "@/lib/budget";

const budget = (unitCost: number): BudgetInput => ({
  track: "small_business",
  equipment: [
    {
      vendor: "Salon Supply",
      quantity: 1,
      unitCost,
      freight: 0,
      tax: 0,
      purpose: "Serve more clients",
      milestone: "Month 2",
    },
  ],
  institutional: [],
  awardCeiling: 3750,
  costSharingPercentage: null,
});

describe("budget store", () => {
  beforeEach(() => {
    clearBudgets("user-1");
    clearBudgets("user-2");
  });

  it("keeps a separate budget for each grant", () => {
    saveBudget("user-1", "grant-a", budget(500));
    saveBudget("user-1", "grant-b", budget(700));

    expect(loadBudget("user-1", "grant-a")?.equipment[0]?.unitCost).toBe(500);
    expect(loadBudget("user-1", "grant-b")?.equipment[0]?.unitCost).toBe(700);
  });

  it("keeps one owner's budget away from another", () => {
    saveBudget("user-1", "grant-a", budget(500));
    expect(loadBudget("user-2", "grant-a")).toBeNull();
  });

  it("returns the most recent budget for a new grant", () => {
    saveBudget("user-1", "grant-a", budget(500));
    saveBudget("user-1", "grant-b", budget(700));

    const recent = loadRecentBudget("user-1", "grant-c");
    expect(recent?.grantId).toBe("grant-b");
    expect(recent?.input.equipment[0]?.unitCost).toBe(700);
    expect(loadRecentBudget("user-1", "grant-b")?.grantId).toBe("grant-a");
  });

  it("has nothing to reuse when the founder has built no budget", () => {
    expect(loadBudget("user-1", "grant-a")).toBeNull();
    expect(loadRecentBudget("user-1")).toBeNull();
    expect(loadBudget(undefined, "grant-a")).toBeNull();
  });

  it("clears a budget without touching the others", () => {
    saveBudget("user-1", "grant-a", budget(500));
    saveBudget("user-1", "grant-b", budget(700));
    saveBudget("user-1", "grant-b", null);

    expect(loadBudget("user-1", "grant-b")).toBeNull();
    expect(loadBudget("user-1", "grant-a")?.equipment[0]?.unitCost).toBe(500);
  });

  it("ignores a stored value that is not a budget", () => {
    window.localStorage.setItem("autogrant:budgets:user-1", "not json");
    expect(loadBudget("user-1", "grant-a")).toBeNull();
    expect(loadRecentBudget("user-1")).toBeNull();
  });
});
