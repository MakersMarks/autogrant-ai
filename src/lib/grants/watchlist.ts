/**
 * Saved opportunities ("watchlist"): the local, per-account shortlist that feeds
 * the deadline calendar. Saved grants are kept in browser storage only, exactly
 * like hidden matches, so saving never writes to the shared site_grants table.
 */

import { isIsoDate } from "./deadlines";
import { hasDeadlineDetail, normalizeDeadlineDetail, type DeadlineDetail } from "./deadline-detail";

export type SavedGrant = {
  id: string;
  title: string;
  funder: string;
  /** ISO timestamp of when the applicant saved it. */
  savedAt: string;
  deadline?: string;
  /** Exact deadline time, time zone and stated repeat cycle; no computed date. */
  deadlineDetail?: DeadlineDetail;
  amount?: string;
  url?: string;
  source?: string;
  /** Kept so a saved neutral title can still be classified later. */
  summaryText?: string;
  /** Documents the funder's own page asks for, kept so the Draft and ZIP see them. */
  requiredDocuments?: string[];
  requiresRepayment?: boolean;
  isDilutive?: boolean;
};

export type SavedGrantInput = {
  id: string;
  title: string;
  funder?: string | null | undefined;
  deadline?: string | null | undefined;
  deadlineDetail?: DeadlineDetail | null | undefined;
  amount?: string | null | undefined;
  url?: string | null | undefined;
  source?: string | null | undefined;
  summaryText?: string | null | undefined;
  requiredDocuments?: readonly string[] | null | undefined;
  requiresRepayment?: boolean | null | undefined;
  isDilutive?: boolean | null | undefined;
};

export const SAVED_GRANTS_STORAGE_KEY = "autogrant.savedGrants.v1";
export const SAVED_GRANTS_CHANGED_EVENT = "autogrant:saved-grants-changed";
export const MAX_SAVED_GRANTS = 200;

const MAX_TITLE_LENGTH = 200;
const MAX_FUNDER_LENGTH = 160;
const MAX_AMOUNT_LENGTH = 60;
const MAX_SOURCE_LENGTH = 80;
const MAX_ID_LENGTH = 200;
const MAX_DOCUMENT_LENGTH = 80;
const MAX_DOCUMENTS = 12;

function cleanDocuments(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const docs = [
    ...new Set(
      value
        .map((item) => clean(item, MAX_DOCUMENT_LENGTH))
        .filter((item) => item.length > 0),
    ),
  ].slice(0, MAX_DOCUMENTS);
  return docs.length ? docs : undefined;
}

type SavedStorage = Pick<Storage, "getItem" | "setItem">;

export type SavedGrantsOptions = {
  /** Signed-in user id. Without it, the list belongs to this browser. */
  scope?: string | null | undefined;
  /** Inject storage for tests; omit to use localStorage. */
  store?: SavedStorage | null;
};

function browserStorage(): SavedStorage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function resolveStore(options: SavedGrantsOptions): SavedStorage | null {
  return options.store === undefined ? browserStorage() : options.store;
}

export function savedGrantsStorageKey(scope?: string | null): string {
  return scope ? `${SAVED_GRANTS_STORAGE_KEY}:${scope}` : SAVED_GRANTS_STORAGE_KEY;
}

