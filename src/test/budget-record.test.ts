import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BudgetInput } from "@/lib/budget";

const { getUserMock, fromMock } = vi.hoisted(() => ({
  getUserMock: vi.fn(),
  fromMock: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: getUserMock },
    from: fromMock,
  },
}));

import {
  budgetFromPlan,
  loadBudgetRecord,
  mergeBudgetPlan,
  saveBudgetRecord,
} from "@/lib/budget-record";

const input: BudgetInput = {
  track: "small_business",
  equipment: [
    {
      vendor: "Salon Supply",
      quantity: 1,
      unitCost: 500,
      freight: 0,
      tax: 0,
      purpose: "Serve more clients",
      milestone: "Month 2",
      basis: "Vendor quote Q-104.",
    },
  ],
  institutional: [],
  awardCeiling: 3750,
  costSharingPercentage: null,
};

type QueryResult = { data: unknown; error: null };

function queryBuilder(result: QueryResult) {
  let updatePayload: unknown;
  const q: Record<string, unknown> = {};
  q["select"] = vi.fn(() => q);
  q["update"] = vi.fn((payload: unknown) => {
    updatePayload = payload;
    return q;
  });
  q["eq"] = vi.fn(() => q);
  q["order"] = vi.fn(() => q);
  q["limit"] = vi.fn(() => q);
  q["maybeSingle"] = vi.fn(async () => result);
  q["single"] = vi.fn(async () => result);
  q["then"] = (
    resolve: (value: QueryResult) => unknown,
    reject?: (reason: unknown) => unknown,
  ) => Promise.resolve(result).then(resolve, reject);
  return { q, payload: () => updatePayload };
}

describe("budget record helpers", () => {
  beforeEach(() => {
    getUserMock.mockReset();
    fromMock.mockReset();
  });

  it("reads the budget from an application plan and keeps the other plan fields", () => {
    const plan = {
      deadline: "2027-01-15",
      tasks: [{ id: "t1", label: "Submit", done: false }],
      budget: input,
    };
    expect(budgetFromPlan(plan)).toEqual(input);
    expect(budgetFromPlan({ tasks: [] })).toBeNull();
    expect(budgetFromPlan(null)).toBeNull();

    const merged = mergeBudgetPlan({ deadline: "2027-01-15", tasks: plan.tasks }, input);
    expect(merged["deadline"]).toBe("2027-01-15");
    expect(merged["tasks"]).toEqual(plan.tasks);
    expect(merged["budget"]).toEqual(input);

    const removed = mergeBudgetPlan(merged, null);
    expect(removed["budget"]).toBeUndefined();
    expect(removed["deadline"]).toBe("2027-01-15");
    expect(removed["tasks"]).toEqual(plan.tasks);
  });

  it("loads the saved budget for a grant for the signed-in account", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    const { q } = queryBuilder({
      data: { id: "app-1", plan: { deadline: "2027-01-15", tasks: [], budget: input } },
      error: null,
    });
    fromMock.mockReturnValue(q);

    const record = await loadBudgetRecord("grant-1");
    expect(record).toEqual({ applicationId: "app-1", input });
    expect(fromMock).toHaveBeenCalledWith("applications");
  });

  it("saves the budget into the existing plan JSON without losing deadline and tasks", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    const existingPlan = {
      deadline: "2027-01-15",
      tasks: [{ id: "t1", label: "Submit", done: false }],
    };
    const { q, payload } = queryBuilder({
      data: { id: "app-1", plan: existingPlan },
      error: null,
    });
    fromMock.mockReturnValue(q);

    const result = await saveBudgetRecord({
      grantId: "grant-1",
      input,
      applicationId: "app-1",
    });
    expect(result).toEqual({ applicationId: "app-1", saved: true });
    const update = payload() as { plan: Record<string, unknown> };
    expect(update.plan["deadline"]).toBe("2027-01-15");
    expect(update.plan["tasks"]).toEqual(existingPlan.tasks);
    expect(update.plan["budget"]).toEqual(input);
  });

  it("does nothing for a signed-out visitor", async () => {
    getUserMock.mockResolvedValue({ data: { user: null }, error: null });
    expect(await loadBudgetRecord("grant-1")).toBeNull();
    expect(await saveBudgetRecord({ grantId: "grant-1", input })).toEqual({
      applicationId: null,
      saved: false,
    });
    expect(fromMock).not.toHaveBeenCalled();
  });
});
