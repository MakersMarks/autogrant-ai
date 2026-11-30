const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export type FetchStamp = {
  /** Short badge label, e.g. "Fetched just now". */
  label: string;
  /** Timestamp only, e.g. "Nov 30, 2026 at 2:11 AM". */
  timestamp: string;
};

function toDate(value: Date | string | number | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatTime(date: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(date);
}

function formatDate(date: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone,
  }).format(date);
}

/**
 * Calendar-day index in the given zone. "Yesterday" has to mean the previous
 * date, not "24 to 48 hours ago": a record fetched at 10pm two nights ago is
 * two calendar days old by noon, not one.
 */
function calendarDayIndex(date: Date, timeZone?: string): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone,
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  return Math.floor(Date.UTC(value("year"), value("month") - 1, value("day")) / DAY);
}

/**
 * Describes when a live record was fetched from its official source.
 *
 * This is a *fetch* time, not a funder confirmation, so the wording says
 * "Fetched"; callers add the caveat that the agency's own notice is
 * authoritative. Returns null when the timestamp is missing or unparseable,
 * so callers omit the stamp rather than show a misleading one.
 */
export function describeFetchTime(
  fetchedAt: Date | string | number | null | undefined,
  now: Date = new Date(),
  timeZone?: string,
): FetchStamp | null {
  const fetched = toDate(fetchedAt);
  const current = toDate(now);
  if (!fetched || !current) return null;

  const ageMs = Math.max(0, current.getTime() - fetched.getTime());
  const dayDiff = calendarDayIndex(current, timeZone) - calendarDayIndex(fetched, timeZone);
  const timestamp = `${formatDate(fetched, timeZone)} at ${formatTime(fetched, timeZone)}`;

  let label: string;
  if (ageMs < MINUTE) {
    label = "Fetched just now";
  } else if (ageMs < HOUR) {
    label = `Fetched ${Math.floor(ageMs / MINUTE)} min ago`;
  } else if (dayDiff === 0) {
    label = `Fetched ${formatTime(fetched, timeZone)}`;
  } else if (dayDiff === 1) {
    label = "Fetched yesterday";
  } else {
    label = `Fetched ${formatDate(fetched, timeZone)}`;
  }

  return { label, timestamp };
}
