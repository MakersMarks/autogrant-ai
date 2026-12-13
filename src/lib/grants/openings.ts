/**
 * Days when a checked programme starts taking applications.
 *
 * A founder needs the opening day as much as the closing day: it is the day to
 * have the documents ready. Only a real date from the checked directory is
 * used, never a wording such as "opens in January". A programme is shown only
 * when a for-profit may apply, and when its geography fits the founder's state.
 *
 * Some funders open on the same day every year and say so on their page. For
 * those rows the next year's day is shown as an expected opening, labelled as
 * expected, because the funder has not stated that day yet.
 */

import { daysUntil, isIsoDate, type DeadlineItem } from "./deadlines";
import type { DirectoryProgram } from "./directory";

export type OpeningOptions = {
  now?: Date;
  /** How far ahead to look. The next 31 days covers a whole month. */
  days?: number;
  /** The founder's two-letter state. */
  state?: string | null | undefined;
  /** Set false to show only opening days the funder has stated. */
  includeExpected?: boolean;
};

function money(value: number | undefined): string {
  if (!value || value <= 0) return "";
  return `up to $${value.toLocaleString("en-US")}`;
}

/**
 * The next time a yearly programme opens on the day it opened last year.
 * Null when the date is not a real day, or when it is not in the past.
 */
export function nextAnnualOpen(openDate: string, now: Date = new Date()): string | null {
  if (!isIsoDate(openDate)) return null;
  const until = daysUntil(openDate, now);
  if (until === null || until >= 0) return null;
  const [, month, day] = openDate.split("-");
  const startYear = now.getFullYear();
  for (let year = startYear; year <= startYear + 2; year += 1) {
    const candidate = `${year}-${month}-${day}`;
    if (!isIsoDate(candidate)) continue;
    const ahead = daysUntil(candidate, now);
    if (ahead !== null && ahead >= 0) return candidate;
  }
  return null;
}

/**
 * Opening days inside the window, newest last. A programme whose status is
 * closed is never shown, and a state-specific programme is shown only to a
 * founder in one of its states. An expected day is a repeat of the same day
 * the funder used last year, and is marked so.
 */
export function programOpenings(
  programs: readonly DirectoryProgram[],
  options: OpeningOptions = {},
): DeadlineItem[] {
  const now = options.now ?? new Date();
  const days = options.days ?? 31;
  const includeExpected = options.includeExpected !== false;
  const state = String(options.state ?? "")
    .trim()
    .toUpperCase();
  const items: DeadlineItem[] = [];
  for (const program of programs) {
    if (!program.openDate || !isIsoDate(program.openDate)) continue;
    if (program.status === "closed") continue;
    const stated = daysUntil(program.openDate, now);
    let date = program.openDate;
    let expected = false;
    if (stated === null) continue;
    if (stated < 0) {
      if (!includeExpected || program.openRecursAnnually !== true) continue;
      const next = nextAnnualOpen(program.openDate, now);
      if (!next) continue;
      date = next;
      expected = true;
    }
    const until = daysUntil(date, now);
    if (until === null || until < 0 || until > days) continue;
    if (!(program.eligibleEntityTypes ?? []).includes("for_profit")) continue;
    const scope = program.geographicScope;
    if (scope?.level === "international") continue;
    if (scope?.level === "state_specific") {
      const allowed = (scope.allowedStates ?? []).map((code) => code.toUpperCase());
      if (!state || !allowed.includes(state)) continue;
    }
    const detail = [
      program.funderName,
      money(program.awardCeiling),
      expected ? "expected: the funder opens on this day each year" : "",
    ]
      .filter(Boolean)
      .join(" · ");
    items.push({
      id: `opening:${program.id}`,
      source: "opportunity",
      kind: "opens",
      ...(expected ? { expected: true } : {}),
      title: program.title,
      date,
      ...(detail ? { detail: detail.slice(0, 240) } : {}),
      ...(program.sourceUrl ? { url: program.sourceUrl } : {}),
    });
  }
  return items.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    if (a.title !== b.title) return a.title.localeCompare(b.title);
    return String(a.expected) < String(b.expected) ? -1 : 1;
  });
}
