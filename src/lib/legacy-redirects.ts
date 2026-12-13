/**
 * Pages that are gone, and their permanent new home.
 *
 * The pricing page was removed when the product stopped charging, so an old
 * link or a search result must land on the site instead of a 404. The landing
 * page rendered the same marketing copy as the home page under a second title,
 * so it now answers with the same permanent redirect and one page is indexed.
 */
const REMOVED_PATHS: Readonly<Record<string, string>> = {
  "/pricing": "/",
  "/landing": "/",
};

/** The permanent redirect target for a path, or null when the path is current. */
export function legacyRedirectTarget(pathname: string): string | null {
  const path = pathname.replace(/\/+$/u, "").toLowerCase();
  return REMOVED_PATHS[path] ?? null;
}
