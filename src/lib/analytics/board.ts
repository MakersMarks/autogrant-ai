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
  /** Saved profile fields, not verified documents. */
  ein: string | null;
  uei: string | null;
  formationDate: string | null;
  businessAddress: string | null;
  naicsCode: string | null;
};

/** Counts of the profile fields a funder usually asks for. Saved, not verified. */
export type FounderReadiness = {
  withEin: number;
  withUei: number;
  withFormationDate: number;
  withAddress: number;
  withNaics: number;
  /** Profiles that save none of an EIN, a formation date or an address. */
  withoutAnyOfEinFormationAddress: number;
};

/** One account that signed up, as the auth record holds it. */
export type SignupUser = {
  id: string;
  email: string;
  /** The name the account gave at signup, or an empty string. */
  name: string;
  createdAt: string | null;
};

/** The profile fields that say what the business does. */
export type SignupProfile = {
  id: string;
  industry: string | null;
  sectorCode: string | null;
  projectName: string | null;
  onboarded: boolean;
};

export type SignupRow = {
  id: string;
  email: string;
  name: string;
  industry: string | null;
  sectorCode: string | null;
  projectName: string | null;
  onboarded: boolean;
  createdAt: string | null;
};

/**
 * One row per account that signed up, newest first. The email and the name come
 * from the account itself; the business type comes from its saved profile and
 * stays empty when the founder has not saved one.
 */
