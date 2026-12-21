import {
  productLinksFromHtml,
  productMatchScore,
  readProductPage,
  type ProductPageReading,
} from "@/lib/grants/product-page";
import {
  productResultsFromBrave,
  productResultsFromExa,
  type ProductSearchResult,
} from "@/lib/grants/product-search";
import {
  centsFromPriceText,
  isOldPrice,
  isProductPageUrl,
  matchingSavedPrices,
  monthKey,
  MONTHLY_SEARCH_CAP,
  priceText,
  productKey,
  readLabel,
  type SavedPriceRow,
} from "./price-table";

export type PriceLookupRow = SavedPriceRow & { id?: string; created_at?: string };

export type PriceLookupDb = Pick<import("@supabase/supabase-js").SupabaseClient, "from">;

export type FoundPrice = {
  productName: string;
  storeName: string;
  productUrl: string;
  priceCents: number;
  priceText: string;
  currency: string;
  variant: string;
  checkedOn: string;
  readLabel: string;
  old: boolean;
};

export type PriceLookupStatus =
  "saved" | "found" | "not_found" | "no_key" | "key_refused" | "budget" | "search_failed";

export type PriceLookupResult = {
  status: PriceLookupStatus;
  options: FoundPrice[];
  used?: number;
  cap?: number;
};

export function foundPriceFromRow(row: PriceLookupRow): FoundPrice {
  return {
    productName: row.product_name,
    storeName: row.store_name,
    productUrl: row.product_url,
    priceCents: row.price_cents,
    priceText: priceText(row.price_cents, row.currency),
    currency: row.currency,
    variant: row.variant ?? "",
    checkedOn: row.checked_on,
    readLabel: readLabel(row.checked_on),
    old: isOldPrice(row.checked_on),
  };
}

const BROWSER_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36";

type FetchedPage = { page: ProductPageReading; html: string };

async function pageFor(url: string): Promise<FetchedPage | null> {
  const response = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(10_000),
    headers: {
      "user-agent": BROWSER_UA,
      accept: "text/html,application/xhtml+xml",
      "accept-language": "en-US,en;q=0.9",
    },
  });
  if (!response.ok) return null;
  const type = response.headers.get("content-type") ?? "";
  if (!/text\/html|application\/xhtml/iu.test(type)) return null;
  const html = (await response.text()).slice(0, 2_000_000);
  return { page: readProductPage(response.url || url, html), html };
}

async function safePageFor(url: string): Promise<FetchedPage | null> {
  try {
    return await pageFor(url);
  } catch {
    return null;
  }
}

const GENERIC_LISTING_TITLE =
  /^(?:laptops?|notebooks?|computers?|laptop computers?|laptop deals?|computers? laptops?.*|all laptops?|deals?|shop all|products?|category|collections?)$/iu;

/** One page prints the price of one product, or it is not usable. */
function pagePublishesOneProduct(page: ProductPageReading): boolean {
  if (page.blocked || !page.prices.length) return false;
  // A category page can embed product records for its items. Its generic
  // title or "all products" path means the first amount belongs to a list.
  if (GENERIC_LISTING_TITLE.test(page.title.trim())) return false;
  try {
    if (/\/all-products\//iu.test(new URL(page.url).pathname)) return false;
  } catch {
    return false;
  }
  // A page with many prices and no product record is a list, so its first
  // amount belongs to another product.
  return page.prices.length <= 3 || page.productSchema;
}

function normalizeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return url.split("#")[0] ?? url;
  }
}

async function logSearch(
  client: PriceLookupDb,
  query: string,
  month: string,
  found: boolean,
): Promise<void> {
  await client.from("price_searches").insert({ query: query.slice(0, 200), month, found });
}

type StoreSearchAnswer =
  | { status: "ok"; results: ProductSearchResult[] }
  | { status: "key_refused" }
  | { status: "budget" }
  | { status: "search_failed" };

async function searchBrave(query: string, key: string): Promise<StoreSearchAnswer> {
  try {
    const response = await fetch(
      `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=10&safesearch=moderate`,
      {
        headers: { accept: "application/json", "X-Subscription-Token": key },
        signal: AbortSignal.timeout(12_000),
      },
    );
    if (response.status === 401 || response.status === 403) return { status: "key_refused" };
    if (response.status === 429) return { status: "budget" };
    if (!response.ok) return { status: "search_failed" };
    return { status: "ok", results: productResultsFromBrave(await response.json(), 10) };
  } catch {
    return { status: "search_failed" };
  }
}

