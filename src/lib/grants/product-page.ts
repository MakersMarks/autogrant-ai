/**
 * Read a real product page the founder supplies, so a budget line can cite a
 * price that exists on the web instead of a guessed one.
 *
 * This module only reads what the page itself publishes: its title and the
 * money amounts in its markup. It never invents a price, never searches for a
 * cheaper store, and never claims the price is current after the read date.
 * Stores that block automated reads (Amazon, Walmart) return a blocked page;
 * the studio then asks the founder to type the price she sees, with the store.
 */

export type ProductPageReading = {
  url: string;
  /** Host without "www.", used as the vendor name until the founder edits it. */
  store: string;
  title: string;
  /** Distinct money amounts as printed, in page order. */
  prices: string[];
  /** The page carries a product structured-data record, so it is one product. */
  productSchema: boolean;
  blocked: boolean;
};

/** Only a bot wall's own words. A cookie banner or a "403" in a script is not one. */
const BLOCKED_TITLE =
  /something went wrong|robot check|are you a robot|captcha|access denied|you have been blocked|verify (?:that )?you are (?:a )?human|unusual traffic|request blocked/iu;
const BLOCKED_BODY =
  /are you a robot|px-captcha|captcha-delivery|cf-chl|unusual traffic|verify (?:that )?you are (?:a )?human|you have been blocked|enable javascript and cookies to continue/iu;