export function signupRows(
  users: readonly SignupUser[],
  profiles: readonly SignupProfile[],
): SignupRow[] {
  const byId = new Map(profiles.map((profile) => [profile.id, profile]));
  return users
    .filter((user) => Boolean(user.id))
    .map((user) => {
      const profile = byId.get(user.id);
      return {
        id: user.id,
        email: user.email.trim().toLowerCase(),
        name: user.name.trim(),
        industry: profile?.industry?.trim() || null,
        sectorCode: profile?.sectorCode?.trim() || null,
        projectName: profile?.projectName?.trim() || null,
        onboarded: profile?.onboarded === true,
        createdAt: user.createdAt,
      };
    })
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}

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
  readiness: FounderReadiness;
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
export function founderSummary(rows: readonly FounderRow[], since: string): FounderSummary {
  const active = rows.filter((row) => row.id);
  const saved = (value: string | null) => Boolean((value ?? "").trim());
  return {
    total: active.length,
    newInWindow: active.filter((row) => (row.createdAt ?? "") >= since).length,
    onboarded: active.filter((row) => row.onboarded).length,
    withDemographics: active.filter((row) => row.demographics.length > 0).length,
    entityTypes: counted(active.map((row) => row.entityType ?? "Not stated")),
    sectors: counted(active.map((row) => row.sectorCode ?? "Not stated")),
    goals: counted(active.map((row) => row.goal ?? "Not stated")),
    readiness: {
      withEin: active.filter((row) => saved(row.ein)).length,
      withUei: active.filter((row) => saved(row.uei)).length,
      withFormationDate: active.filter((row) => saved(row.formationDate)).length,
      withAddress: active.filter((row) => saved(row.businessAddress)).length,
      withNaics: active.filter((row) => saved(row.naicsCode)).length,
      withoutAnyOfEinFormationAddress: active.filter(
        (row) => !saved(row.ein) && !saved(row.formationDate) && !saved(row.businessAddress),
      ).length,
    },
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

export type QuizStageKey = "opened" | "answered_first" | "core" | "extra" | "finished";

export type QuizStage = {
  key: QuizStageKey;
  label: string;
  sessions: number;
  /** Share of the first stage that reached this one. */
  ofStartPct: number;
  /** Share of the stage before that reached this one; null on the first. */
  keptFromPrevious: number | null;
  /** Sessions lost between the stage before and this one. */
  dropped: number | null;
};

const quizQuestionId = (event: AnalyticsEvent): string =>
  String(event.properties?.["question"] ?? "").trim();

const isFinishEvent = (event: AnalyticsEvent): boolean =>
  event.eventName === "quiz_finished" || event.eventName === "smart_match_quiz_completed";

/**
 * The quiz drop-off, stage by stage, from stored events. A stage counts the
 * sessions that fired at least one event in it. The first question counts as
 * answered only when a quiz_step_complete event exists, so the setup gate
 * stays visible instead of being hidden in a page view.
 */
export function quizMicroFunnel(events: readonly AnalyticsEvent[]): QuizStage[] {
  const sessionsWith = (reached: (event: AnalyticsEvent) => boolean) => {
    const sessions = new Set<string>();
    for (const event of events) if (reached(event)) sessions.add(event.sessionId);
    return sessions.size;
  };
  const isCoreQuestion = (event: AnalyticsEvent) =>
    event.eventName === "quiz_step_complete" && quizQuestionId(event).startsWith("starter-");
  const isExtraQuestion = (event: AnalyticsEvent) =>
    event.eventName === "quiz_step_complete" && quizQuestionId(event).includes("-followup-");
  const counts = [
    sessionsWith((event) => event.eventName === "quiz_started"),
    sessionsWith((event) => event.eventName === "quiz_step_complete"),
    sessionsWith(isCoreQuestion),
    sessionsWith(isExtraQuestion),
    sessionsWith(isFinishEvent),
  ];
  const labels: Array<{ key: QuizStageKey; label: string }> = [
    { key: "opened", label: "Opened the quiz" },
    { key: "answered_first", label: "Answered question 1" },
    { key: "core", label: "Answered a main question" },
    { key: "extra", label: "Reached an extra question" },
    { key: "finished", label: "Finished the quiz" },
  ];
  return labels.map((stage, index) => {
    const sessions = counts[index] ?? 0;
    const previous = index === 0 ? null : (counts[index - 1] ?? 0);
    return {
      ...stage,
      sessions,
      ofStartPct: pct(sessions, counts[0] ?? 0) ?? 0,
      keptFromPrevious: index === 0 || previous === null ? null : pct(sessions, previous),
      dropped: index === 0 || previous === null ? null : Math.max(0, previous - sessions),
    };
  });
}

export type QuizSetupMix = {
  /** Sessions that finished the two setup steps. */
  sessions: number;
  businesses: Array<{ key: string; count: number }>;
  states: Array<{ key: string; count: number }>;
};

/**
 * The trade and the state a visitor picked to start the quiz, counted once per
 * session. The event is written on the last setup Continue, so this counts the
 * people who reached the questions, not a guess about the ones who did not.
 */
export function quizSetupMix(events: readonly AnalyticsEvent[]): QuizSetupMix {
  const first = new Map<string, AnalyticsEvent>();
  for (const event of events) {
    if (event.eventName !== "quiz_setup_complete") continue;
    if (!first.has(event.sessionId)) first.set(event.sessionId, event);
  }
  const rows = [...first.values()];
  return {
    sessions: rows.length,
    businesses: counted(rows.map((event) => String(event.properties?.["business_label"] ?? ""))),
    states: counted(rows.map((event) => String(event.properties?.["state"] ?? ""))),
  };
}

/** Sessions that finished the quiz, and their share of visits. */
export function quizCompletion(
  events: readonly AnalyticsEvent[],
  visits: number,
): { sessions: number; pct: number | null } {
  const sessions = new Set<string>();
  for (const event of events) if (isFinishEvent(event)) sessions.add(event.sessionId);
  return { sessions: sessions.size, pct: pct(sessions.size, visits) };
}

export type QuizQuestionCount = {
  id: string;
  label: string;
  sessions: number;
  /** Sessions lost against the question before it; null on the first. */
  lost: number | null;
};

function quizQuestionOrder(id: string): [number, number, number] {
  const starter = /^starter-(\d+)$/u.exec(id);
  if (starter) return [0, Number(starter[1]), 0];
  const followUp = /^(.+)-followup-(\d+)$/u.exec(id);
  if (followUp) return [1, Number(followUp[2]), 0];
  return [2, 0, 0];
}

function quizQuestionLabel(id: string): string {
  const starter = /^starter-(\d+)$/u.exec(id);
  if (starter) return `Question ${starter[1]}`;
  const followUp = /^(.+)-followup-(\d+)$/u.exec(id);
  if (followUp) {
    return `Extra question ${followUp[2]} · ${(followUp[1] ?? "").replaceAll("_", " ")}`;
  }
  return id;
}

/** Sessions per stored quiz question, in the order the quiz asks them. */
export function quizQuestionCounts(events: readonly AnalyticsEvent[]): QuizQuestionCount[] {
  const byQuestion = new Map<string, Set<string>>();
  for (const event of events) {
    if (event.eventName !== "quiz_step_complete") continue;
    const id = quizQuestionId(event);
    if (!id) continue;
    const sessions = byQuestion.get(id) ?? new Set<string>();
    sessions.add(event.sessionId);
    byQuestion.set(id, sessions);
  }
  const rows = [...byQuestion.entries()].map(([id, sessions]) => ({ id, sessions: sessions.size }));
  rows.sort((a, b) => {
    const left = quizQuestionOrder(a.id);
    const right = quizQuestionOrder(b.id);
    return left[0] - right[0] || left[1] - right[1] || a.id.localeCompare(b.id);
  });
  return rows.map((row, index) => ({
    id: row.id,
    label: quizQuestionLabel(row.id),
    sessions: row.sessions,
    lost: index === 0 ? null : Math.max(0, (rows[index - 1]?.sessions ?? 0) - row.sessions),
  }));
}

/**
 * Three sentences for the owner, each tied to a counted fact. Nothing is
 * modelled: a line that the stored records cannot support says so.
 */
export function executiveBriefing(input: {
  visits: number;
  quiz: readonly QuizStage[];
  demand: readonly GrantDemand[];
  founders: FounderSummary | null;
}): Takeaway[] {
  if (input.visits < 5) {
    return [
      {
        tone: "action",
        text: `Only ${input.visits} visit${input.visits === 1 ? "" : "s"} in this window. The briefing needs at least 5 before it can name a pattern.`,
      },
    ];
  }
  const out: Takeaway[] = [];
  const opened = input.quiz[0];
  const first = input.quiz[1];
  if (opened && opened.sessions > 0 && first) {
    const lost = opened.sessions - first.sessions;
    out.push({
      tone: lost > 0 ? "bottleneck" : "strength",
      text:
        lost > 0
          ? `${opened.sessions} sessions opened the quiz, and ${first.sessions} answered question 1. ${lost} stopped at the setup step.`
          : `${opened.sessions} sessions opened the quiz, and every one answered question 1.`,
    });
  } else {
    out.push({ tone: "action", text: "No quiz sessions in this window." });
  }
  const top = input.demand[0];
  out.push(
    top
      ? {
          tone: "action",
          text: `The most watched program is ${top.name}, with ${top.views} view${top.views === 1 ? "" : "s"}, ${top.saves} save${top.saves === 1 ? "" : "s"} and ${top.drafts} draft${top.drafts === 1 ? "" : "s"}.`,
        }
      : { tone: "action", text: "No named grant events in this window." },
  );
  const founders = input.founders;
  if (founders && founders.total > 0) {
    const gaps = [
      { key: "EIN", count: founders.total - founders.readiness.withEin },
      { key: "formation date", count: founders.total - founders.readiness.withFormationDate },
      { key: "business address", count: founders.total - founders.readiness.withAddress },
    ].sort((a, b) => b.count - a.count);
    const gap = gaps[0];
    out.push(
      gap && gap.count > 0
        ? {
            tone: "bottleneck",
            text: `${gap.count} of ${founders.total} saved profiles have no ${gap.key}. A funder usually asks for it.`,
          }
        : {
            tone: "strength",
            text: `All ${founders.total} saved profiles hold an EIN, a formation date and an address.`,
          },
    );
  } else {
    out.push({ tone: "action", text: "No saved profiles yet, so readiness cannot be named." });
  }
  return out;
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
