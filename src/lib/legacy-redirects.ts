/**
 * Pages that are gone, and their permanent new home.
 *
 * The pricing page was removed when the product stopped charging, so an old
 * link or a search result must land on the site instead of a 404.
 */
const REMOVED_PATHS: Readonly<Record<string, string>> = {
  "/pricing": "/",
};

/** The permanent redirect target for a path, or null when the path is current. */
export function legacyRedirectTarget(pathname: string): string | null {
  const path = pathname.replace(/\/+$/u, "").toLowerCase();
  return REMOVED_PATHS[path] ?? null;
}
