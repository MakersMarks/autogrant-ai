/**
 * Time in business is a moving fact, not a number frozen on the day it was typed.
 *
 * A saved start date is the best anchor. When the profile has no start date but
 * records positive operating months, the account creation date anchors those
 * months so they advance one month at a time. A zero stays zero (pre-launch or
 * unanswered) and a missing value stays unknown. Nothing is guessed.
 */

const MAX_MONTHS = 1_200;

function wholeMonths(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
  }
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = Number(value.replace(/[^0-9.]/gu, ""));
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : null;
}

/** Reads a calendar date (`YYYY-MM-DD`) as UTC midnight, rejecting invalid days. */
function dateOnly(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/u.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

/** Reads an ISO timestamp or calendar date, rejecting unusable values. */
function parseWhen(value: unknown): Date | null {
  const calendar = dateOnly(value);
  if (calendar) {
    // A timestamp carries a time and must keep it; a date-only value is UTC midnight.
    if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(value.trim())) return calendar;
  }
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Whole calendar months from `from` to `to`, counting month-end dates correctly. */
export function completedMonthsBetween(from: Date, to: Date): number {
  if (
    !Number.isFinite(from.getTime()) ||
    !Number.isFinite(to.getTime()) ||
    to.getTime() < from.getTime()
  ) {
    return 0;
  }
  let months =
    (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth());
  const targetDay = to.getUTCDate();
  const targetMonthLastDay = new Date(
    Date.UTC(to.getUTCFullYear(), to.getUTCMonth() + 1, 0),
  ).getUTCDate();
  const anchorDay = Math.min(from.getUTCDate(), targetMonthLastDay);
  if (targetDay < anchorDay) months -= 1;
  return Math.max(0, months);
}

/** The `YYYY-MM-DD` date that was `months` whole months before `now`. */
export function startDateForMonths(months: number, now: Date = new Date()): string {
  const whole = Math.max(0, Math.min(MAX_MONTHS, Math.round(months)));
  const total = now.getUTCFullYear() * 12 + now.getUTCMonth() - whole;
  const year = Math.floor(total / 12);
  const month = total - year * 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(now.getUTCDate(), lastDay);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${year}-${pad(month + 1)}-${pad(day)}`;
}

/**
 * Whole months in business for a saved profile row at `now`.
 *
 * Order: an explicit start/formation date, then positive saved months advanced
 * from the account creation date, then the saved value unchanged.
 */
export function monthsInBusinessFromProfile(
  row: object | null | undefined,
  now: Date = new Date(),
): number | null {
  if (!row) return null;
  const source = row as Record<string, unknown>;
  const start = dateOnly(source["formation_date"]);
  if (start) {
    if (start.getTime() > now.getTime()) return 0;
    return Math.min(MAX_MONTHS, completedMonthsBetween(start, now));
  }
  const stored = wholeMonths(source["months_in_business"]);
  if (stored === null) return null;
  if (stored <= 0) return stored;
  const createdAt = parseWhen(source["created_at"]);
  if (!createdAt || createdAt.getTime() > now.getTime()) return stored;
  return Math.min(MAX_MONTHS, stored + completedMonthsBetween(createdAt, now));
}

/** Advances a saved answer (for example in account metadata) from the day it was saved. */
export function monthsSinceSavedAnswer(
  storedMonths: number | null,
  asOf: unknown,
  now: Date = new Date(),
): number | null {
  if (storedMonths === null) return null;
  if (storedMonths <= 0) return storedMonths;
  const anchor = parseWhen(asOf);
  if (!anchor || anchor.getTime() > now.getTime()) return storedMonths;
  return Math.min(MAX_MONTHS, storedMonths + completedMonthsBetween(anchor, now));
}

/** Calendar date as `YYYY-MM-DD` in UTC. */
export function isoCalendarDate(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}
