import type { AnalyticsEvent } from "./events";

/**
 * Why founders stop, read from the reasons the app already stores.
 *
 * A funnel shows where a session ended. This report adds the recorded cause:
 * an eligibility rule that blocked a draft, or a standards check that stopped
 * an export. Every number is a count of stored events, and one session counts
 * once for each cause, so a founder who presses the button five times is not
 * five founders.
 *
 * No founder text is read. The events carry a short code, never a sentence
 * from the profile or the draft.
 */

export type StallStep = "draft_start" | "export";

export type StallReason = {
  step: StallStep;
  /** The stored code, or "unrecorded" when an older event carried no code. */
  code: string;
  /** The step and the cause in plain words. */
  label: string;
  /** Sessions that recorded this cause. One session counts once. */
  sessions: number;
};

export type StallReport = {
  /** Sessions with at least one recorded stop. */
  sessions: number;
  /** Sessions whose draft start was blocked. */
  blockedDraftStarts: number;
  /** Sessions whose package export was refused. */
  refusedExports: number;
  /** Every recorded cause, most common first. */
  reasons: StallReason[];
};

const DRAFT_LABELS: Record<string, string> = {
  different_trade: "Opening a draft: the program is for a different trade",
  not_for_profit: "Opening a draft: the program does not accept for-profit businesses",
  state_limit: "Opening a draft: the program is limited to another state",
  city_limit: "Opening a draft: the program is limited to another city",
  owner_set_aside: "Opening a draft: the owner does not match the set-aside",
  entity_type: "Opening a draft: the legal entity type does not match",
  too_old: "Opening a draft: the business is older than the program allows",
  too_new: "Opening a draft: the business is younger than the program allows",
  too_few_employees: "Opening a draft: the business has too few employees",
  too_many_employees: "Opening a draft: the business has too many employees",
  needs_uei: "Opening a draft: no active SAM.gov registration (UEI)",
  needs_ein: "Opening a draft: no EIN",
  profile_incomplete: "Opening a draft: the profile was not complete",
  studio_eligibility: "Writing a section: the program stopped passing the eligibility check",
};

const EXPORT_LABELS: Record<string, string> = {
  nothing_to_export: "Exporting: no document or budget yet",
  standards_blocked: "Exporting: the standards check still blocks the package",
  scaffold_text: "Exporting: the template prompt is still in a section",
  placeholders_left: "Exporting: a placeholder is still in the draft",
  build_failed: "Exporting: the package could not be built",
};

const OTHER_DRAFT = "Opening a draft: another published rule";
const OTHER_EXPORT = "Exporting: another reason";
/** Older rows were written before the app stored a cause code. */
const UNRECORDED = "Opening a draft: cause not recorded";

function codeOf(event: AnalyticsEvent, key: string): string | null {
  const value = event.properties?.[key];
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 60) : null;
}

export function stallReport(events: readonly AnalyticsEvent[]): StallReport {
  const stalled = new Set<string>();
  const blocked = new Set<string>();
  const refused = new Set<string>();
  const causes = new Map<
    string,
    { step: StallStep; code: string; label: string; who: Set<string> }
  >();

  const add = (step: StallStep, code: string, label: string, sessionId: string) => {
    const key = `${step}:${code}`;
    const row = causes.get(key) ?? { step, code, label, who: new Set<string>() };
    row.who.add(sessionId);
    causes.set(key, row);
  };

  for (const event of events) {
    if (event.eventName === "draft_blocked") {
      stalled.add(event.sessionId);
      blocked.add(event.sessionId);
      const code = codeOf(event, "reason_code");
      if (!code) {
        add("draft_start", "unrecorded", UNRECORDED, event.sessionId);
        continue;
      }
      add("draft_start", code, DRAFT_LABELS[code] ?? OTHER_DRAFT, event.sessionId);
      continue;
    }
    if (event.eventName === "package_export_refused") {
      stalled.add(event.sessionId);
      refused.add(event.sessionId);
      const code = codeOf(event, "reason");
      if (!code) {
        add("export", "unrecorded", "Exporting: cause not recorded", event.sessionId);
        continue;
      }
      add("export", code, EXPORT_LABELS[code] ?? OTHER_EXPORT, event.sessionId);
    }
  }

  const reasons = [...causes.values()]
    .map(({ step, code, label, who }) => ({ step, code, label, sessions: who.size }))
    .sort((left, right) => right.sessions - left.sessions || left.label.localeCompare(right.label))
    .slice(0, 8);

  return {
    sessions: stalled.size,
    blockedDraftStarts: blocked.size,
    refusedExports: refused.size,
    reasons,
  };
}

/** One sentence for the owner, or null when no stall was recorded. */
export function stallHeadline(report: StallReport): string | null {
  if (!report.reasons.length) return null;
  const top = report.reasons[0];
  if (!top) return null;
  const total = report.sessions;
  return `${total} ${total === 1 ? "session" : "sessions"} stopped. The most common cause: ${top.label.toLowerCase()} (${top.sessions}).`;
}