async function searchExa(query: string, key: string): Promise<StoreSearchAnswer> {
  try {
    const response = await fetch("https://api.exa.ai/search", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key },
      body: JSON.stringify({ query, numResults: 10, type: "auto" }),
      signal: AbortSignal.timeout(12_000),
    });
    if (response.status === 401 || response.status === 403) return { status: "key_refused" };
    if (!response.ok) return { status: "search_failed" };
    return { status: "ok", results: productResultsFromExa(await response.json(), 10) };
  } catch {
    return { status: "search_failed" };
  }
}

/**
 * Read real prices for an item the founder named. The shared table is read
 * first. When it has fewer than `limit` matches and a search key exists, up to
 * two web searches find store pages and public product pages are read in
 * parallel. Every returned option carries the store, page link, exact price
 * and the date it was read. No estimate is ever returned.
 */
export async function lookupEquipmentPrices(
  client: PriceLookupDb,
  input: { query: string; industry: string; limit?: number },
): Promise<PriceLookupResult> {
  const query = input.query.trim();
  const limit = Math.min(Math.max(Math.trunc(input.limit ?? 3), 1), 4);
  const { data: rows, error } = await client.from("product_prices").select("*").limit(500);
  if (error) throw new Error("The shared price table could not be read just now.");

  const cachedRows = matchingSavedPrices((rows ?? []) as PriceLookupRow[], query, limit);
  const options = cachedRows.map(foundPriceFromRow);
  const seenUrls = new Set(options.map((option) => normalizeUrl(option.productUrl)));
  if (options.length >= limit) return { status: "saved", options };

  const month = monthKey();
  const { count } = await client
    .from("price_searches")
    .select("id", { count: "exact", head: true })
    .eq("month", month);
  const used = typeof count === "number" ? count : 0;
  if (used >= MONTHLY_SEARCH_CAP) {
    return options.length
      ? { status: "saved", options, used, cap: MONTHLY_SEARCH_CAP }
      : { status: "budget", options: [], used, cap: MONTHLY_SEARCH_CAP };
  }

  const braveKey = process.env["BRAVE_SEARCH_API_KEY"]?.trim();
  const exaKey = process.env["EXA_API_KEY"]?.trim();
  if (!braveKey && !exaKey)
    return options.length ? { status: "saved", options } : { status: "no_key", options: [] };

  const words = productKey(query).split("-").filter(Boolean);
  const attempted = new Set<string>();
  const searchLogs: { query: string; found: boolean }[] = [];
  let searchesRun = 0;
  let addedLive = false;
  let latestFailure: "key_refused" | "budget" | "search_failed" | null = null;

  const saveFromPage = async (
    page: ProductPageReading,
    fallbackTitle: string,
  ): Promise<FoundPrice | null> => {
    if (!pagePublishesOneProduct(page)) return null;
    if (productMatchScore({ title: page.title || fallbackTitle, url: page.url }, words) <= 0)
      return null;
    const cents = centsFromPriceText(page.prices[0] ?? "");
    if (!cents) return null;
    const urlKey = normalizeUrl(page.url);
    if (seenUrls.has(urlKey)) return null;
    const row = {
      product_key: productKey(query),
      product_name: page.title || fallbackTitle,
      industry: input.industry,
      store_name: page.store,
      product_url: page.url,
      price_cents: cents,
      currency: "USD",
      variant: "",
      checked_on: new Date().toISOString().slice(0, 10),
    };
    const stored = await client
      .from("product_prices")
      .upsert(row, { onConflict: "product_url" })
      .select("*")
      .single();
    const found = foundPriceFromRow(
      (stored?.data ?? (row as unknown as PriceLookupRow)) as PriceLookupRow,
    );
    seenUrls.add(urlKey);
    options.push(found);
    addedLive = true;
    return found;
  };

  const fetchLinks = async (links: { url: string; title: string }[]) => {
    const fresh: { url: string; title: string }[] = [];
    for (const link of links) {
      const urlKey = normalizeUrl(link.url);
      if (attempted.has(urlKey) || seenUrls.has(urlKey)) continue;
      attempted.add(urlKey);
      fresh.push(link);
      if (fresh.length >= 6) break;
    }
    return Promise.all(fresh.map(async (link) => ({ link, fetched: await safePageFor(link.url) })));
  };

  const readFound = async (
    batch: { link: { url: string; title: string }; fetched: FetchedPage | null }[],
  ) => {
    const ranked = batch
      .filter((item): item is { link: { url: string; title: string }; fetched: FetchedPage } =>
        Boolean(item.fetched),
      )
      .map((item) => ({
        ...item,
        score: productMatchScore(
          { title: item.fetched.page.title || item.link.title, url: item.fetched.page.url },
          words,
        ),
      }))
      .filter((item) => item.score > 0)
      .sort((left, right) => right.score - left.score);
    for (const item of ranked) {
      if (options.length >= limit) break;
      await saveFromPage(item.fetched.page, item.link.title);
    }
  };

  const collectFromCandidates = async (candidates: ProductSearchResult[]) => {
    // Product pages the search engine returned directly.
    const direct = candidates
      .filter((candidate) => isProductPageUrl(candidate.url))
      .slice(0, 6)
      .map((candidate) => ({ url: candidate.url, title: candidate.title }));
    await readFound(await fetchLinks(direct));
    if (options.length >= limit) return;

    // When the search returns a store category page, follow its own product
    // links once. This reaches real product pages without guessing a price.
    const listings = candidates.filter((candidate) => !isProductPageUrl(candidate.url)).slice(0, 4);
    const fetchedListings = await Promise.all(
      listings.map(async (listing) => ({ listing, fetched: await safePageFor(listing.url) })),
    );
    const links: { url: string; title: string }[] = [];
    for (const { listing, fetched } of fetchedListings) {
      if (!fetched || fetched.page.blocked) continue;
      for (const link of productLinksFromHtml(fetched.html, listing.url, words, 5)) {
        const urlKey = normalizeUrl(link);
        if (attempted.has(urlKey) || seenUrls.has(urlKey)) continue;
        if (links.some((item) => normalizeUrl(item.url) === urlKey)) continue;
        links.push({ url: link, title: listing.title });
      }
    }
    await readFound(await fetchLinks(links.slice(0, 8)));
  };

  const searchStores = async (searchQuery: string): Promise<StoreSearchAnswer> => {
    let failure: "key_refused" | "budget" | "search_failed" | null = null;
    let anyOk = false;
    if (braveKey) {
      const brave = await searchBrave(searchQuery, braveKey);
      if (brave.status === "ok") {
        anyOk = true;
        if (brave.results.length || !exaKey) return brave;
      } else {
        failure = brave.status;
      }
    }
    if (exaKey) {
      const exa = await searchExa(searchQuery, exaKey);
      if (exa.status === "ok") return exa;
      failure = exa.status;
    }
    if (anyOk) return { status: "ok", results: [] };
    return { status: failure ?? "search_failed" };
  };

  const queries = [query, `site:officedepot.com ${query}`];
  for (const searchQuery of queries) {
    if (options.length >= limit) break;
    if (used + searchesRun >= MONTHLY_SEARCH_CAP) {
      latestFailure = "budget";
      break;
    }
    const answer = await searchStores(searchQuery);
    if (answer.status !== "ok") {
      latestFailure = answer.status;
      break;
    }
    searchesRun += 1;
    const before = options.length;
    await collectFromCandidates(answer.results);
    searchLogs.push({ query: searchQuery, found: options.length > before });
  }

  for (const entry of searchLogs) {
    await logSearch(client, entry.query, month, entry.found);
  }

  const finalOptions = options.slice(0, limit);
  if (finalOptions.length) {
    return {
      status: addedLive ? "found" : "saved",
      options: finalOptions,
      used: used + searchesRun,
    };
  }
  if (latestFailure === "budget") {
    return { status: "budget", options: [], used, cap: MONTHLY_SEARCH_CAP };
  }
  if (latestFailure === "key_refused") return { status: "key_refused", options: [] };
  if (latestFailure === "search_failed" || searchesRun === 0) {
    return { status: "search_failed", options: [], used };
  }
  return { status: "not_found", options: [], used: used + searchesRun };
}
