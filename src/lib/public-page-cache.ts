/**
 * A tiny in-isolate cache for the public grant and static HTML pages.
 *
 * Those pages are identical for every visitor and change only when the daily
 * directory snapshot or a deploy changes. Caching a rendered page for a few
 * minutes keeps repeat views far below Cloudflare's 10 ms free-plan CPU limit
 * without hiding a new snapshot for long. The cache is per isolate and never
 * shared between users' private pages.
 */
const TTL_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 64;
// Never replay cookies, hop-by-hop or encoded-body headers from a cache entry.
const UNSAFE_CACHED_HEADERS = new Set([
  "set-cookie",
  "set-cookie2",
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "content-length",
  "content-encoding",
]);

type CachedPage = {
  body: string;
  status: number;
  statusText: string;
  headers: Array<[string, string]>;
  expiresAt: number;
};

const pages = new Map<string, CachedPage>();

// Static marketing and legal pages: the same HTML for every visitor.
const STATIC_PUBLIC_PAGES = new Set(["/about", "/privacy", "/terms", "/trust"]);

/** Cache key for a public grant page, or null for anything else. */
export function publicPageCacheKey(request: Request): string | null {
  if (request.method !== "GET") return null;
  const url = new URL(request.url);
  // The home page embeds the query string in its SSR output, so cache only the
  // plain address, never a query variant.
  if (url.pathname === "/" || url.pathname === "") return url.search === "" ? "/" : null;
  const path = url.pathname.replace(/\/+$/u, "");
  if (STATIC_PUBLIC_PAGES.has(path)) return path;
  if (path === "/grants") return path;
  // /grants/<hub> and /grants/state/<state> only; query strings never change them.
  if (path === "/grants/state") return null;
  if (/^\/grants\/(?:state\/)?[a-z0-9-]+$/u.test(path)) return path;
  return null;
}

/** A fresh cached response for this key, or null on a miss or expiry. */
export function getCachedPublicPage(key: string, now = Date.now()): Response | null {
  const entry = pages.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= now) {
    pages.delete(key);
    return null;
  }
  return new Response(entry.body, {
    status: entry.status,
    statusText: entry.statusText,
    headers: new Headers(entry.headers),
  });
}

/** Store a successful HTML page. Other responses and no-store pages are skipped. */
export async function cachePublicPage(
  key: string,
  response: Response,
  now = Date.now(),
): Promise<void> {
  if (response.status !== 200) return;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/html")) return;
  if (/no-store/iu.test(response.headers.get("cache-control") ?? "")) return;
  const body = await response.clone().text();
  if (pages.size >= MAX_ENTRIES) {
    const oldest = pages.keys().next().value;
    if (oldest !== undefined) pages.delete(oldest);
  }
  pages.set(key, {
    body,
    status: response.status,
    statusText: response.statusText,
    headers: [...response.headers.entries()].filter(
      ([name]) => !UNSAFE_CACHED_HEADERS.has(name.toLowerCase()),
    ),
    expiresAt: now + TTL_MS,
  });
}

/** Test helper: drop every cached page. */
export function clearPublicPageCache(): void {
  pages.clear();
}
