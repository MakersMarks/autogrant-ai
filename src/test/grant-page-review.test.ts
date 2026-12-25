import { describe, expect, it } from "vitest";

import {
  blockedGrantPages,
  grantResearchItems,
  visibleBlockedQueue,
  yearsBefore,
  type GrantLifecycleStatusFile,
  type GrantPageDirectoryRow,
} from "@/lib/grants/grant-page-review";

const rows: GrantPageDirectoryRow[] = [
  {
    id: "open-blocked",
    title: "Open Blocked Grant",
    funderName: "Open Funder",
    sourceUrl: "https://open.example/grants",
    status: "open",
  },
  {
    id: "closed-blocked",
    title: "Closed Blocked Grant",
    funderName: "Closed Funder",
    sourceUrl: "https://closed.example/grants",
    status: "closed",
  },
  {
    id: "ok-grant",
    title: "OK Grant",
    funderName: "OK Funder",
    sourceUrl: "https://ok.example/grants",
    status: "open",
  },
];

const status: GrantLifecycleStatusFile = {
  pages: {
    "open-blocked": { verdict: "blocked", httpStatus: 403, checkedAt: "2026-12-24" },
    "closed-blocked": { verdict: "blocked", httpStatus: 403, checkedAt: "2026-12-24" },
    "ok-grant": { verdict: "ok", httpStatus: 200, checkedAt: "2026-12-24" },
  },
  reviewItems: [
    {
      id: "open-blocked",
      reason: "funder page blocked the automated read (HTTP 403); confirm in a browser",
    },
  ],
};

describe("owner grant page review", () => {
  it("lists blocked pages with open grants first and shows three at a time", () => {
    const blocked = blockedGrantPages(status, rows);
    expect(blocked.map((row) => row.id)).toEqual(["open-blocked", "closed-blocked"]);
    expect(blocked[0]?.reason).toMatch(/HTTP 403/u);
    expect(blocked[1]?.reason).toMatch(/HTTP 403/u);
    expect(blocked[1]?.status).toBe("closed");

    const many = Array.from({ length: 5 }, (_, index) => ({
      ...blocked[0]!,
      id: `blocked-${index}`,
      title: `Blocked ${index}`,
    }));
    expect(visibleBlockedQueue(many, []).map((row) => row.id)).toEqual([
      "blocked-0",
      "blocked-1",
      "blocked-2",
    ]);
    expect(visibleBlockedQueue(many, ["blocked-0", "blocked-1"]).map((row) => row.id)).toEqual([
      "blocked-2",
      "blocked-3",
      "blocked-4",
    ]);
  });

  it("sorts closed rows into research after a year or when closed for good", () => {
    const research = grantResearchItems(
      [
        {
          id: "fresh",
          title: "Fresh",
          sourceUrl: "https://fresh.example",
          status: "closed",
          closedOn: "2026-11-01",
          closedReason: "funder page says applications are closed",
        },
        {
          id: "old",
          title: "Old",
          sourceUrl: "https://old.example",
          status: "closed",
          closedOn: "2024-06-01",
          closedReason: "close date passed",
        },
        {
          id: "gone",
          title: "Gone",
          sourceUrl: "https://gone.example",
          status: "closed",
          closedOn: "2026-12-01",
          closedReason: "funder page says the program is closed for good (discontinued)",
          closureType: "permanent",
        },
        {
          id: "open",
          title: "Open",
          sourceUrl: "https://open.example",
          status: "open",
        },
      ],
      "2026-12-24",
    );
    expect(research.map((item) => [item.id, item.kind])).toEqual([
      ["old", "closed-over-a-year"],
      ["gone", "closed-for-good"],
    ]);
    expect(yearsBefore("2026-12-24", 3)).toBe("2023-12-24");
  });
});
