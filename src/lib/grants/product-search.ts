/**
 * Find store pages for an item the founder named, when a search key is set.
 *
 * The search only returns pages: title, link and the engine's own description.
 * It never returns a price, because a search snippet is not a price. The founder
 * chooses a result, and the existing page reader takes the price the page
 * publishes. Without a key the studio says so and asks for a link instead.
 */

export type ProductSearchResult = {
  title: string;
  url: string;
  description: string;
  /** Host without "www.", so the founder can see the store at a glance. */
  host: string;
};

/** Hosts that never sell an item: social posts, videos, forums, image sites. */
const NOISE_HOST =
  /(?:^|\.)(?:pinterest|youtube|youtu\.be|facebook|instagram|tiktok|x\.com|twitter|reddit|quora|linkedin|wikipedia|wikimedia|ebay\.com\.au)\.[a-z.]+$|(?:^|\.)wikipedia\.org$/iu;

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./u, "");
  } catch {
    return "";
  }
}

/** Map search-engine rows to the store pages the founder can open. */
function productResultsFromRows(results: unknown[], limit: number): ProductSearchResult[] {
  const found = new Map<string, ProductSearchResult>();
  for (const item of results) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const url = typeof record["url"] === "string" ? record["url"].trim() : "";
    const title = typeof record["title"] === "string" ? record["title"].trim() : "";
    if (!/^https:\/\//iu.test(url) || !title) continue;
    const host = hostOf(url);
    if (!host || NOISE_HOST.test(host) || found.has(url)) continue;
    const rawDescription = record["description"] ?? record["text"] ?? record["snippet"];
    const description =
      typeof rawDescription === "string" ? rawDescription.trim().slice(0, 300) : "";
    found.set(url, { title: title.slice(0, 200), url, description, host });
    if (found.size >= limit) break;
  }
  return [...found.values()];
}

/** Map a Brave web-search payload to the store pages the founder can open. */
export function productResultsFromBrave(payload: unknown, limit = 6): ProductSearchResult[] {
  const results =
    payload &&
    typeof payload === "object" &&
    Array.isArray((payload as { web?: { results?: unknown } }).web?.results)
      ? ((payload as { web: { results: unknown[] } }).web.results as unknown[])
      : [];
  return productResultsFromRows(results, limit);
}

/** Map an Exa search payload to the store pages the founder can open. */
export function productResultsFromExa(payload: unknown, limit = 6): ProductSearchResult[] {
  const results =
    payload && typeof payload === "object" && Array.isArray((payload as { results?: unknown }).results)
      ? ((payload as { results: unknown[] }).results as unknown[])
      : [];
  return productResultsFromRows(results, limit);
}