/** Currency amount as a reviewer reads it, without a trailing ".00". */
function formatPrice(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return `$${rounded.toLocaleString("en-US", {
    minimumFractionDigits: rounded % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function priceNumber(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[^0-9.]/gu, "");
  if (!cleaned) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function decodeEntities(value: string) {
  return value
    .replace(/&nbsp;/giu, " ")
    .replace(/&amp;/giu, "&")
    .replace(/&lt;/giu, "<")
    .replace(/&gt;/giu, ">")
    .replace(/&quot;/giu, '"')
    .replace(/&#(?:39|x27|8217);/giu, "'");
}

/**
 * The links a founder pastes, in order, without duplicates. Only public HTTPS
 * links are kept; anything else is ignored rather than guessed at.
 */
export function parseProductLinks(text: string, limit = 6): string[] {
  const urls = new Set<string>();
  for (const token of text.split(/[\s,]+/u)) {
    const value = token.trim();
    if (!/^https:\/\/[^\s]+$/iu.test(value)) continue;
    urls.add(value);
    if (urls.size >= limit) break;
  }
  return [...urls];
}

export function storeLabelFromUrl(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host.replace(/^www\./u, "");
  } catch {
    return "";
  }
}

export function pageTitleFromHtml(html: string): string {
  const og = /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']{1,300})["']/iu.exec(html);
  if (og?.[1]) return decodeEntities(og[1]).replace(/\s+/gu, " ").trim();
  const title = /<title[^>]*>([\s\S]{1,300}?)<\/title>/iu.exec(html);
  if (title?.[1]) return decodeEntities(title[1]).replace(/\s+/gu, " ").trim();
  const heading = /<h1[^>]*>([\s\S]{1,300}?)<\/h1>/iu.exec(html);
  if (heading?.[1]) {
    return decodeEntities(heading[1].replace(/<[^>]+>/gu, " "))
      .replace(/\s+/gu, " ")
      .trim();
  }
  return "";
}

function collectOfferPrices(node: unknown, out: number[], depth = 0) {
  if (depth > 8 || node === null || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) collectOfferPrices(item, out, depth + 1);
    return;
  }
  const record = node as Record<string, unknown>;
  for (const key of ["price", "lowPrice"]) {
    const raw = record[key];
    const value = typeof raw === "number" ? raw : priceNumber(typeof raw === "string" ? raw : null);
    if (value !== null && Number.isFinite(value) && value > 0) out.push(value);
  }
  for (const value of Object.values(record)) {
    if (value && typeof value === "object") collectOfferPrices(value, out, depth + 1);
  }
}

/**
 * The price the page publishes as product data for search engines: JSON-LD
 * offers, product price meta tags, or an `itemprop="price"` element. Each of
 * these describes the item, unlike a stray "$" in a payment widget or script,
 * which is why raw money amounts from the markup are never used.
 */
export function pricesFromHtml(html: string, limit = 8): string[] {
  const values: number[] = [];

  // The product meta tag is the canonical price, so it is listed first.
  for (const tag of html.matchAll(/<meta\b[^>]*>/giu)) {
    const text = tag[0];
    const key = /(?:property|itemprop|name)=["']([^"']+)["']/iu.exec(text)?.[1]?.toLowerCase();
    if (key !== "product:price:amount" && key !== "og:price:amount" && key !== "price") continue;
    const value = priceNumber(/content=["']([^"']+)["']/iu.exec(text)?.[1]);
    if (value !== null) values.push(value);
  }

  for (const match of html.matchAll(
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/giu,
  )) {
    const payload = match[1]?.trim();
    if (!payload) continue;
    try {
      collectOfferPrices(JSON.parse(payload), values);
    } catch {
      // A malformed block is skipped; the meta tag above already carried it.
    }
  }

  for (const match of html.matchAll(/<[^>]+itemprop=["']price["'][^>]*>([^<]{0,24})/giu)) {
    const value = priceNumber(match[1]);
    if (value !== null) values.push(value);
  }

  const found = new Set<string>();
  for (const value of values) {
    found.add(formatPrice(value));
    if (found.size >= limit) break;
  }
  return [...found];
}

export function readProductPage(url: string, html: string): ProductPageReading {
  const title = pageTitleFromHtml(html);
  const blocked = BLOCKED_TITLE.test(title) || BLOCKED_BODY.test(html.slice(0, 5_000));
  return {
    url,
    store: storeLabelFromUrl(url),
    title,
    prices: blocked ? [] : pricesFromHtml(html),
    productSchema: /"@type"\s*:\s*"Product"/iu.test(html),
    blocked,
  };
}

/**
 * Product links inside a store page, best first.
 *
 * Search engines usually answer an item name with the store's category page,
 * not one product. The category page does list the products, so its own links
 * are followed one level down. Only same-store links that look like a single
 * product are kept, and a link whose address contains the item's words comes
 * first. Nothing is guessed from a price on the category page itself.
 */
function matchWords(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, " ")
    .trim()
    .split(/\s+/u)
    .filter(Boolean)
    .map((word) => (word.length > 3 && word.endsWith("s") ? word.slice(0, -1) : word));
}

/**
 * Score how well a product page title names the item the founder asked for.
 * Zero means the page is a different item, such as a keyboard accessory on a
 * search for a Mac mini. Higher is a closer name, so the exact product wins
 * over a long title with the words buried in it.
 */
const ACCESSORY_WORD =
  /^(?:mount|mounts|bracket|brackets|case|cases|cover|covers|sleeve|sleeves|bag|bags|keyboard|keyboards|mouse|mice|dock|docks|docking|hub|hubs|adapter|adapters|cable|cables|stand|stands|holder|holders|rack|racks|kit|kits|skin|skins|charger|chargers|filter|filters|replacement|mat|mats|lock|locks|enclosure|enclosures|kvm)$/u;
const INCLUDED_BY = new Set(["with", "and", "plus", "includes", "including"]);

/** True when the title names an add-on for the item, not the item itself. */
function namesAccessory(words: readonly string[], afterIndex: number): boolean {
  for (let index = afterIndex; index < Math.min(words.length, afterIndex + 2); index += 1) {
    const word = words[index] ?? "";
    if (!ACCESSORY_WORD.test(word)) continue;
    const before = words[index - 1] ?? "";
    if (!INCLUDED_BY.has(before)) return true;
  }
  return false;
}

export function productMatchScore(
  page: { title: string; url: string },
  queryWords: readonly string[],
): number {
  const wanted = queryWords.flatMap((word) => matchWords(word));
  if (!wanted.length) return 0;
  let words = matchWords(page.title);
  if (!words.length) {
    try {
      words = matchWords(decodeURIComponent(new URL(page.url).pathname));
    } catch {
      return 0;
    }
  }
  const available = new Set(words);
  if (!wanted.every((word) => available.has(word))) return 0;
  let afterItem = -1;
  if (wanted.length >= 2) {
    const pairStarts = wanted.flatMap((word, index) => {
      const next = wanted[index + 1];
      if (!next) return [];
      const starts: number[] = [];
      words.forEach((item, itemIndex) => {
        if (item === word && words[itemIndex + 1] === next) starts.push(itemIndex);
      });
      return starts;
    });
    // A product title names the item near the front. "Belkin Flip for Mac mini
    // KVM" starts with the accessory maker, so it is not the Mac mini.
    if (!pairStarts.length || Math.min(...pairStarts) > 2) return 0;
    afterItem = Math.min(...pairStarts) + 2;
  } else {
    const found = words.indexOf(wanted[0] ?? "");
    if (found < 0) return 0;
    afterItem = found + 1;
  }
  // "Tryten Mac Mini Security Mount" is a mount, not the computer.
  if (namesAccessory(words, afterItem)) return 0;
  const extra = Math.max(words.length - wanted.length, 0);
  const ratio = wanted.length / (wanted.length + extra);
  const startsWithItem = wanted.every((word, index) => words[index] === word);
  return ratio + (startsWithItem ? 0.4 : 0);
}

export function productLinksFromHtml(
  html: string,
  baseUrl: string,
  words: readonly string[],
  limit = 3,
): string[] {
  const wanted = words.map((word) => word.toLowerCase()).filter(Boolean);
  const scored = new Map<string, number>();
  for (const match of html.matchAll(
    /<a\b[^>]*href=["']([^"']{2,500})["'][^>]*>([\s\S]{0,200}?)<\/a>/giu,
  )) {
    let resolved: URL;
    try {
      resolved = new URL(decodeEntities(match[1] ?? ""), baseUrl);
    } catch {
      continue;
    }
    if (resolved.protocol !== "https:" && resolved.protocol !== "http:") continue;
    if (resolved.hostname !== new URL(baseUrl).hostname) continue;
    const path = resolved.pathname;
    const looksLikeProduct =
      /\/(?:product|products|p|ip|dp|gp\/product)\//iu.test(path) ||
      /\.html?$/iu.test(path) ||
      /\.p$/iu.test(path);
    if (!looksLikeProduct) continue;
    const text = `${path} ${match[2] ?? ""}`.toLowerCase();
    const hits = wanted.filter((word) => word.length > 2 && text.includes(word)).length;
    if (hits === 0) continue;
    const key = `${resolved.origin}${path}`;
    scored.set(key, Math.max(scored.get(key) ?? 0, hits));
  }
  return [...scored.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([url]) => url)
    .slice(0, limit);
}
