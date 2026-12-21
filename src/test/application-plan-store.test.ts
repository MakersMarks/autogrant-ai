import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  plan: null as unknown,
  updatePayload: null as { plan?: unknown } | null,
  user: { id: "user-1" } as { id: string } | null,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: vi.fn(async () => ({ data: { user: db.user }, error: null })),
    },
    from: vi.fn(() => {
      const query: Record<string, unknown> = {};
      let mode: "select" | "update" = "select";
      let updatePayload: { plan?: unknown } | null = null;
      const self = () => query;
      query["select"] = self;
      query["eq"] = self;
      query["order"] = self;
      query["limit"] = self;
      query["update"] = (payload: { plan?: unknown }) => {
        mode = "update";
        updatePayload = payload;
        return query;
      };
      query["maybeSingle"] = async () => ({
        data:
          mode === "select"
            ? { id: "app-1", plan: db.plan, created_at: "2026-12-20T00:00:00Z" }
            : null,
        error: null,
      });
      query["then"] = (
        resolve: (value: { data: null; error: null }) => void,
        reject?: (reason: unknown) => void,
      ) => {
        if (mode === "update") {
          db.updatePayload = updatePayload;
          db.plan = updatePayload?.plan ?? db.plan;
        }
        resolve({ data: null, error: null });
        void reject;
      };
      return query;
    }),
  },
}));

import {
  loadApplicationFacts,
  persistApplicationPlan,
  saveApplicationFacts,
} from "@/lib/application-plan-store";

describe("application plan fact store", () => {
  beforeEach(() => {
    window.localStorage.clear();
    db.plan = {
      deadline: "2027-03-01",
      tasks: [{ id: "task-1", label: "Get lease", done: false }],
      budget: { track: "small_business", equipment: [], institutional: [] },
      facts: ["Local need evidence: 18% of children in Linn County live in poverty (ACS 2023)."],
    };
    db.updatePayload = null;
    db.user = { id: "user-1" };
  });

  it("loads saved facts for the newest tracker row", async () => {
    const loaded = await loadApplicationFacts("grant-1");
    expect(loaded).toEqual({
      applicationId: "app-1",
      facts: ["Local need evidence: 18% of children in Linn County live in poverty (ACS 2023)."],
    });
    db.user = null;
    expect(await loadApplicationFacts("grant-1")).toBeNull();
  });

  it("merges new facts into the saved plan without losing budget or deadline", async () => {
    const result = await saveApplicationFacts({
      grantId: "grant-1",
      applicationId: "app-1",
      facts: [
        "Local need evidence: 22% of children in Linn County live in poverty (ACS 2024).",
        "Criterion evidence — Innovation: Tested process with 12 customers in 2026.",
      ],
    });
    expect(result).toEqual({ applicationId: "app-1", saved: true });
    expect(db.plan).toMatchObject({
      deadline: "2027-03-01",
      tasks: [{ id: "task-1", label: "Get lease", done: false }],
      budget: { track: "small_business" },
      facts: [
        "Local need evidence: 22% of children in Linn County live in poverty (ACS 2024).",
        "Criterion evidence — Innovation: Tested process with 12 customers in 2026.",
      ],
    });
  });

  it("does not save empty or unlabelled facts", async () => {
    const result = await saveApplicationFacts({
      grantId: "grant-1",
      facts: ["not a fact line", "Good"],
    });
    expect(result).toEqual({ applicationId: null, saved: false });
    expect(db.updatePayload).toBeNull();
  });

  it("keeps stored facts and budget when a local tracker cache is older", async () => {
    const storedBudget = {
      track: "small_business" as const,
      equipment: [],
      institutional: [],
      awardCeiling: 50000,
      costSharingPercentage: 0,
      exactAward: 25000,
    };
    db.plan = {
      deadline: "2027-03-01",
      tasks: [],
      budget: storedBudget,
      facts: ["Local need evidence: 22% of children in Linn County live in poverty (ACS 2024)."],
    };
    await persistApplicationPlan("app-1", {
      deadline: "2027-04-01",
      tasks: [{ id: "task-2", label: "Send budget", done: false }],
      budget: { ...storedBudget, awardCeiling: 40000, exactAward: 15000 },
      facts: ["Local need evidence: 18% of children in Linn County live in poverty (ACS 2023)."],
    });
    expect(db.plan).toMatchObject({
      deadline: "2027-04-01",
      tasks: [{ id: "task-2", label: "Send budget", done: false }],
      budget: storedBudget,
      facts: ["Local need evidence: 22% of children in Linn County live in poverty (ACS 2024)."],
    });
  });
});
