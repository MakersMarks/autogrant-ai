import { describe, expect, it } from "vitest";
import { recentlyAppliedGrants, RECENT_APPLICATION_MONTHS } from "./applied";

const now = new Date("2026-11-30T12:00:00.000Z");

const proposal = (
  overrides: Partial<{
    grantId: string;
    grantTitle: string;
    status:
      "draft" | "submission_ready" | "submitted" | "under_review" | "awarded" | "not_selected";
    createdAt: string;
  }> = {},
) => ({
  grantId: "grant-1",
  grantTitle: "Grant One",
  status: "submitted" as const,
  createdAt: "2026-11-01T12:00:00.000Z",
  ...overrides,
});

describe("recentlyAppliedGrants", () => {
  it("includes submitted, under-review and awarded applications", () => {
    const applied = recentlyAppliedGrants(
      [
        proposal({ grantId: "a", status: "submitted" }),
        proposal({ grantId: "b", status: "under_review" }),
        proposal({ grantId: "c", status: "awarded" }),
      ],
      now,
    );
    expect(applied.map((grant) => grant.id)).toEqual(["a", "b", "c"]);
  });

  it("excludes drafts, submission-ready proposals, and rejected applications", () => {
    const applied = recentlyAppliedGrants(
      [
        proposal({ grantId: "draft", status: "draft" }),
        proposal({ grantId: "ready", status: "submission_ready" }),
        proposal({ grantId: "rejected", status: "not_selected" }),
      ],
      now,
    );
    expect(applied).toEqual([]);
  });

  it("excludes applications older than the recency window", () => {
    const tooOld = new Date(now);
    tooOld.setMonth(tooOld.getMonth() - RECENT_APPLICATION_MONTHS);
    tooOld.setDate(tooOld.getDate() - 1);

    const applied = recentlyAppliedGrants(
      [proposal({ grantId: "old", createdAt: tooOld.toISOString() })],
      now,
    );
    expect(applied).toEqual([]);
  });

  it("keeps one entry per grant and skips unusable rows", () => {
    const applied = recentlyAppliedGrants(
      [
        proposal({ grantId: "same" }),
        proposal({ grantId: "same", status: "under_review" }),
        proposal({ grantId: "   " }),
        proposal({ grantId: "bad-date", createdAt: "not a date" }),
      ],
      now,
    );
    expect(applied.map((grant) => grant.id)).toEqual(["same"]);
  });

  it("falls back to a neutral title and normalizes the timestamp", () => {
    const applied = recentlyAppliedGrants([proposal({ grantTitle: "  " })], now);
    expect(applied[0]?.title).toBe("Tracked application");
    expect(applied[0]?.at).toBe("2026-11-01T12:00:00.000Z");
  });
});
