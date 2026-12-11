/**
 * A saved record of the funder-history check a grant writer does before
 * drafting. Candid is a paid database, so AutoGrant cannot pull the record
 * itself. The applicant opens Candid and the public filings, records what was
 * found, and marks the check complete. The record is browser-scoped by account.
 */
export type FunderHistoryRecord = {
  grantId: string;
  funderName: string;
  /** The day the applicant last saved the record, as YYYY-MM-DD. */
  checkedOn: string;
  pastAwards: string;
  averageAward: string;
  priorities: string;
  relationships: string;
  notes: string;
  complete: boolean;
};

const STORE_PREFIX = "autogrant.funderHistory:";

function storageKey(userId?: string): string {
  return `${STORE_PREFIX}${userId?.trim() || "guest"}`;
}

function isRecord(value: unknown): value is FunderHistoryRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record["grantId"] === "string" &&
    record["grantId"].trim().length > 0 &&
    record["grantId"] !== "__proto__" &&
    typeof record["funderName"] === "string" &&
    typeof record["checkedOn"] === "string" &&
    typeof record["pastAwards"] === "string" &&
    typeof record["averageAward"] === "string" &&
    typeof record["priorities"] === "string" &&
    typeof record["relationships"] === "string" &&
    typeof record["notes"] === "string" &&
    typeof record["complete"] === "boolean"
  );
}

function readStore(userId?: string): Record<string, FunderHistoryRecord> {
  if (typeof window === "undefined") return Object.create(null);
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    if (!raw) return Object.create(null);
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return Object.create(null);
    }
    const store: Record<string, FunderHistoryRecord> = Object.create(null);
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (key === "__proto__" || !isRecord(value)) continue;
      if (value.grantId !== key) continue;
      store[key] = value;
    }
    return store;
  } catch {
    return Object.create(null);
  }
}

export function loadFunderHistory(grantId: string, userId?: string): FunderHistoryRecord | null {
  if (!grantId || grantId === "__proto__") return null;
  const store = readStore(userId);
  return Object.prototype.hasOwnProperty.call(store, grantId) ? (store[grantId] ?? null) : null;
}

export function saveFunderHistory(record: FunderHistoryRecord, userId?: string): void {
  if (typeof window === "undefined") return;
  if (!isRecord(record)) return;
  try {
    const store = readStore(userId);
    store[record.grantId] = {
      ...record,
      grantId: record.grantId.trim().slice(0, 200),
      funderName: record.funderName.trim().slice(0, 300),
      checkedOn: record.checkedOn.trim().slice(0, 10),
      pastAwards: record.pastAwards.slice(0, 4000),
      averageAward: record.averageAward.slice(0, 500),
      priorities: record.priorities.slice(0, 4000),
      relationships: record.relationships.slice(0, 4000),
      notes: record.notes.slice(0, 4000),
    };
    window.localStorage.setItem(storageKey(userId), JSON.stringify(store));
  } catch {
    // A blocked or full store must not break the research form.
  }
}

/** True only when the applicant saved the record and marked the check complete. */
export function hasFunderHistory(grantId: string, userId?: string): boolean {
  return loadFunderHistory(grantId, userId)?.complete === true;
}
