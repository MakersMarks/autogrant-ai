/**
 * One status rule for every public grant row.
 *
 * A row is "open" only when its status, deadline, award amount, eligibility
 * line, official link and checked date are all present. Anything missing moves
 * the row to "unknown" so a count never treats an unverified record as an open
 * grant. Past deadlines are "closed"; future opening dates are "upcoming".
 */
export type OpportunityStatus = "open" | "closed" | "upcoming" | "unknown";

export type OpportunityAudit = {
  status: OpportunityStatus;
  /** True only when the row is open and has every verified fact. */
  verified: boolean;
  /** Plain labels for the facts this row is missing. */
  missing: string[];
};

export type OpportunityFields = {
  close_date?: string | null;
  openDate?: string | null;
  is_rolling?: boolean | null;
  amount_max?: number | null;
  source_url?: string | null;
  apply_url?: string | null;
  eligibility_line?: string | null;
  checked_on?: string | null;
  review_reason?: string | null;
  deadline_detail?: { nextExpectedDate?: string | null } | null;
};

export type AuditedOpportunity = OpportunityAudit & {
  opportunity_status: OpportunityStatus;
  opportunity_verified: boolean;
  opportunity_missing: string[];
};

const ISO_DAY = /^\d{4}-\d{2}-\d{2}/u;
const CLOSED_STATUS = /\b(?:closed|inactive|expired|archived|ended)\b/iu;
const UPCOMING_STATUS = /\b(?:upcoming|forecast|not[_ -]?open|opens?\s+soon)\b/iu;
const UNKNOWN_STATUS = /\b(?:unknown|unverified|pending|under[_ -]?review)\b/iu;

function isoDay(value: string | null | undefined): string | null {
  if (!value) return null;
  const text = value.trim();
  if (!ISO_DAY.test(text)) return null;
  const day = text.slice(0, 10);
  const date = new Date(`${day}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : day;
}

export function isOfficialHttpUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function eligibilityIsStated(line: string | null | undefined): boolean {
  const text = (line ?? "").replace(/\s+/gu, " ").trim();
  if (text.length < 8) return false;
  return !/^(?:check (?:the )?funder(?:'s)? page|eligibility is not stated|who may apply is not stated)/iu.test(
    text,
  );
}

/**
 * Classify a public preview row. `sourceStatus` is the status on the stored
 * record, when one exists. Missing status on a hand-checked row is allowed
 * only when the row has a current deadline and every verified fact.
 */
export function classifyPreviewOpportunity(
  row: OpportunityFields,
  today: string,
  sourceStatus?: string | null,
): OpportunityAudit {
  const rawStatus = String(sourceStatus ?? "")
    .trim()
    .toLowerCase();
  const closeDay = isoDay(row.close_date);
  const openDay = isoDay(row.openDate);
  const nextExpected = isoDay(row.deadline_detail?.nextExpectedDate);

  if (CLOSED_STATUS.test(rawStatus)) return { status: "closed", verified: false, missing: [] };
  if (closeDay && closeDay < today) return { status: "closed", verified: false, missing: [] };
  if (UPCOMING_STATUS.test(rawStatus) || (openDay && openDay > today)) {
    return { status: "upcoming", verified: false, missing: [] };
  }

  const missing: string[] = [];
  if (UNKNOWN_STATUS.test(rawStatus) || row.review_reason) missing.push("confirmed status");

  const hasCurrentDeadline =
    (closeDay !== null && closeDay >= today) ||
    (nextExpected !== null && nextExpected >= today) ||
    row.is_rolling === true;
  if (!hasCurrentDeadline) missing.push("deadline");
  if (!(Number(row.amount_max ?? 0) > 0)) missing.push("award amount");
  if (!eligibilityIsStated(row.eligibility_line)) missing.push("eligibility");
  if (!isOfficialHttpUrl(row.source_url) && !isOfficialHttpUrl(row.apply_url)) {
    missing.push("official link");
  }
  if (!isoDay(row.checked_on)) missing.push("checked date");

  if (missing.length > 0) return { status: "unknown", verified: false, missing };
  return { status: "open", verified: true, missing: [] };
}

export function applyOpportunityAudit<T extends OpportunityFields>(
  row: T,
  today: string,
  sourceStatus?: string | null,
): T & AuditedOpportunity {
  const audit = classifyPreviewOpportunity(row, today, sourceStatus);
  return {
    ...row,
    ...audit,
    opportunity_status: audit.status,
    opportunity_verified: audit.verified,
    opportunity_missing: audit.missing,
  };
}

export function isConfirmedOpenOpportunity(row: {
  opportunity_status?: OpportunityStatus;
  opportunity_verified?: boolean;
}): boolean {
  return row.opportunity_status === "open" && row.opportunity_verified === true;
}

export function countConfirmedOpen(
  rows: readonly { opportunity_status?: OpportunityStatus; opportunity_verified?: boolean }[],
): number {
  return rows.filter(isConfirmedOpenOpportunity).length;
}
