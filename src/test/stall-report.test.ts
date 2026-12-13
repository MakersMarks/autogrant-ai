import { describe, expect, it } from "vitest";

import type { AnalyticsEvent } from "@/lib/analytics/events";
import { stallHeadline, stallReport } from "@/lib/analytics/stall-report";

let next = 0;

function event(
  name: string,
  properties: Record<string, string | number>,
  sessionId = "sess-12345678",
): AnalyticsEvent {
  next += 1;
  return {
    id: `s-${next}`,
    sessionId,
    eventType: "funnel_step",
    eventName: name,
    path: "/",
    createdAt: "2026-12-13T10:00:00.000Z",
    properties,
  };
}

describe("why founders stop", () => {
  it("counts a draft block by its reason code and one session once", () => {
    const report = stallReport([
      event("draft_blocked", { reason_code: "needs_uei", reason: "The program needs a UEI." }),
      event("draft_blocked", { reason_code: "needs_uei" }),
      event("draft_blocked", { reason_code: "state_limit" }, "sess-87654321"),
    ]);
    expect(report.sessions).toBe(2);
    expect(report.blockedDraftStarts).toBe(2);
    expect(report.refusedExports).toBe(0);
    expect(report.reasons[0]).toMatchObject({ code: "needs_uei", sessions: 1 });
    expect(report.reasons[0]?.label).toContain("SAM.gov");
  });

  it("names a refused export and sorts the most common cause first", () => {
    const report = stallReport([
      event("package_export_refused", { reason: "nothing_to_export" }, "sess-11111111"),
      event("package_export_refused", { reason: "scaffold_text" }, "sess-22222222"),
      event("package_export_refused", { reason: "scaffold_text" }, "sess-33333333"),
    ]);
    expect(report.sessions).toBe(3);
    expect(report.refusedExports).toBe(3);
    expect(report.reasons[0]).toMatchObject({ step: "export", code: "scaffold_text", sessions: 2 });
    expect(report.reasons[0]?.label).toContain("template prompt");
    expect(stallHeadline(report)).toContain("3 sessions stopped");
    expect(stallHeadline(report)).toContain("template prompt");
  });

  it("calls an old event without a code what it is: cause not recorded", () => {
    const report = stallReport([event("draft_blocked", { reason: "A free-text reason" })]);
    expect(report.reasons[0]?.code).toBe("unrecorded");
    expect(report.reasons[0]?.label).toContain("cause not recorded");
    expect(report.reasons[0]?.label).not.toContain("another published rule");
  });

  it("keeps a code it does not know out of the named causes", () => {
    const report = stallReport([event("draft_blocked", { reason_code: "a_new_rule" })]);
    expect(report.reasons[0]?.code).toBe("a_new_rule");
    expect(report.reasons[0]?.label).toContain("another published rule");
  });

  it("reports nothing when no stop was recorded", () => {
    const report = stallReport([event("page_view", {})]);
    expect(report.reasons).toEqual([]);
    expect(report.sessions).toBe(0);
    expect(stallHeadline(report)).toBeNull();
  });
});
