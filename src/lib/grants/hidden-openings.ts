/**
 * Openings the founder removed from their deadline calendar. Kept in browser
 * storage per account, like the saved list, so removing never changes the
 * shared program directory.
 */
export const HIDDEN_OPENINGS_STORAGE_KEY = "autogrant.hiddenOpenings.v1";

const MAX_HIDDEN_OPENINGS = 200;

function browserStorage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function hiddenOpeningsStorageKey(scope?: string | null): string {
  return scope ? `${HIDDEN_OPENINGS_STORAGE_KEY}:${scope}` : HIDDEN_OPENINGS_STORAGE_KEY;
}

export function loadHiddenOpenings(scope?: string | null): string[] {
  const store = browserStorage();
  if (!store) return [];
  try {
    const parsed: unknown = JSON.parse(store.getItem(hiddenOpeningsStorageKey(scope)) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((id): id is string => typeof id === "string" && id.trim().length > 0)
      .slice(0, MAX_HIDDEN_OPENINGS);
  } catch {
    return [];
  }
}

export function saveHiddenOpenings(ids: readonly string[], scope?: string | null): boolean {
  const store = browserStorage();
  if (!store) return false;
  try {
    store.setItem(
      hiddenOpeningsStorageKey(scope),
      JSON.stringify(ids.filter((id) => id.trim().length > 0).slice(0, MAX_HIDDEN_OPENINGS)),
    );
    return true;
  } catch {
    return false;
  }
}
