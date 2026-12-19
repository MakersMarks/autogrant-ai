import type { AnalyticsEvent } from "@/lib/analytics/events";

/**
 * Structured reasons a founder can pick after pressing "Not a fit".
 *
 * One click stores a short code, never founder text. The code feeds the owner
 * report and a gentle ranking signal for the same sector. Location feedback is
 * personal only: a grant that is wrong for one state is not wrong for everyone.
 */
export const FIT_FEEDBACK_CHOICES = [
  { code: "location", label: "Wrong place or area" },
  { code: "trade", label: "Not my type of work" },
  { code: "amount", label: "Award is too small" },
  { code: "deadline", label: "Deadline is too soon" },
  { code: "requirements", label: "Requirements do not work for me" },
  { code: "not_interested", label: "I just do not like it" },
] as const;

export type FitFeedbackReason = (typeof FIT_FEEDBACK_CHOICES)[number]["code"];

export function isFitFeedbackReason(value: unknown): value is FitFeedbackReason {
  return typeof value === "string" && FIT_FEEDBACK_CHOICES.some((choice) => choice.code === value);
}

export function fitFeedbackLabel(value: string | null | undefined): string {
  return FIT_FEEDBACK_CHOICES.find((choice) => choice.code === value)?.label ?? "Not a fit";
}

/** Three people in one sector is the smallest useful pattern. */
export const FIT_FEEDBACK_MIN_PEOPLE = 3;
/** Five people across all sectors can lower rank for every sector. */
export const FIT_FEEDBACK_MIN_ALL_PEOPLE = 5;

type ParsedFeedback = {
  grantId: string;
  grantName: string;
  reason: FitFeedbackReason;
  sector: string;
};

function parsedFeedback(event: AnalyticsEvent): ParsedFeedback | null {
  if (event.eventName !== "grant_not_a_fit") return null;
  const props = event.properties ?? {};
  const grantId = typeof props["grantId"] === "string" ? props["grantId"].trim() : "";
  const reason = props["reason"];
  if (!grantId || !isFitFeedbackReason(reason)) return null;
  const rawName = props["grantName"];
  const grantName = typeof rawName === "string" && rawName.trim() ? rawName.trim() : grantId;
  const rawSector = props["sector"];
  const sector = typeof rawSector === "string" ? rawSector.trim().toUpperCase() : "";
  return { grantId, grantName, reason, sector };
}

function personKey(event: AnalyticsEvent): string {
  if (event.userId) return `u:${event.userId}`;
  if (event.visitorId) return `v:${event.visitorId}`;
  return `s:${event.sessionId}`;
}

export type FitFeedbackReasonCount = {
  code: FitFeedbackReason;
  label: string;
  people: number;
};

export type FitFeedbackGrantRow = {
  grantId: string;
  grantName: string;
  people: number;
  reasons: FitFeedbackReasonCount[];
};

export type FitFeedbackReport = {
  responses: number;
  people: number;
  reasons: FitFeedbackReasonCount[];
  grants: FitFeedbackGrantRow[];
  headline: string | null;
};

/** Owner report: why people say a grant is not a fit, counted by people. */
export function fitFeedbackReport(events: readonly AnalyticsEvent[]): FitFeedbackReport {
  let responses = 0;
  const allPeople = new Set<string>();
  const reasonPeople = new Map<FitFeedbackReason, Set<string>>();
  const grants = new Map<
    string,
    {
      grantName: string;
      people: Set<string>;
      reasons: Map<FitFeedbackReason, Set<string>>;
    }
  >();

  for (const event of events) {
    const item = parsedFeedback(event);
    if (!item) continue;
    responses += 1;
    const who = personKey(event);
    allPeople.add(who);
    const reasonSet = reasonPeople.get(item.reason) ?? new Set<string>();
    reasonSet.add(who);
    reasonPeople.set(item.reason, reasonSet);
    const grant = grants.get(item.grantId) ?? {
      grantName: item.grantName,
      people: new Set<string>(),
      reasons: new Map(),
    };
    grant.grantName = item.grantName;
    grant.people.add(who);
    const grantReasons = grant.reasons.get(item.reason) ?? new Set<string>();
    grantReasons.add(who);
    grant.reasons.set(item.reason, grantReasons);
    grants.set(item.grantId, grant);
  }

  const reasons = FIT_FEEDBACK_CHOICES.map((choice) => ({
    code: choice.code,
    label: choice.label,
    people: reasonPeople.get(choice.code)?.size ?? 0,
  }))
    .filter((item) => item.people > 0)
    .sort((a, b) => b.people - a.people);

  const topGrants = [...grants.entries()]
    .map(([grantId, row]) => ({
      grantId,
      grantName: row.grantName,
      people: row.people.size,
      reasons: FIT_FEEDBACK_CHOICES.map((choice) => ({
        code: choice.code,
        label: choice.label,
        people: row.reasons.get(choice.code)?.size ?? 0,
      }))
        .filter((item) => item.people > 0)
        .sort((a, b) => b.people - a.people),
    }))
    .sort((a, b) => b.people - a.people || a.grantName.localeCompare(b.grantName))
    .slice(0, 8);

  const headline =
    responses === 0 || !reasons[0]
      ? null
      : `${allPeople.size} ${allPeople.size === 1 ? "person" : "people"} gave a reason for ${responses} “Not a fit” ${responses === 1 ? "click" : "clicks"}. Most common: ${reasons[0].label.toLowerCase()} (${reasons[0].people}).`;

  return {
    responses,
    people: allPeople.size,
    reasons,
    grants: topGrants,
    headline,
  };
}

