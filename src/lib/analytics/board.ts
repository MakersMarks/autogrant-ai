/**
 * Board-level reports. Every number is a count of stored rows (analytics
 * events, founder profiles, applications) or a fact from the checked directory
 * file. Nothing is modelled, estimated or filled from a sample. A measure the
 * product does not record is reported as "not tracked", never as a zero.
 */

import type { AnalyticsEvent, GrantDemand, TrafficReport } from "./events";

export type FounderRow = {
  id: string;
  entityType: string | null;
  sectorCode: string | null;
  goal: string | null;
  demographics: string[];
  onboarded: boolean;
  createdAt: string | null;
};

export type ApplicationRow = {
  userId: string | null;
  status: string | null;
  narrativeLength: number;
  createdAt: string | null;
};

export type FounderSummary = {
  total: number;
  newInWindow: number;
  onboarded: number;
  withDemographics: number;
  entityTypes: Array<{ key: string; count: number }>;
  sectors: Array<{ key: string; count: number }>;
  goals: Array<{ key: string; count: number }>;
};

export type ApplicationSummary = {
  started: number;
  withNarrative: number;
  foundersWithApplication: number;
  foundersWithNarrative: number;
  byStatus: Array<{ key: string; count: number }>;
};

export type DirectoryFacts = {
  programs: number;
  largestAward: number | null;
  programsWithAward: number;
};

export type BoardKpis = {
  visits: number;
  founders: number;
  newFounders: number;
  /** Founders who saved at least one application draft, over all founders. */
  readinessPct: number | null;
  readinessCount: number;
  /** Founders whose profile names an owner demographic, over all founders. */
  equityPct: number | null;
  equityCount: number;
};

export type VelocityStage = {
  key: "visited" | "quiz" | "studio" | "ready";
  label: string;
  sessions: number;
  /** Share of the first stage that reached this one. */
  ofVisitorsPct: number;
  /** Share of the stage before that reached this one; null on the first. */
  keptFromPrevious: number | null;
  /** Sessions lost between the stage before and this one. */
  dropped: number | null;
};

export type Takeaway = {
  tone: "strength" | "bottleneck" | "action";
  text: string;
};

function counted(values: Iterable<string>): Array<{ key: string; count: number }> {
  const map = new Map<string, number>();
  for (const value of values) {
    const key = value.trim();
    if (key) map.set(key, (map.get(key) ?? 0) + 1);
  }
  return [...map.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

const pct = (part: number, whole: number): number | null =>
  whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;

/** Founder archetypes from the profile rows the owner may read on the server. */
export function founderSummary(
  rows: readonly FounderRow[],
  since: string,
): FounderSummary {
  const active = rows.filter((row) => row.id);
  return {
    total: active.length,
    newInWindow: active.filter((row) => (row.createdAt ?? "") >= since).length,
    onboarded: active.filter((row) => row.onboarded).length,
    withDemographics: active.filter((row) => row.demographics.length > 0).length,
    entityTypes: counted(active.map((row) => row.entityType ?? "Not stated")),
    sectors: counted(active.map((row) => row.sectorCode ?? "Not stated")),
    goals: counted(active.map((row) => row.goal ?? "Not stated")),
  };
}

export function applicationSummary(rows: readonly ApplicationRow[]): ApplicationSummary {
  const withNarrative = rows.filter((row) => row.narrativeLength > 0);
  return {
    started: rows.length,
    withNarrative: withNarrative.length,
    foundersWithApplication: new Set(rows.map((row) => row.userId).filter(Boolean)).size,
    foundersWithNarrative: new Set(withNarrative.map((row) => row.userId).filter(Boolean)).size,
    byStatus: counted(rows.map((row) => row.status ?? "Not stated")),
  };
}

/**
 * The four stages a board asks about. A stage counts sessions that reached that
 * event at least once, so one person refreshing does not inflate it.
 */
export function velocityFunnel(events: readonly AnalyticsEvent[]): VelocityStage[] {
  const sessionsWith = (reached: (event: AnalyticsEvent) => boolean) => {
    const sessions = new Set<string>();
    for (const event of events) if (reached(event)) sessions.add(event.sessionId);
    return sessions.size;
  };
  const counts = [
    sessionsWith(() => true),
    sessionsWith((event) => event.eventName === "smart_match_quiz_completed"),
    sessionsWith((event) => event.eventName === "grant_proposal_started"),
    sessionsWith((event) => event.eventName === "application_package_exported"),
  ];
  const labels: Array<{ key: VelocityStage["key"]; label: string }> = [
    { key: "visited", label: "Discovery · reached the site" },
    { key: "quiz", label: "Qualification · finished the match quiz" },
    { key: "studio", label: "Workbench · started a proposal" },
    { key: "ready", label: "Submission ready · exported a package" },
  ];
  return labels.map((stage, index) => {
    const sessions = counts[index] ?? 0;
    const previous = index === 0 ? null : (counts[index - 1] ?? 0);
    return {
      ...stage,
      sessions,
      ofVisitorsPct: pct(sessions, counts[0] ?? 0) ?? 0,
      keptFromPrevious: index === 0 || previous === null ? null : pct(sessions, previous),
      dropped: index === 0 || previous === null ? null : Math.max(0, previous - sessions),
    };
  });
}

export function boardKpis(
  traffic: TrafficReport,
  founders: FounderSummary,
  applications: ApplicationSummary,
): BoardKpis {
  return {
    visits: traffic.visits,
    founders: founders.total,
    newFounders: founders.newInWindow,
    readinessPct: pct(applications.foundersWithNarrative, founders.total),
    readinessCount: applications.foundersWithNarrative,
    equityPct: pct(founders.withDemographics, founders.total),
    equityCount: founders.withDemographics,
  };
}

/**
 * Three sentences the owner can read out loud. Each one is tied to a counted
 * fact, and an empty window says so instead of inventing a trend.
 */
export function boardTakeaways(
  traffic: TrafficReport,
  velocity: readonly VelocityStage[],
  demand: readonly GrantDemand[],
): Takeaway[] {
  if (traffic.visits < 5) {
    return [
      {
        tone: "action",
        text: `Only ${traffic.visits} visit${traffic.visits === 1 ? "" : "s"} in this window. The board summary needs at least 5 before it can name a pattern.`,
      },
    ];
  }
  const out: Takeaway[] = [];
  const topChannel = traffic.channels[0];
  if (topChannel) {
    out.push({
      tone: "strength",
      text: `Most traffic comes from ${topChannel.key} (${topChannel.count} of ${traffic.visits} visits).`,
    });
  }
  const drop = velocity
    .map((stage, index) => ({ stage, previous: velocity[index - 1] }))
    .filter((entry) => entry.previous && entry.previous.sessions >= 5)
    .sort((a, b) => (a.stage.keptFromPrevious ?? 100) - (b.stage.keptFromPrevious ?? 100))[0];
  if (drop && drop.stage.keptFromPrevious !== null) {
    out.push({
      tone: "bottleneck",
      text: `The largest loss is before "${drop.stage.label}": ${drop.stage.keptFromPrevious}% continue and ${drop.stage.dropped ?? 0} session${drop.stage.dropped === 1 ? "" : "s"} stop there.`,
    });
  }
  const top = demand[0];
  if (top) {
    out.push({
      tone: "action",
      text: `Give ${top.name} the most attention: ${top.views} view${top.views === 1 ? "" : "s"} and ${top.drafts} proposal${top.drafts === 1 ? "" : "s"} started.`,
    });
  }
  return out;
}
