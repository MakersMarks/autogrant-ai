/**
 * Days when a checked programme starts taking applications.
 *
 * A founder needs the opening day as much as the closing day: it is the day to
 * have the documents ready. Only a real date from the checked directory is
 * used, never a wording such as "opens in January". A programme is shown only
 * when a for-profit may apply, and when its geography fits the founder's state.
 */

import { daysUntil, isIsoDate, type DeadlineItem } from "./deadlines";
import type { DirectoryProgram } from "./directory";

export type OpeningOptions = {
  now?: Date;
  /** How far ahead to look. The next 31 days covers a whole month. */
  days?: number;
  /** The founder's two-letter state. */
  state?: string | null | undefined;
};

function money(value: number | undefined): string {
  if (!value || value <= 0) return "";
  return `up to $${value.toLocaleString("en-US")}`;
}

/**
 * Opening days inside the window, newest last. A programme whose status is
 * closed is never shown, and a state-specific programme is shown only to a
 * founder in one of its states.
 */
export function programOpenings(
  programs: readonly DirectoryProgram[],
  options: OpeningOptions = {},
): DeadlineItem[] {
  const now = options.now ?? new Date();
  const days = options.days ?? 31;
  const state = String(options.state ?? "")
    .trim()
    .toUpperCase();
  const items: DeadlineItem[] = [];
  for (const program of programs) {
    const date = program.openDate;
    if (!date || !isIsoDate(date)) continue;
    if (program.status === "closed") continue;
    const until = daysUntil(date, now);
    if (until === null || until < 0 || until > days) continue;
    if (!(program.eligibleEntityTypes ?? []).includes("for_profit")) continue;
    const scope = program.geographicScope;
    if (scope?.level === "international") continue;
    if (scope?.level === "state_specific") {
      const allowed = (scope.allowedStates ?? []).map((code) => code.toUpperCase());
      if (!state || !allowed.includes(state)) continue;
    }
    const detail = [program.funderName, money(program.awardCeiling)].filter(Boolean).join(" · ");
    items.push({
      id: `opening:${program.id}`,
      source: "opportunity",
      kind: "opens",
      title: program.title,
      date,
      ...(detail ? { detail: detail.slice(0, 240) } : {}),
      ...(program.sourceUrl ? { url: program.sourceUrl } : {}),
    });
  }
  return items.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return a.title.localeCompare(b.title);
  });
}