export type FitFeedbackSignalReason = FitFeedbackReasonCount & {
  bySector: Record<string, number>;
};

export type FitFeedbackSignal = {
  grantId: string;
  grantName: string;
  totalPeople: number;
  nonLocationPeople: number;
  reasons: FitFeedbackSignalReason[];
};

/** Aggregated per-grant signals for the feed. No personal data leaves this step. */
export function grantFitSignals(events: readonly AnalyticsEvent[]): FitFeedbackSignal[] {
  const grants = new Map<
    string,
    {
      grantName: string;
      people: Set<string>;
      nonLocation: Set<string>;
      reasons: Map<FitFeedbackReason, { people: Set<string>; sectors: Map<string, Set<string>> }>;
    }
  >();

  for (const event of events) {
    const item = parsedFeedback(event);
    if (!item) continue;
    const who = personKey(event);
    const grant = grants.get(item.grantId) ?? {
      grantName: item.grantName,
      people: new Set<string>(),
      nonLocation: new Set<string>(),
      reasons: new Map(),
    };
    grant.grantName = item.grantName;
    grant.people.add(who);
    if (item.reason !== "location") grant.nonLocation.add(who);
    const reason = grant.reasons.get(item.reason) ?? {
      people: new Set<string>(),
      sectors: new Map(),
    };
    reason.people.add(who);
    if (item.sector) {
      const sectorPeople = reason.sectors.get(item.sector) ?? new Set<string>();
      sectorPeople.add(who);
      reason.sectors.set(item.sector, sectorPeople);
    }
    grant.reasons.set(item.reason, reason);
    grants.set(item.grantId, grant);
  }

  return [...grants.entries()]
    .map(([grantId, row]) => ({
      grantId,
      grantName: row.grantName,
      totalPeople: row.people.size,
      nonLocationPeople: row.nonLocation.size,
      reasons: FIT_FEEDBACK_CHOICES.map((choice) => {
        const reason = row.reasons.get(choice.code);
        const bySector: Record<string, number> = {};
        if (reason) {
          for (const [sector, people] of reason.sectors) bySector[sector] = people.size;
        }
        return {
          code: choice.code,
          label: choice.label,
          people: reason?.people.size ?? 0,
          bySector,
        };
      })
        .filter((item) => item.people > 0)
        .sort((a, b) => b.people - a.people),
    }))
    .sort((a, b) => b.totalPeople - a.totalPeople || a.grantName.localeCompare(b.grantName))
    .slice(0, 200);
}

/**
 * True when people with the same sector, or a larger group overall, marked a
 * grant as a poor fit for a reason other than location. This only lowers rank;
 * it never hides a grant.
 */
export function isGrantDemotedByFeedback(
  signal: Pick<FitFeedbackSignal, "reasons">,
  profileSector: string | null | undefined,
): boolean {
  const sector = String(profileSector ?? "")
    .trim()
    .toUpperCase();
  for (const reason of signal.reasons) {
    if (reason.code === "location") continue;
    if (sector && (reason.bySector[sector] ?? 0) >= FIT_FEEDBACK_MIN_PEOPLE) return true;
    if (reason.people >= FIT_FEEDBACK_MIN_ALL_PEOPLE) return true;
  }
  return false;
}
