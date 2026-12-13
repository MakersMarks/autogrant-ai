import { describe, expect, it } from "vitest";

import type { AnalyticsEvent } from "@/lib/analytics/events";
import {
  applicationSummary,
  boardKpis,
  boardTakeaways,
  executiveBriefing,
  founderSummary,
  quizMicroFunnel,
  quizQuestionCounts,
  quizSetupMix,
  velocityFunnel,
  type ApplicationRow,
  type FounderRow,
} from "@/lib/analytics/board";
import { channelConversion, trafficReport } from "@/lib/analytics/events";

let seq = 0;
function event(
  sessionId: string,
  eventName: string,
  properties: Record<string, string> = {},
): AnalyticsEvent {
  seq += 1;
  return {
    id: `event-${seq}`,
    sessionId,
    eventType: "funnel_step",
    eventName,
    path: "/",
    createdAt: new Date().toISOString(),
    properties,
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
  ein: "12-3456789",
  uei: null,
  formationDate: "2024-05-01",
  businessAddress: "1 Main Street",
  naicsCode: "812112",
  ...over,
});

describe("quiz setup mix", () => {
  it("counts the first trade and state of each session once", () => {
    const events = [
      event("a", "quiz_setup_complete", { business_label: "Bakery or cafe", state: "IA" }),
      event("a", "quiz_setup_complete", { business_label: "Retail shop", state: "IA" }),
      event("b", "quiz_setup_complete", { business_label: "Bakery or cafe", state: "TX" }),
      event("c", "page_view"),
    ];

    const mix = quizSetupMix(events);

    expect(mix.sessions).toBe(2);
    expect(mix.businesses).toEqual([
      { key: "Bakery or cafe", count: 2 },
    ]);
    expect(mix.states).toEqual([
      { key: "IA", count: 1 },
      { key: "TX", count: 1 },
    ]);
  });

  it("returns no mix when no setup answer was stored", () => {
    expect(quizSetupMix([event("a", "page_view")])).toEqual({
      sessions: 0,
      businesses: [],
      states: [],
    });
  });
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
    expect(summary.readiness.withEin).toBe(3);
    expect(summary.readiness.withUei).toBe(0);
    expect(summary.readiness.withoutAnyOfEinFormationAddress).toBe(0);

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

describe("quiz drop-off", () => {
  it("counts quiz sessions per stage and the loss at each step", () => {
    const events = [
      event("a", "quiz_started"),
      event("b", "quiz_started"),
      event("c", "quiz_started"),
      event("a", "quiz_step_complete", { question: "starter-1" }),
      event("b", "quiz_step_complete", { question: "starter-1" }),
      event("a", "quiz_step_complete", { question: "starter-2" }),
      event("a", "quiz_step_complete", { question: "women_owned-followup-1" }),
      event("a", "quiz_finished"),
    ];
    const stages = quizMicroFunnel(events);

    expect(stages.map((stage) => stage.sessions)).toEqual([3, 2, 2, 1, 1]);
    expect(stages[1]?.dropped).toBe(1);
    expect(stages[1]?.keptFromPrevious).toBe(66.7);
    expect(stages[3]?.ofStartPct).toBe(33.3);
    expect(stages[4]?.dropped).toBe(0);
  });

  it("lists question counts in the order the quiz asks them", () => {
    const events = [
      event("a", "quiz_step_complete", { question: "starter-2" }),
      event("a", "quiz_step_complete", { question: "starter-1" }),
      event("b", "quiz_step_complete", { question: "starter-1" }),
      event("a", "quiz_step_complete", { question: "women_owned-followup-1" }),
    ];
    const rows = quizQuestionCounts(events);

    expect(rows.map((row) => row.label)).toEqual([
      "Question 1",
      "Question 2",
      "Extra question 1 · women owned",
    ]);
    expect(rows[1]?.sessions).toBe(1);
    expect(rows[1]?.lost).toBe(1);
    expect(rows[0]?.lost).toBeNull();
  });
});

describe("executive briefing", () => {
  it("names the quiz gate and the readiness gap from stored counts", () => {
    const lines = executiveBriefing({
      visits: 10,
      quiz: quizMicroFunnel([
        event("a", "quiz_started"),
        event("b", "quiz_started"),
        event("c", "quiz_started"),
        event("a", "quiz_step_complete", { question: "starter-1" }),
        event("b", "quiz_step_complete", { question: "starter-1" }),
        event("a", "quiz_finished"),
      ]),
      demand: [{ name: "Amber Grant", views: 4, saves: 1, drafts: 2 }],
      founders: founderSummary(
        [
          founder({ ein: null, formationDate: null, businessAddress: null }),
          founder({ ein: "12-3456789" }),
        ],
        "2026-01-01T00:00:00.000Z",
      ),
    });

    expect(lines[0]?.text).toContain("3 sessions opened the quiz");
    expect(lines[0]?.text).toContain("1 stopped at the setup step");
    expect(lines[1]?.text).toContain("Amber Grant");
    expect(lines[2]?.text).toContain("1 of 2 saved profiles have no");
  });
});

describe("channel conversion", () => {
  it("counts visits and quiz finishes per first-touch channel", () => {
    const events = [
      event("a", "page_view"),
      event("a", "quiz_finished"),
      event("b", "page_view"),
      event("c", "page_view"),
    ];
    const rows = channelConversion(events);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      channel: "Direct",
      visits: 3,
      quizFinishes: 1,
      finishRatePct: 33.3,
    });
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
