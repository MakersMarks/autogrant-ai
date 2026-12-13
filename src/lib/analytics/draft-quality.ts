import type { AnalyticsEvent } from "./events";

/**
 * How usable the drafts were when the founder took them away.
 *
 * Every number is read from an export event the app wrote. A row without a
 * count is unknown, so it is left out of the average and never called clean.
 */
export type DraftQualityReport = {
  /** Packages exported in this window. */
  exports: number;
  /** Exports whose deterministic audit found no problem. */
  clean: number;
  /** Exports whose deterministic audit found at least one problem. */
  withAuditProblems: number;
  /** Exports with a scored criterion under 60. */
  withWeakCriteria: number;
  /** Mean audit problems per export, or null when no row has a count. */
  averageAuditProblems: number | null;
};

export function draftQualityReport(events: readonly AnalyticsEvent[]): DraftQualityReport {
  const exports = events.filter((event) => event.eventName === "application_package_exported");
  const count = (event: AnalyticsEvent, key: string): number | null => {
    const value = event.properties?.[key];
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  };
  const problems = exports
    .map((event) => count(event, "audit_problems"))
    .filter((value): value is number => value !== null);
  return {
    exports: exports.length,
    // A row with no count is unknown, not clean.
    clean: exports.filter((event) => count(event, "audit_problems") === 0).length,
    withAuditProblems: exports.filter((event) => (count(event, "audit_problems") ?? 0) > 0).length,
    withWeakCriteria: exports.filter((event) => (count(event, "weak_criteria") ?? 0) > 0).length,
    averageAuditProblems: problems.length
      ? Math.round((problems.reduce((sum, value) => sum + value, 0) / problems.length) * 10) / 10
      : null,
  };
}
