import { describe, expect, it } from "vitest";
import { draftQualityReport } from "@/lib/analytics/draft-quality";
import type { AnalyticsEvent } from "@/lib/analytics/events";

let next = 0;
function exported(properties: Record<string, number>): AnalyticsEvent {
  next += 1;
  return {
    id: `e-${next}`,
    sessionId: "sess-12345678",
    eventType: "draft_action",
    eventName: "application_package_exported",
    path: "/",
    createdAt: "2026-12-13T10:00:00.000Z",
    properties,
  };
}

describe("draft quality at export", () => {
  it("counts how many packages still needed work", () => {
    const report = draftQualityReport([
      exported({ audit_problems: 3, weak_criteria: 1 }),
      exported({ audit_problems: 0, weak_criteria: 0 }),
      exported({ audit_problems: 2, weak_criteria: 0 }),
    ]);
    expect(report.exports).toBe(3);
    expect(report.clean).toBe(1);
    expect(report.withAuditProblems).toBe(2);
    expect(report.withWeakCriteria).toBe(1);
    expect(report.averageAuditProblems).toBe(1.7);
  });

  it("leaves out a row that carries no count instead of calling it zero", () => {
    const report = draftQualityReport([exported({ audit_problems: 4 }), exported({})]);
    expect(report.exports).toBe(2);
    expect(report.averageAuditProblems).toBe(4);
    expect(report.withAuditProblems).toBe(1);
    expect(report.clean).toBe(0);
  });

  it("ignores every other event", () => {
    const report = draftQualityReport([
      { ...exported({}), eventName: "grant_view" },
      { ...exported({}), eventName: "page_view", eventType: "pageview" },
    ]);
    expect(report.exports).toBe(0);
    expect(report.averageAuditProblems).toBeNull();
  });
});
