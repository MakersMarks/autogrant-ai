/**
 * Owner review lists built from the daily grant lifecycle status.
 *
 * - Blocked pages: funder pages the daily check could not read (HTTP 401/403/
 *   429/451 and similar). They stay open until a person confirms them.
 * - Research list: grants closed for good, or closed for more than a year.
 *   Grants closed for more than three years are removed by the lifecycle job.
 */

export type GrantPageDirectoryRow = {
  id?: string;
  title?: string;
  funderName?: string;
  sourceUrl?: string;
  status?: string;
  closedOn?: string;
  closedReason?: string;
  closureType?: string;
  openRecursAnnually?: boolean;
};

export type GrantLifecycleStatusFile = {
  today?: string;
  pages?: Record<string, { verdict?: string; httpStatus?: number; checkedAt?: string } | undefined>;
  reviewItems?: Array<{ id?: string; reason?: string }>;
};

export type BlockedGrantPage = {
  id: string;
  title: string;
  funderName: string;
  url: string;
  status: "open" | "closed";
  reason: string;
  httpStatus: number;
  checkedAt?: string;
};

export type GrantResearchKind = "closed-for-good" | "closed-over-a-year" | "due-removal";

export type GrantResearchItem = {
  id: string;
  title: string;
  funderName: string;
  url: string;
  kind: GrantResearchKind;
  reason: string;
  closedOn?: string;
};

export const BLOCKED_QUEUE_LIMIT = 3;
export const CLOSED_FOR_GOOD_REASON = "funder page says the program is closed for good";
export const CLOSED_REMOVE_YEARS = 3;
export const CLOSED_RESEARCH_YEARS = 1;

function clean(value: unknown, limit = 300): string {
  return typeof value === "string" ? value.replace(/\s+/gu, " ").trim().slice(0, limit) : "";
}

function httpsUrl(value: unknown): string {
  const raw = clean(value, 500);
  if (!/^https:\/\/\S+$/iu.test(raw)) return "";
  try {
    return new URL(raw).toString();
  } catch {
    return "";
  }
}

function validDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** The same calendar day, a number of whole years earlier. */
export function yearsBefore(day: string, years: number): string {
  if (!validDay(day)) throw new Error("Expected a calendar date");
  const [year, month, date] = day.split("-").map(Number);
  const targetYear = (year ?? 0) - years;
  const lastDay = new Date(Date.UTC(targetYear, (month ?? 1) - 1 + 1, 0)).getUTCDate();
  return `${String(targetYear).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(Math.min(date ?? 1, lastDay)).padStart(2, "0")}`;
}

/** Every page the daily check marked blocked, open grants first. */
export function blockedGrantPages(
  status: GrantLifecycleStatusFile | null | undefined,
  programs: readonly GrantPageDirectoryRow[],
): BlockedGrantPage[] {
  const byId = new Map(programs.filter((row) => row?.id).map((row) => [row.id as string, row]));
  const reasons = new Map(
    (Array.isArray(status?.reviewItems) ? status.reviewItems : [])
      .filter((item) => item?.id)
      .map((item) => [item.id as string, clean(item.reason, 240)]),
  );
  const rows: BlockedGrantPage[] = [];
  for (const [id, page] of Object.entries(status?.pages ?? {})) {
    if (page?.verdict !== "blocked") continue;
    const row = byId.get(id);
    const httpStatus = Math.max(0, Math.floor(Number(page.httpStatus) || 0));
    rows.push({
      id,
      title: clean(row?.title, 160) || id,
      funderName: clean(row?.funderName, 160),
      url: httpsUrl(row?.sourceUrl),
      status: row?.status === "closed" ? "closed" : "open",
      reason:
        reasons.get(id) ||
        `The daily check got HTTP ${httpStatus || "error"} on this page. Confirm it in a browser.`,
      httpStatus,
      ...(validDay(page.checkedAt) ? { checkedAt: page.checkedAt } : {}),
    });
  }
  return rows.sort(
    (left, right) =>
      Number(left.status === "closed") - Number(right.status === "closed") ||
      left.title.localeCompare(right.title, "en") ||
      left.id.localeCompare(right.id),
  );
}

/** The next rows for the owner queue (three at a time by default). */
export function visibleBlockedQueue(
  blocked: readonly BlockedGrantPage[],
  doneIds: readonly string[],
  limit = BLOCKED_QUEUE_LIMIT,
): BlockedGrantPage[] {
  const done = new Set(doneIds);
  return blocked.filter((row) => !done.has(row.id)).slice(0, Math.max(0, limit));
}

/** Closed rows a person should research before the three-year removal. */
export function grantResearchItems(
  programs: readonly GrantPageDirectoryRow[],
  today: string,
): GrantResearchItem[] {
  if (!validDay(today)) return [];
  const oneYearAgo = yearsBefore(today, CLOSED_RESEARCH_YEARS);
  const threeYearsAgo = yearsBefore(today, CLOSED_REMOVE_YEARS);
  const items: GrantResearchItem[] = [];
  for (const row of programs) {
    if (!row?.id || row.status !== "closed" || row.openRecursAnnually === true) continue;
    const closedDay = typeof row.closedOn === "string" ? row.closedOn.slice(0, 10) : "";
    const closedOn = validDay(closedDay) ? closedDay : undefined;
    const reason = clean(row.closedReason, 240);
    const permanent = row.closureType === "permanent" || reason.startsWith(CLOSED_FOR_GOOD_REASON);
    let kind: GrantResearchKind | null = null;
    let text = "";
    if (permanent) {
      kind = "closed-for-good";
      text = `${reason || CLOSED_FOR_GOOD_REASON}. Review the page before removing it.`;
    } else if (closedOn && closedOn <= threeYearsAgo) {
      kind = "due-removal";
      text = `Closed ${closedOn}. It will be removed on the next lifecycle run.`;
    } else if (closedOn && closedOn <= oneYearAgo) {
      kind = "closed-over-a-year";
      text = `Closed ${closedOn}. Review it for removal or a new cycle.`;
    }
    if (!kind) continue;
    items.push({
      id: row.id,
      title: clean(row.title, 160) || row.id,
      funderName: clean(row.funderName, 160),
      url: httpsUrl(row.sourceUrl),
      kind,
      reason: text,
      ...(closedOn ? { closedOn } : {}),
    });
  }
  return items.sort(
    (left, right) =>
      String(left.closedOn ?? "").localeCompare(String(right.closedOn ?? "")) ||
      left.title.localeCompare(right.title, "en") ||
      left.id.localeCompare(right.id),
  );
}
