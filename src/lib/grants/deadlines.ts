/**
 * Deadline math for the tracker calendar and the .ics export.
 *
 * Everything here is deterministic and timezone-local: a deadline is a calendar
 * date, not an instant, so it must not shift when the browser is in another
 * timezone. Dates that are not a real `YYYY-MM-DD` day are dropped rather than
 * guessed at.
 */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export type DeadlineSource = "application" | "opportunity";

export type DeadlineKind = "opens" | "closes";

export type DeadlineEntry = {
  /** Stable identity, e.g. `application:<id>` or `opportunity:<id>`. */
  id: string;
  source: DeadlineSource;
  /** `opens` is the day a programme starts taking applications. */
  kind?: DeadlineKind;
  /** True when the day follows the funder's own stated yearly cycle. */
  expected?: boolean;
  title: string;
  /** A real calendar day in `YYYY-MM-DD`; descriptive text such as "Rolling" is not one. */
  date?: string | undefined;
  detail?: string | undefined;
  url?: string | undefined;
};

export type DeadlineItem = {
  id: string;
  source: DeadlineSource;
  /** Absent means a closing date, which is what most rows are. */
  kind?: DeadlineKind;
  /** True when the opening day is next year's repeat, not a stated date. */
  expected?: boolean;
  title: string;
  date: string;
  detail?: string;
  url?: string;
};

export type DeadlineOutlook = {
  overdue: number;
  thisWeek: number;
  next30: number;
  total: number;
};

/** A real calendar day, rejecting impossible dates such as 2026-02-30. */
export function isIsoDate(value: string | null | undefined): value is string {
  if (typeof value !== "string") return false;
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

/**
 * Whole calendar days from today until the date; negative when it has passed.
 * Null for anything that is not a real date.
 */
export function daysUntil(date: string, now: Date = new Date()): number | null {
  if (!isIsoDate(date)) return null;
  const [year, month, day] = date.split("-").map(Number);
  const due = new Date(year!, month! - 1, day!);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((due.getTime() - today.getTime()) / 86_400_000);
}

function safeHttpUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

function cleanText(value: string | undefined, maxLength: number): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed.slice(0, maxLength) : undefined;
}

/**
 * Keeps only entries with a real date, removes duplicate ids (first wins), and
 * sorts by date and then title so every view and export agrees.
 */
export function collectDeadlines(entries: readonly DeadlineEntry[]): DeadlineItem[] {
  const seen = new Set<string>();
  const items: DeadlineItem[] = [];
  for (const entry of entries) {
    if (!entry.date || !isIsoDate(entry.date)) continue;
    if (!entry.id || seen.has(entry.id)) continue;
    seen.add(entry.id);
    const title = cleanText(entry.title, 200);
    if (!title) continue;
    const item: DeadlineItem = {
      id: entry.id.slice(0, 200),
      source: entry.source,
      title,
      date: entry.date,
    };
    if (entry.kind === "opens") item.kind = "opens";
    if (entry.expected === true) item.expected = true;
    const detail = cleanText(entry.detail, 240);
    if (detail) item.detail = detail;
    const url = safeHttpUrl(entry.url);
    if (url) item.url = url;
    items.push(item);
  }
  return items.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return a.title.localeCompare(b.title);
  });
}

/** Headline counts for the deadline strip on the tracker. */
export function deadlineOutlook(
  items: readonly DeadlineItem[],
  now: Date = new Date(),
): DeadlineOutlook {
  let overdue = 0;
  let thisWeek = 0;
  let next30 = 0;
  for (const item of items) {
    const days = daysUntil(item.date, now);
    if (days === null) continue;
    if (days < 0) {
      overdue += 1;
      continue;
    }
    if (days <= 7) thisWeek += 1;
    else if (days <= 30) next30 += 1;
  }
  return { overdue, thisWeek, next30, total: items.length };
}
