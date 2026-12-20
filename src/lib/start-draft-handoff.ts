/**
 * Start Draft handoff.
 *
 * "Start Draft with AutoGrant" links arrive as `/?grant=<id>&draft=1`. A
 * visitor may need to sign in, confirm an email, finish onboarding, or complete
 * the profile before that grant can open. This module remembers the pending
 * grant in browser storage, keeps the return path safe, and removes only the
 * handoff parameters so unrelated query flags such as `test=1` survive.
 */

export type PendingGrant = {
  grantId: string;
  draft: 1;
  savedAt: string;
};

export const PENDING_GRANT_KEY = "autogrant.pendingGrant.v1";

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function cleanGrantId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().slice(0, 200);
  return trimmed ? trimmed : null;
}

/** Remember the grant before sign-in so a redirect or new tab cannot lose it. */
export function savePendingGrant(grantId: string, now: Date = new Date()): boolean {
  const clean = cleanGrantId(grantId);
  const store = storage();
  if (!clean || !store) return false;
  const pending: PendingGrant = {
    grantId: clean,
    draft: 1,
    savedAt: now.toISOString(),
  };
  try {
    store.setItem(PENDING_GRANT_KEY, JSON.stringify(pending));
    return true;
  } catch {
    return false;
  }
}

export function loadPendingGrant(): PendingGrant | null {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(PENDING_GRANT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    const grantId = cleanGrantId(record["grantId"]);
    if (!grantId || record["draft"] !== 1) return null;
    return {
      grantId,
      draft: 1,
      savedAt: typeof record["savedAt"] === "string" ? record["savedAt"] : "",
    };
  } catch {
    return null;
  }
}

export function clearPendingGrant(): void {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(PENDING_GRANT_KEY);
  } catch {
    // A blocked store must not break sign-in or onboarding.
  }
}

/** The grant id from a Start Draft URL, or null when the URL is not one. */
export function grantIdFromStartDraftSearch(search: string): string | null {
  const params = new URLSearchParams(search);
  if (params.get("draft") !== "1") return null;
  return cleanGrantId(params.get("grant"));
}

/** The current relative path, including the query and hash, for a post-login return. */
export function currentReturnPath(): string {
  if (typeof window === "undefined") return "/";
  const { pathname, search, hash } = window.location;
  return `${pathname || "/"}${search}${hash}`;
}

/**
 * Keep only a same-origin relative return path. A full URL, a protocol-relative
 * URL, or a path that resolves to another origin falls back to the workspace.
 */
export function safeSameOriginNextPath(value: string | undefined, origin: string): string {
  const candidate = (value ?? "").trim();
  if (
    !candidate ||
    !candidate.startsWith("/") ||
    candidate.startsWith("//") ||
    [...candidate].some((character) => character.charCodeAt(0) < 32)
  ) {
    return "/";
  }
  try {
    const base = new URL(origin);
    const url = new URL(candidate, base);
    if (url.origin !== base.origin) return "/";
    return `${url.pathname}${url.search}${url.hash}` || "/";
  } catch {
    return "/";
  }
}

/** Remove only the Start Draft handoff params. Keep `test=1` and other flags. */
export function stripStartDraftParams(search: string): string {
  const params = new URLSearchParams(search);
  params.delete("grant");
  params.delete("draft");
  const next = params.toString();
  return next ? `?${next}` : "";
}

/** Clear `grant` and `draft` from the address bar without dropping `test=1`. */
export function clearStartDraftFromUrl(): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  window.history.replaceState(
    null,
    "",
    `${url.pathname}${stripStartDraftParams(url.search)}${url.hash}`,
  );
}

/** Leave the auth screen for the saved relative path, or stay on "/". */
export function returnAfterPasswordSignIn(
  returnPath: string,
  assign: (url: string) => void = (url) => {
    if (typeof window !== "undefined") window.location.assign(url);
  },
): void {
  if (returnPath !== "/") assign(returnPath);
}

export type StartDraftStage = "none" | "onboarding" | "profile" | "blocked" | "open";

/**
 * The single decision for a Start Draft request after the profile has loaded.
 * A new account finishes onboarding first. An incomplete profile goes to the
 * Profile page while the grant stays pending. A blocked grant is refused.
 */
export function startDraftStage(input: {
  hasGrant: boolean;
  onboardingOpen: boolean;
  missingProfileFields: number;
  eligibilityBlocked: boolean;
}): StartDraftStage {
  if (!input.hasGrant) return "none";
  if (input.onboardingOpen) return "onboarding";
  if (input.missingProfileFields > 0) return "profile";
  if (input.eligibilityBlocked) return "blocked";
  return "open";
}
