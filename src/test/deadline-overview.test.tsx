import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { useDeadlineOverview } from "@/hooks/useDeadlineOverview";
import { useSavedGrants } from "@/hooks/useSavedGrants";
import { saveApplicationPlan } from "@/lib/application-plan";
import type { ProposalDraft } from "@/lib/autopilot";
import { saveSavedGrants } from "@/lib/grants/watchlist";

const proposal: ProposalDraft = {
  id: "app-1",
  grantId: "grant-1",
  grantTitle: "Critical minerals study",
  funder: "Example Fund",
  amount: "$25,000",
  generatedContent: "",
  status: "draft",
  createdAt: "2026-11-01T12:00:00.000Z",
};

beforeEach(() => {
  window.localStorage.clear();
});

describe("useDeadlineOverview", () => {
  it("turns a seeded application deadline into a calendar item", async () => {
    const { result } = renderHook(() => useDeadlineOverview([proposal], "user-1"));
    expect(result.current.items).toHaveLength(0);

    act(() => {
      saveApplicationPlan("app-1", { deadline: "2030-01-15", tasks: [] });
    });

    await waitFor(() => expect(result.current.items).toHaveLength(1));
    expect(result.current.items[0]?.date).toBe("2030-01-15");
    expect(result.current.items[0]?.source).toBe("application");
    expect(result.current.outlook.total).toBe(1);
  });

  it("never resurfaces a loan saved before the filter was tightened", () => {
    saveSavedGrants(
      [
        {
          id: "legacy-summary-loan",
          title: "Heartland Growth Program",
          funder: "Example Lender",
          summaryText: "Primarily as loans or royalty arrangements.",
          savedAt: new Date().toISOString(),
        },
        {
          id: "legacy-flag-loan",
          title: "North Star Program",
          funder: "Example Lender",
          requiresRepayment: true,
          savedAt: new Date().toISOString(),
        },
      ],
      { scope: "user-1" },
    );

    const { result } = renderHook(() => useSavedGrants("user-1"));

    expect(result.current.saved).toHaveLength(0);
  });

  it("lets the founder remove an opening from the calendar and add it back", async () => {
    const openings = [
      {
        id: "opening:future-grant",
        source: "opportunity" as const,
        kind: "opens" as const,
        title: "Future grant",
        date: "2030-01-15",
      },
    ];
    const { result } = renderHook(() => useDeadlineOverview([], "user-1", openings));
    expect(result.current.items).toHaveLength(1);

    act(() => {
      result.current.removeOpening("opening:future-grant");
    });
    await waitFor(() => expect(result.current.items).toHaveLength(0));
    expect(result.current.hiddenOpenings).toEqual(["opening:future-grant"]);

    act(() => {
      result.current.restoreHiddenOpenings();
    });
    await waitFor(() => expect(result.current.items).toHaveLength(1));
  });

  it("does not show another account's saved opportunities", () => {
    saveSavedGrants(
      [
        {
          id: "saved-1",
          title: "Other account's grant",
          funder: "Example",
          savedAt: new Date().toISOString(),
          deadline: "2030-02-01",
        },
      ],
      { scope: "user-1" },
    );

    const { result } = renderHook(() => useDeadlineOverview([], "user-2"));

    expect(result.current.saved).toHaveLength(0);
    expect(result.current.items).toHaveLength(0);
  });
});
