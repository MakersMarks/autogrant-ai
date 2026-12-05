import { describe, expect, it } from "vitest";
import {
  PAGE_SIZE,
  buildSiteGrantPlan,
  fetchSiteGrantRows,
  openNowOrFilter,
  stateOrFilter,
  type SiteGrantQueryPlan,
} from "@/lib/grants/site-grants-query";

function rangeStart(plan: SiteGrantQueryPlan): number {
  const range = plan.predicates.find(
    (item): item is { op: "range"; from: number; to: number } => item.op === "range",
  );
  return range?.from ?? 0;
}

describe("site_grants SQL prefilter", () => {
  it("keeps national programs by matching a state or an empty state list", () => {
    expect(stateOrFilter("ia")).toBe("eligible_states.cs.{IA},eligible_states.eq.{}");
    expect(stateOrFilter("")).toBeNull();
    expect(stateOrFilter("Iowa")).toBeNull();
  });

  it("keeps rolling and undated programs but drops ones already closed", () => {
    expect(openNowOrFilter("2026-12-05")).toBe(
      "is_rolling.eq.true,close_date.gte.2026-12-05,close_date.is.null",
    );
    expect(openNowOrFilter("not-a-date")).toBeNull();
  });

  it("orders by close date and pages with an inclusive range", () => {
    const plan = buildSiteGrantPlan({ state: "IA", today: "2026-12-05", limit: 50, offset: 100 });
    expect(plan.predicates).toContainEqual({ op: "order", column: "close_date", ascending: true });
    expect(plan.predicates).toContainEqual({ op: "range", from: 100, to: 149 });
    expect(plan.limit).toBe(50);
  });

  it("clamps the page size and never asks for a negative offset", () => {
    expect(buildSiteGrantPlan({ limit: 10_000 }).limit).toBe(1000);
    expect(buildSiteGrantPlan({ limit: 0 }).limit).toBe(1);
    expect(buildSiteGrantPlan({ offset: -20 }).offset).toBe(0);
    expect(buildSiteGrantPlan().limit).toBe(PAGE_SIZE);
  });

  it("names only columns every sync writes", () => {
    const plan = buildSiteGrantPlan();
    expect(plan.columns).toContain("eligible_states");
    // Optional columns are not guaranteed on older tables; naming one fails the query.
    expect(plan.columns).not.toContain("requires_repayment");
    expect(plan.columns).not.toContain("is_dilutive");
  });

  it("stops paging at a short page and reports when the budget was hit", async () => {
    const pages = new Map<number, number>();
    let calls = 0;
    const result = await fetchSiteGrantRows<{ id: number }>(
      async (plan: SiteGrantQueryPlan) => {
        calls += 1;
        const start = rangeStart(plan);
        const size = pages.get(start) ?? 0;
        return {
          data: Array.from({ length: size }, (_, index) => ({ id: start + index })),
          error: null,
        };
      },
      { state: "IA", today: "2026-12-05" },
      500,
    );
    expect(result.rows).toHaveLength(0);
    expect(result.truncated).toBe(false);
    expect(calls).toBe(1);

    pages.set(0, PAGE_SIZE);
    pages.set(PAGE_SIZE, 7);
    const paged = await fetchSiteGrantRows<{ id: number }>(
      async (plan) => {
        const start = rangeStart(plan);
        const size = pages.get(start) ?? 0;
        return {
          data: Array.from({ length: size }, (_, index) => ({ id: start + index })),
          error: null,
        };
      },
      {},
      500,
    );
    expect(paged.rows).toHaveLength(PAGE_SIZE + 7);
    expect(paged.truncated).toBe(false);
  });
});
