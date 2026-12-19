import { describe, expect, it } from "vitest";

import type { AnalyticsEvent } from "@/lib/analytics/events";
import {
  FIT_FEEDBACK_MIN_ALL_PEOPLE,
  fitFeedbackLabel,
  fitFeedbackReport,
  grantFitSignals,
  isGrantDemotedByFeedback,
} from "@/lib/grants/fit-feedback";

let nextId = 1;

function event(overrides: Partial<AnalyticsEvent> = {}): AnalyticsEvent {
  const id = overrides.id ?? `event-${nextId++}`;
  return {
    id,
    sessionId: `session-${id}`,
    eventType: "grant_interaction",
    eventName: "grant_not_a_fit",
    path: "/",
    properties: {},
    createdAt: "2026-12-19T12:00:00.000Z",
    ...overrides,
  };
}

function feedback(
  props: {
    grantId?: string;
    grantName?: string;
    reason?: string;
    sector?: string;
    visitorId?: string;
    userId?: string;
    sessionId?: string;
  } = {},
): AnalyticsEvent {
  return event({
    ...(props.userId ? { userId: props.userId } : {}),
    ...(props.visitorId ? { visitorId: props.visitorId } : {}),
    ...(props.sessionId ? { sessionId: props.sessionId } : {}),
    properties: {
      grantId: props.grantId ?? "grant-a",
      grantName: props.grantName ?? "Grant A",
      reason: props.reason ?? "trade",
      sector: props.sector ?? "BC",
    },
  });
}

describe("fit feedback reasons", () => {
  it("gives plain labels for every stored code", () => {
    expect(fitFeedbackLabel("location")).toBe("Wrong place or area");
    expect(fitFeedbackLabel("trade")).toBe("Not my type of work");
    expect(fitFeedbackLabel("not_interested")).toBe("I just do not like it");
    expect(fitFeedbackLabel("unknown")).toBe("Not a fit");
  });

  it("ignores events with no grant id or an unknown reason", () => {
    const report = fitFeedbackReport([
      feedback(),
      event({ properties: { grantId: "grant-a", reason: "made_up" } }),
      event({ eventName: "grant_match_hidden", properties: { reason: "not_a_fit" } }),
    ]);
    expect(report.responses).toBe(1);
    expect(report.people).toBe(1);
  });

  it("counts one person once per grant and reason", () => {
    const report = fitFeedbackReport([
      feedback({ userId: "user-1", sessionId: "session-1", reason: "trade" }),
      feedback({ userId: "user-1", sessionId: "session-2", reason: "trade" }),
      feedback({ visitorId: "visitor-2", sector: "BC", reason: "location" }),
      feedback({ visitorId: "visitor-3", sector: "HL", reason: "trade" }),
    ]);
    expect(report.responses).toBe(4);
    expect(report.people).toBe(3);
    expect(report.reasons.find((item) => item.code === "trade")?.people).toBe(2);
    expect(report.reasons.find((item) => item.code === "location")?.people).toBe(1);
    expect(report.grants[0]?.grantName).toBe("Grant A");
    expect(report.headline).toContain("Most common: not my type of work (2)");
  });

  it("groups signals by sector and keeps location out of demotion", () => {
    const events = [
      feedback({ visitorId: "v1", sector: "BC", reason: "trade" }),
      feedback({ visitorId: "v2", sector: "BC", reason: "trade" }),
      feedback({ visitorId: "v3", sector: "BC", reason: "trade" }),
      feedback({ visitorId: "v4", sector: "HL", reason: "location" }),
      feedback({ visitorId: "v5", sector: "HL", reason: "location" }),
      feedback({ visitorId: "v6", sector: "HL", reason: "location" }),
    ];
    const [signal] = grantFitSignals(events);
    expect(signal?.totalPeople).toBe(6);
    expect(signal?.nonLocationPeople).toBe(3);
    expect(signal?.reasons.find((item) => item.code === "trade")?.bySector).toEqual({ BC: 3 });
    expect(isGrantDemotedByFeedback(signal!, "BC")).toBe(true);
    expect(isGrantDemotedByFeedback(signal!, "HL")).toBe(false);
    expect(isGrantDemotedByFeedback(signal!, "BC|ST")).toBe(false);
  });

  it("needs three people in a sector or five overall before lowering rank", () => {
    const two = grantFitSignals([
      feedback({ visitorId: "v1", sector: "BC", reason: "trade" }),
      feedback({ visitorId: "v2", sector: "BC", reason: "trade" }),
    ])[0]!;
    expect(isGrantDemotedByFeedback(two, "BC")).toBe(false);

    const spreadEvents = ["HL", "AG", "CD", "ST"].map((sector, index) =>
      feedback({ visitorId: `v${index + 10}`, sector, reason: "amount" }),
    );
    const spread = grantFitSignals(spreadEvents)[0]!;
    expect(isGrantDemotedByFeedback(spread, "HL")).toBe(false);
    expect(spread.reasons[0]!.people).toBeLessThan(FIT_FEEDBACK_MIN_ALL_PEOPLE);
  });

  it("demotes a grant from five people across sectors but never from location alone", () => {
    const across = grantFitSignals(
      ["HL", "AG", "CD", "ST", "BC"].map((sector, index) =>
        feedback({ visitorId: `across-${index}`, sector, reason: "not_interested" }),
      ),
    )[0]!;
    expect(isGrantDemotedByFeedback(across, "BC")).toBe(true);

    const locationOnly = grantFitSignals(
      Array.from({ length: 10 }, (_, index) =>
        feedback({ visitorId: `loc-${index}`, sector: "BC", reason: "location" }),
      ),
    )[0]!;
    expect(isGrantDemotedByFeedback(locationOnly, "BC")).toBe(false);
  });
});