function clean(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function httpUrl(value: unknown): string | undefined {
  const raw = clean(value, 500);
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

function parseSavedGrant(value: unknown): SavedGrant | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const id = clean(record["id"], MAX_ID_LENGTH);
  const title = clean(record["title"], MAX_TITLE_LENGTH);
  const savedAt = typeof record["savedAt"] === "string" ? record["savedAt"] : "";
  if (!id || !title) return null;
  if (Number.isNaN(Date.parse(savedAt))) return null;

  const grant: SavedGrant = {
    id,
    title,
    funder: clean(record["funder"], MAX_FUNDER_LENGTH),
    savedAt,
  };
  const deadline = clean(record["deadline"], 10);
  if (isIsoDate(deadline)) grant.deadline = deadline;
  const deadlineDetail = normalizeDeadlineDetail(record["deadlineDetail"]);
  if (hasDeadlineDetail(deadlineDetail)) grant.deadlineDetail = deadlineDetail;
  const amount = clean(record["amount"], MAX_AMOUNT_LENGTH);
  if (amount) grant.amount = amount;
  const source = clean(record["source"], MAX_SOURCE_LENGTH);
  if (source) grant.source = source;
  const url = httpUrl(record["url"]);
  if (url) grant.url = url;
  const summaryText = clean(record["summaryText"], 500);
  if (summaryText) grant.summaryText = summaryText;
  const requiredDocuments = cleanDocuments(record["requiredDocuments"]);
  if (requiredDocuments) grant.requiredDocuments = requiredDocuments;
  if (record["requiresRepayment"] === true) grant.requiresRepayment = true;
  if (record["isDilutive"] === true) grant.isDilutive = true;
  return grant;
}

export function parseSavedGrants(raw: string | null): SavedGrant[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const seen = new Set<string>();
  const grants: SavedGrant[] = [];
  for (const item of parsed) {
    const grant = parseSavedGrant(item);
    if (!grant || seen.has(grant.id)) continue;
    seen.add(grant.id);
    grants.push(grant);
    if (grants.length >= MAX_SAVED_GRANTS) break;
  }
  return grants;
}

export function loadSavedGrants(options: SavedGrantsOptions = {}): SavedGrant[] {
  const store = resolveStore(options);
  if (!store) return [];
  try {
    return parseSavedGrants(store.getItem(savedGrantsStorageKey(options.scope)));
  } catch {
    return [];
  }
}

export function saveSavedGrants(
  grants: readonly SavedGrant[],
  options: SavedGrantsOptions = {},
): boolean {
  const store = resolveStore(options);
  if (!store) return false;
  try {
    store.setItem(
      savedGrantsStorageKey(options.scope),
      JSON.stringify(grants.slice(0, MAX_SAVED_GRANTS)),
    );
    return true;
  } catch {
    // Quota or blocked storage: the caller keeps the in-memory list for this session.
    return false;
  }
}

/**
 * Normalizes a feed record into a saveable opportunity. Descriptive deadlines
 * such as "Rolling" or "Check current cycle" are kept off the calendar; only a
 * real date is stored.
 */
export function savedGrantFrom(input: SavedGrantInput, now: Date = new Date()): SavedGrant | null {
  const id = clean(input.id, MAX_ID_LENGTH);
  const title = clean(input.title, MAX_TITLE_LENGTH);
  if (!id || !title) return null;
  const grant: SavedGrant = {
    id,
    title,
    funder: clean(input.funder, MAX_FUNDER_LENGTH),
    savedAt: now.toISOString(),
  };
  const deadline = clean(input.deadline, 10);
  if (isIsoDate(deadline)) grant.deadline = deadline;
  const deadlineDetail = normalizeDeadlineDetail(input.deadlineDetail);
  if (hasDeadlineDetail(deadlineDetail)) grant.deadlineDetail = deadlineDetail;
  const amount = clean(input.amount, MAX_AMOUNT_LENGTH);
  if (amount) grant.amount = amount;
  const source = clean(input.source, MAX_SOURCE_LENGTH);
  if (source) grant.source = source;
  const url = httpUrl(input.url);
  if (url) grant.url = url;
  const summaryText = clean(input.summaryText, 500);
  if (summaryText) grant.summaryText = summaryText;
  const requiredDocuments = cleanDocuments(input.requiredDocuments);
  if (requiredDocuments) grant.requiredDocuments = requiredDocuments;
  if (input.requiresRepayment === true) grant.requiresRepayment = true;
  if (input.isDilutive === true) grant.isDilutive = true;
  return grant;
}

export function isSavedGrant(grants: readonly SavedGrant[], id: string): boolean {
  return grants.some((grant) => grant.id === id);
}

/** Adds the opportunity at the top, or removes it when it is already saved. */
export function toggleSavedGrant(
  grants: readonly SavedGrant[],
  input: SavedGrantInput,
  now: Date = new Date(),
): SavedGrant[] {
  const normalized = savedGrantFrom(input, now);
  if (!normalized) return [...grants];
  if (isSavedGrant(grants, normalized.id)) {
    return grants.filter((grant) => grant.id !== normalized.id);
  }
  // Re-saving refreshes the record, so an updated deadline or URL replaces the old value.
  return [normalized, ...grants.filter((grant) => grant.id !== normalized.id)].slice(
    0,
    MAX_SAVED_GRANTS,
  );
}

export function removeSavedGrant(grants: readonly SavedGrant[], id: string): SavedGrant[] {
  return grants.filter((grant) => grant.id !== id);
}

/** Tells the feed and the tracker calendar to re-read storage after a change. */
export function dispatchSavedGrantsChanged(): void {
  try {
    if (typeof window === "undefined") return;
    window.dispatchEvent(new Event(SAVED_GRANTS_CHANGED_EVENT));
  } catch {
    // No window (SSR or tests): the in-memory state is still correct.
  }
}
