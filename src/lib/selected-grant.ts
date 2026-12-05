/**
 * The grant a founder is working on has to survive a reload. Losing it meant the
 * Proposal studio said "choose a qualifying grant first" right after they had
 * chosen one, and a refresh dropped them back to the list.
 */
const PREFIX = "autogrant:selected-grant:";

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function selectedGrantKey(userId: string): string {
  return `${PREFIX}${userId}`;
}

export function saveSelectedGrant<T>(userId: string | undefined, grant: T | null): void {
  const store = storage();
  if (!store || !userId) return;
  const key = selectedGrantKey(userId);
  try {
    if (grant === null) store.removeItem(key);
    else store.setItem(key, JSON.stringify(grant));
  } catch {
    // A full or blocked storage must never break the workspace.
  }
}

export function loadSelectedGrant<T>(userId: string | undefined): T | null {
  const store = storage();
  if (!store || !userId) return null;
  try {
    const raw = store.getItem(selectedGrantKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as T | null;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function clearSelectedGrant(userId: string | undefined): void {
  saveSelectedGrant(userId, null);
}
