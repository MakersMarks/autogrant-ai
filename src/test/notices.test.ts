import { describe, expect, it } from "vitest";

import type { ProposalDraft } from "@/lib/autopilot";
import type { DeadlineItem } from "@/lib/grants/deadlines";
import { needToKnow } from "@/lib/grants/notices";
import type { SavedGrant } from "@/lib/grants/watchlist";

const NOW = new Date(2026, 11, 14, 12, 0); // Dec 14, 2026, local time

function proposal(overrides: Partial<ProposalDraft> = {}): ProposalDraft {
  return {
    id: "app-1",
    grantId: "grant-1",
    grantTitle: "Main Street grant",
    generatedContent: "",
    status: "draft",
    createdAt: "2026-12-01T12:00:00.000Z",
    ...overrides,
  };
}

function closeItem(date: string, id = "application:app-1"): DeadlineItem {
  return { id, source: "application", title: "Main Street grant", date };
}

describe("needToKnow", () => {
  it("names an unfinished application with its real close date", () => {
    const notices = needToKnow({
      proposals: [proposal()],
      items: [closeItem("2026-12-20")],
      saved: [],
      now: NOW,
    });

    expect(notices).toHaveLength(1);
    expect(notices[0]!.kind).toBe("application");
    expect(notices[0]!.days).toBe(6);
    expect(notices[0]!.grantId).toBe("grant-1");
    expect(notices[0]!.detail).toContain("2026-12-20");
  });

  it("says an application has no close date instead of guessing one", () => {
    const notices = needToKnow({ proposals: [proposal()], items: [], saved: [], now: NOW });

    expect(notices[0]!.days).toBeNull();
    expect(notices[0]!.detail).toContain("No close date set");
  });

  it("leaves a submitted or awarded application out", () => {
    for (const status of ["submitted", "under_review", "awarded", "not_selected"] as const) {
      const notices = needToKnow({
        proposals: [proposal({ status })],
        items: [closeItem("2026-12-20")],
        saved: [],
        now: NOW,
      });
      expect(notices).toHaveLength(0);
    }
  });

  it("shows a saved grant only when it closes in the next two weeks", () => {
    const saved: SavedGrant[] = [
      {
        id: "saved-1",
        title: "Saved grant",
        funder: "Example Fund",
        savedAt: "2026-12-01T12:00:00.000Z",
        deadline: "2026-12-24",
      },
      {
        id: "saved-2",
        title: "Later grant",
        funder: "Example Fund",
        savedAt: "2026-12-01T12:00:00.000Z",
        deadline: "2027-03-01",
      },
      {
        id: "saved-3",
        title: "Rolling program",
        funder: "Example Fund",
        savedAt: "2026-12-01T12:00:00.000Z",
      },
    ];

    const notices = needToKnow({ proposals: [], items: [], saved, now: NOW });

    expect(notices.map((notice) => notice.id)).toEqual(["notice:saved:saved-1"]);
    expect(notices[0]!.grantId).toBe("saved-1");
  });

  it("names a checked programme that opens within 30 days and sorts by date", () => {
    const items: DeadlineItem[] = [
      {
        id: "opening:jan",
        source: "opportunity",
        kind: "opens",
        title: "January grant",
        date: "2027-01-04",
        detail: "Example Fund · up to $5,000",
      },
      {
        id: "opening:far",
        source: "opportunity",
        kind: "opens",
        title: "Far grant",
        date: "2027-02-20",
      },
    ];

    const notices = needToKnow({ proposals: [], items, saved: [], now: NOW });

    expect(notices).toHaveLength(1);
    expect(notices[0]!.kind).toBe("opening");
    expect(notices[0]!.detail).toContain("Opens · 2027-01-04");
    expect(notices[0]!.detail).toContain("Example Fund");
    expect(notices[0]!.grantId).toBe("jan");
  });

  it("puts the soonest date first", () => {
    const notices = needToKnow({
      proposals: [
        proposal(),
        proposal({ id: "app-2", grantTitle: "Later application" }),
      ],
      items: [closeItem("2027-01-10", "application:app-2"), closeItem("2026-12-15")],
      saved: [],
      now: NOW,
    });

    expect(notices.map((notice) => notice.days)).toEqual([1, 27]);
  });
});
