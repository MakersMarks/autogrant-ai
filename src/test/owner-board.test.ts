import { describe, expect, it } from "vitest";

import type { AnalyticsEvent } from "@/lib/analytics/events";
import {
  applicationSummary,
  boardKpis,
  boardTakeaways,
  founderSummary,
  velocityFunnel,
  type ApplicationRow,
  type FounderRow,
} from "@/lib/analytics/board";
import { trafficReport } from "@/lib/analytics/events";

let seq = 0;
function event(sessionId: string, eventName: string): AnalyticsEvent {
  seq += 1;
  return {
    id: `event-${seq}`,
    sessionId,
    eventType: "funnel_step",
    eventName,
    path: "/",
    createdAt: new Date().toISOString(),
    properties: {},
  };
}

const founder = (over: Partial<FounderRow> = {}): FounderRow => ({
  id: `founder-${Math.random().toString(16).slice(2)}`,
  entityType: "LLC / Corporation",
  sectorCode: "BC",
  goal: "Equipment & Buildout",
  demographics: [],
  onboarded: true,
  createdAt: "2026-12-01T00:00:00.000Z",
  ...over,
});

describe("velocity funnel", () => {
  it("counts sessions once per stage and shows the loss at each step", () => {
    const events = [
      event("a", "page_view"),
      event("a", "smart_match_quiz_completed"),
      event("a", "grant_proposal_started"),
      event("b", "page_view"),
      event("b", "smart_match_quiz_completed"),
      event("c", "page_view"),
    ];
    const stages = velocityFunnel(events);

    expect(stages.map((stage) => stage.sessions)).toEqual([3, 2, 1, 0]);
    expect(stages[1]?.keptFromPrevious).toBe(66.7);
    expect(stages[1]?.dropped).toBe(1);
    expect(stages[2]?.ofVisitorsPct).toBe(33.3);
    expect(stages[3]?.dropped).toBe(1);
  });
});

describe("founder and application summaries", () => {
  it("counts real profiles and never divides by zero", () => {
    const summary = founderSummary(
      [
        founder({ demographics: ["women_owned"] }),
        founder({ entityType: "Sole Proprietorship" }),
        founder({ createdAt: "2026-11-01T00:00:00.000Z" }),
      ],
      "2026-11-15T00:00:00.000Z",
    );
    expect(summary.total).toBe(3);
    expect(summary.newInWindow).toBe(2);
    expect(summary.withDemographics).toBe(1);
    expect(summary.entityTypes[0]).toEqual({ key: "LLC / Corporation", count: 2 });

    const apps: ApplicationRow[] = [
      { userId: "u1", status: "Drafting", narrativeLength: 120, createdAt: null },
      { userId: "u1", status: "Drafting", narrativeLength: 0, createdAt: null },
      { userId: "u2", status: "Submitted & Queued", narrativeLength: 40, createdAt: null },
    ];
    const applications = applicationSummary(apps);
    expect(applications.started).toBe(3);
    expect(applications.foundersWithNarrative).toBe(2);

    const kpis = boardKpis(
      { ...trafficReport([event("a", "page_view")]), visits: 4 },
      summary,
      applications,
    );
    expect(kpis.readinessPct).toBe(66.7);
    expect(kpis.equityPct).toBe(33.3);

    const empty = boardKpis(
      { ...trafficReport([]), visits: 0 },
      { ...summary, total: 0 },
      applicationSummary([]),
    );
    expect(empty.readinessPct).toBeNull();
    expect(empty.equityPct).toBeNull();
  });
});

describe("board takeaways", () => {
  it("refuses to name a pattern under five visits", () => {
    const traffic = {
      ...trafficReport([event("a", "page_view")]),
      visits: 2,
      channels: [{ key: "Direct", count: 2 }],
    };
    const lines = boardTakeaways(traffic, velocityFunnel([]), []);
    expect(lines).toHaveLength(1);
    expect(lines[0]?.tone).toBe("action");
    expect(lines[0]?.text).toContain("Only 2 visits");
  });

  it("ties each line to a counted fact once there is enough traffic", () => {
    const events = [
      event("a", "page_view"),
      event("a", "smart_match_quiz_completed"),
      event("b", "page_view"),
      event("c", "page_view"),
      event("d", "page_view"),
      event("e", "page_view"),
    ];
    const traffic = {
      ...trafficReport(events),
      visits: 5,
      channels: [{ key: "Organic search", count: 5 }],
    };
    const lines = boardTakeaways(traffic, velocityFunnel(events), [
      { name: "Amber Grant", views: 4, saves: 1, drafts: 2 },
    ]);
    expect(lines.map((line) => line.tone)).toEqual(["strength", "bottleneck", "action"]);
    expect(lines[0]?.text).toContain("Organic search");
    expect(lines[1]?.text).toContain("20%");
    expect(lines[2]?.text).toContain("Amber Grant");
  });
});
