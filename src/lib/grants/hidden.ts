import { isFitFeedbackReason, type FitFeedbackReason } from "./fit-feedback";

export type HiddenReason = "not_a_fit" | "already_applied";

export type HiddenGrant = {
  id: string;
  title: string;
  reason: HiddenReason;
  /** Why it was not a fit, chosen after hiding. */
  feedback?: FitFeedbackReason;
  /** ISO timestamp of the decision. */
  at: string;
};

export const HIDDEN_GRANTS_STORAGE_KEY = "autogrant.hiddenGrants.v1";

const MAX_HIDDEN = 500;
const MAX_TITLE_LENGTH = 200;
const REASONS: readonly HiddenReason[] = ["not_a_fit", "already_applied"];

type HiddenStorage = Pick<Storage, "getItem" | "setItem">;

export type HiddenStorageOptions = {
  /** Signed-in user id. Without it, the decision is stored for this browser. */
  scope?: string | null | undefined;
  /** Inject a storage for tests; omit to use localStorage. */
  store?: HiddenStorage | null;
};

function browserStorage(): HiddenStorage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage;
  } catch {
    // Storage can be blocked (private mode, embedded previews). Hiding still
    // works for the session; it just will not survive a reload.
    return null;
  }
}

export function hiddenStorageKey(scope?: string | null): string {
  return scope ? `${HIDDEN_GRANTS_STORAGE_KEY}:${scope}` : HIDDEN_GRANTS_STORAGE_KEY;
}

function resolveStore(options: HiddenStorageOptions): HiddenStorage | null {
  return options.store === undefined ? browserStorage() : options.store;
}

function parseHiddenGrant(value: unknown): HiddenGrant | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const rawId = record["id"];
  const rawTitle = record["title"];
  const rawAt = record["at"];
  const reason = record["reason"];
  const id = typeof rawId === "string" ? rawId.trim() : "";
  const title = typeof rawTitle === "string" ? rawTitle.trim() : "";
  const at = typeof rawAt === "string" ? rawAt : "";
  const rawFeedback = record["feedback"];
  if (!id || !title) return null;
  if (!REASONS.includes(reason as HiddenReason)) return null;
  if (Number.isNaN(Date.parse(at))) return null;
  return {
    id,
    title: title.slice(0, MAX_TITLE_LENGTH),
    reason: reason as HiddenReason,
    ...(isFitFeedbackReason(rawFeedback) ? { feedback: rawFeedback } : {}),
    at,
  };
}

export function parseHiddenGrants(raw: string | null): HiddenGrant[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const seen = new Set<string>();
  const grants: HiddenGrant[] = [];
  for (const item of parsed) {
    const grant = parseHiddenGrant(item);
    if (!grant || seen.has(grant.id)) continue;
    seen.add(grant.id);
    grants.push(grant);
    if (grants.length >= MAX_HIDDEN) break;
  }
  return grants;
}

export function loadHiddenGrants(options: HiddenStorageOptions = {}): HiddenGrant[] {
  const store = resolveStore(options);
  if (!store) return [];
  try {
    return parseHiddenGrants(store.getItem(hiddenStorageKey(options.scope)));
  } catch {
    return [];
  }
}

export function saveHiddenGrants(
  grants: readonly HiddenGrant[],
  options: HiddenStorageOptions = {},
): void {
  const store = resolveStore(options);
  if (!store) return;
  try {
    store.setItem(hiddenStorageKey(options.scope), JSON.stringify(grants.slice(0, MAX_HIDDEN)));
  } catch {
    // Quota or blocked storage: keep the in-memory decision.
  }
}

/**
 * Records a decision and puts it at the top of the list. Hiding the same
 * opportunity again replaces the previous reason rather than duplicating it.
 */
export function hideGrant(
  grants: readonly HiddenGrant[],
  grant: { id: string; title: string },
  reason: HiddenReason,
  now: Date = new Date(),
  feedback?: FitFeedbackReason,
): HiddenGrant[] {
  const entry: HiddenGrant = {
    id: grant.id,
    title: grant.title.trim().slice(0, MAX_TITLE_LENGTH),
    reason,
    ...(reason === "not_a_fit" && feedback ? { feedback } : {}),
    at: now.toISOString(),
  };
  return [entry, ...grants.filter((item) => item.id !== grant.id)].slice(0, MAX_HIDDEN);
}

/** Add the chosen reason to an existing "not a fit" entry. */
export function setHiddenGrantFeedback(
  grants: readonly HiddenGrant[],
  id: string,
  feedback: FitFeedbackReason,
): HiddenGrant[] {
  return grants.map((grant) =>
    grant.id === id && grant.reason === "not_a_fit" ? { ...grant, feedback } : grant,
  );
}

export function restoreGrant(grants: readonly HiddenGrant[], id: string): HiddenGrant[] {
  return grants.filter((grant) => grant.id !== id);
}

export function hiddenGrantIds(grants: readonly HiddenGrant[]): Set<string> {
  return new Set(grants.map((grant) => grant.id));
}
