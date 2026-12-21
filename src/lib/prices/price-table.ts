/**
 * Shared price rows.
 *
 * A saved price belongs to the product, not to the person who found it: the
 * table is read by every user and written once, so the same chair is not
 * searched twice. A row older than thirty days stays visible and is marked
 * "old — confirm", because hiding a real price is also a lie.
 */

export type SavedPriceRow = {
  id?: string;
  product_key: string;
  product_name: string;
  industry: string;
  store_name: string;
  product_url: string;
  price_cents: number;
  currency: string;
  variant: string;
  checked_on: string;
};

export const PRICE_OLD_AFTER_DAYS = 30;
/** Brave's free plan allows about 2,000 searches a month; keep a margin. */
export const MONTHLY_SEARCH_CAP = 1_900;

/** Words that do not change which product is meant. */
const FILLER = new Set([
  "a",
  "an",
  "and",
  "the",
  "for",
  "with",
  "of",
  "salon",
  "professional",
  "commercial",
  "new",
  "buy",
  "price",
]);

export function productKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, " ")
    .trim()
    .split(/\s+/u)
    .filter((word) => word && !FILLER.has(word))
    .join("-")
    .slice(0, 120);
}

/** "$1,679.10" to cents. Anything without a positive amount is null. */
export function centsFromPriceText(value: string): number | null {
  const cleaned = value.replace(/[^0-9.]/gu, "");
  if (!cleaned) return null;
  const amount = Number(cleaned);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return Math.round(amount * 100);
}

export function priceText(cents: number, currency = "USD"): string {
  const amount = cents / 100;
  const text = amount.toLocaleString("en-US", {
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return currency === "USD" ? `$${text}` : `${text} ${currency}`;
}

export function daysSince(checkedOn: string, today = new Date()): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(checkedOn);
  if (!match) return null;
  const read = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const now = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  return Math.round((now - read) / 86_400_000);
}

export function isOldPrice(checkedOn: string, today = new Date()): boolean {
  const days = daysSince(checkedOn, today);
  return days === null || days > PRICE_OLD_AFTER_DAYS;
}

/** "Read Dec 9, 2026" or "Read Dec 9, 2026 · old — confirm". */
export function readLabel(checkedOn: string, today = new Date()): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(checkedOn);
  if (!match) return "Read date not stated";
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0);
  const text = `Read ${date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })}`;
  return isOldPrice(checkedOn, today) ? `${text} · old — confirm` : text;
}

function tokens(key: string): string[] {
  return key.split("-").filter(Boolean);
}

/** A plural is the same product: "chairs" and "chair" must match. */
function normalizeToken(token: string): string {
  return token.length > 3 && token.endsWith("s") ? token.slice(0, -1) : token;
}

/**
 * Every saved row that matches the words the founder used, best first.
 * Every word of the query must name the saved product, so "salon styling
 * chair" finds "styling-chair", while "pedicure chair" and "hydraulic styling
 * chair" do not: those are different products with their own price, and
 * reusing the styling chair's number would put the wrong price in a budget.
 */
export function matchingSavedPrices<T extends SavedPriceRow>(
  rows: readonly T[],
  query: string,
  limit = 3,
): T[] {
  const wanted = new Set(tokens(productKey(query)).map(normalizeToken));
  if (wanted.size === 0) return [];
  const scored: { row: T; score: number; index: number }[] = [];
  for (const [index, row] of rows.entries()) {
    const available = new Set(
      tokens(`${row.product_key}-${productKey(row.product_name)}`).map(normalizeToken),
    );
    const covered = [...wanted].filter((token) => available.has(token)).length;
    if (covered < wanted.size) continue;
    // Fewer extra words means a closer match: "chair" beats "salon-chair".
    scored.push({ row, score: wanted.size / Math.max(available.size, 1), index });
  }
  scored.sort((left, right) => right.score - left.score || left.index - right.index);
  const matches: T[] = [];
  const seenUrls = new Set<string>();
  for (const entry of scored) {
    const url = entry.row.product_url.trim();
    if (seenUrls.has(url)) continue;
    seenUrls.add(url);
    matches.push(entry.row);
    if (matches.length >= Math.max(limit, 1)) break;
  }
  return matches;
}

/** The single saved row that best matches the words the founder used. */
export function bestSavedMatch<T extends SavedPriceRow>(
  rows: readonly T[],
  query: string,
): T | null {
  return matchingSavedPrices(rows, query, 1)[0] ?? null;
}

/** The month key used to count searches, e.g. "2026-12". */
export function monthKey(today = new Date()): string {
  return `${today.getUTCFullYear()}-${String(today.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * The pack total is the sum of the saved page prices times quantity. It is not
 * an estimate: each number behind it came from a store page.
 */
export function packTotalText(
  items: ReadonlyArray<{ quantity: number; priceCents: number | null }>,
): string {
  const cents = items.reduce((sum, item) => sum + (item.priceCents ?? 0) * (item.quantity || 1), 0);
  return `$${(cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * A price belongs to one product page. A category list, brand page or search
 * result prints several products' prices, so its first amount is not the price
 * of the item someone asked for and must never be saved under that name.
 */
const LISTING_PATH =
  /\/(?:category|categories|collections?|product-category|search|catalogsearch|brands?|blogs?)\b/iu;

export function isProductPageUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    if (parsed.searchParams.has("s")) return false;
    if (LISTING_PATH.test(parsed.pathname)) return false;
    return (
      /\/(?:product|products|p|ip|dp|gp\/product)\//iu.test(parsed.pathname) ||
      /\/shop\/buy-[^/]+\//iu.test(parsed.pathname) ||
      /\.html?$/iu.test(parsed.pathname) ||
      /\.p$/iu.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}
