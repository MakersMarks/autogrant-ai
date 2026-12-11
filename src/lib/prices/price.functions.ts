import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  productLinksFromHtml,
  readProductPage,
  type ProductPageReading,
} from "@/lib/grants/product-page";
import { productResultsFromBrave } from "@/lib/grants/product-search";
import {
  bestSavedMatch,
  centsFromPriceText,
  isOldPrice,
  isProductPageUrl,
  monthKey,
  MONTHLY_SEARCH_CAP,
  priceText,
  productKey,
  readLabel,
  type SavedPriceRow,
} from "./price-table";
import { resolveStarterPack, STARTER_PACKS } from "./starter-packs";

/**
 * One shared price table, written by whoever finds the price first.
 *
 * The search happens only when the table has no usable row. Every saved price
 * keeps the store, the page link, the price, the currency, the size the price
 * is for and the date it was read. A row older than thirty days is returned as
 * "old — confirm" rather than searched again, so the free search budget is
 * spent on products no one has priced yet.
 */
type Row = SavedPriceRow & { id: string; created_at?: string };

type Db = {
  from: (table: string) => {
    select: (columns: string, options?: Record<string, unknown>) => any;
    insert: (value: unknown) => any;
    upsert: (value: unknown, options?: Record<string, unknown>) => any;
  };
};

const database = (supabase: unknown): Db => supabase as Db;

const BROWSER_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36";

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

function toFoundPrice(row: Row): FoundPrice {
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

type FetchedPage = { page: ProductPageReading; html: string };

async function pageFor(url: string): Promise<FetchedPage | null> {
  const response = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(12_000),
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
  return { page: readProductPage(url, html), html };
}

/** One page prints the price of one product, or it is not usable. */
function pagePublishesOneProduct(page: ProductPageReading): boolean {
  if (page.blocked || !page.prices.length) return false;
  // A page with many prices and no product record is a list, so its first
  // amount belongs to another product.
  return page.prices.length <= 3 || page.productSchema;
}

async function logSearch(client: Db, query: string, month: string, found: boolean): Promise<void> {
  await client.from("price_searches").insert({ query: query.slice(0, 200), month, found });
}

const findSchema = z.object({
  query: z.string().trim().min(3).max(120),
  industry: z.string().trim().min(2).max(40).default("salon"),
});

export const findEquipmentPrice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => findSchema.parse(input))
  .handler(async ({ data, context }) => {
    // Authentication above is mandatory before privileged shared writes/log access.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const client = database(supabaseAdmin);
    const { data: rows, error } = await client
      .from("product_prices")
      .select("*")
      .eq("industry", data.industry)
      .limit(500);
    if (error) throw new Error("The shared price table could not be read just now.");

    const saved = bestSavedMatch((rows ?? []) as Row[], data.query);
    if (saved) return { status: "saved" as const, price: toFoundPrice(saved) };

    const month = monthKey();
    const { count } = await client
      .from("price_searches")
      .select("id", { count: "exact", head: true })
      .eq("month", month);
    const used = typeof count === "number" ? count : 0;
    if (used >= MONTHLY_SEARCH_CAP) {
      return { status: "budget" as const, used, cap: MONTHLY_SEARCH_CAP };
    }

    const key = process.env["BRAVE_SEARCH_API_KEY"]?.trim();
    if (!key) return { status: "no_key" as const };

    let payload: unknown;
    try {
      const response = await fetch(
        `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(
          `${data.query} buy price`,
        )}&count=6&safesearch=moderate`,
        {
          headers: { accept: "application/json", "X-Subscription-Token": key },
          signal: AbortSignal.timeout(12_000),
        },
      );
      if (response.status === 401 || response.status === 403) {
        return { status: "key_refused" as const };
      }
      if (response.status === 429) {
        return { status: "budget" as const, used: MONTHLY_SEARCH_CAP, cap: MONTHLY_SEARCH_CAP };
      }
      if (!response.ok) throw new Error(`The search answered ${response.status}.`);
      payload = await response.json();
    } catch {
      return { status: "search_failed" as const, used };
    }

    const candidates = productResultsFromBrave(payload, 6);
    const words = productKey(data.query).split("-").filter(Boolean);
    const seen = new Set<string>();

    const saveFrom = async (
      page: ProductPageReading,
      fallbackTitle: string,
    ): Promise<FoundPrice | null> => {
      if (!pagePublishesOneProduct(page)) return null;
      const cents = centsFromPriceText(page.prices[0] ?? "");
      if (!cents) return null;
      const row = {
        product_key: productKey(data.query),
        product_name: page.title || fallbackTitle,
        industry: data.industry,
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
      return toFoundPrice((stored?.data ?? (row as unknown as Row)) as Row);
    };

    const readOne = async (url: string, fallbackTitle: string): Promise<FoundPrice | null> => {
      const key = url.split("#")[0] ?? url;
      if (seen.has(key)) return null;
      seen.add(key);
      let fetched: FetchedPage | null = null;
      try {
        fetched = await pageFor(key);
      } catch {
        fetched = null;
      }
      if (!fetched) return null;
      return saveFrom(fetched.page, fallbackTitle);
    };

    // A single product page first. When the search only answers with the
    // store's category page, that page's own product links are followed once,
    // so a real product page is still reached without guessing a price.
    for (const candidate of candidates) {
      if (!isProductPageUrl(candidate.url)) continue;
      const found = await readOne(candidate.url, candidate.title);
      if (found) {
        await logSearch(client, data.query, month, true);
        return { status: "found" as const, price: found, used: used + 1 };
      }
    }

    for (const listing of candidates.filter((c) => !isProductPageUrl(c.url)).slice(0, 2)) {
      let fetched: FetchedPage | null = null;
      try {
        fetched = await pageFor(listing.url);
      } catch {
        fetched = null;
      }
      if (!fetched || fetched.page.blocked) continue;
      for (const link of productLinksFromHtml(fetched.html, listing.url, words)) {
        const found = await readOne(link, listing.title);
        if (found) {
          await logSearch(client, data.query, month, true);
          return { status: "found" as const, price: found, used: used + 1 };
        }
      }
    }

    await logSearch(client, data.query, month, false);
    return { status: "not_found" as const, used: used + 1 };
  });

const packSchema = z.object({
  industry: z.string().trim().min(2).max(40).default("salon"),
});

export type PackItem = {
  label: string;
  quantity: number;
  price: FoundPrice | null;
};

/**
 * A starter pack is a list of items for one trade. The list comes from
 * `starter_pack_items` when that trade has rows there, and from the code pack
 * (src/lib/prices/starter-packs.ts) otherwise, so every trade has its own
 * pack. Prices are always real saved rows.
 */
export const getStarterPack = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => packSchema.parse(input))
  .handler(async ({ data, context }) => {
    const client = database(context.supabase);
    const { pack } = resolveStarterPack({ industry: data.industry });
    const { data: items, error } = await client
      .from("starter_pack_items")
      .select("*")
      .eq("industry", pack.key)
      .order("sort_order", { ascending: true });
    if (error) throw new Error("The starter pack could not be read just now.");

    const lines = (items ?? []).length
      ? (items as Array<Record<string, unknown>>).map((item) => ({
          key: String(item["item_key"]),
          label: String(item["label"]),
          quantity: Number(item["quantity"] ?? 1) || 1,
        }))
      : pack.lines;
    if (!lines.length) {
      return { industry: pack.key, packLabel: pack.label, items: [] as PackItem[] };
    }

    const keys = lines.map((line) => line.key);
    const { data: prices } = await client
      .from("product_prices")
      .select("*")
      .in("product_key", keys);

    const byKey = new Map<string, Row>();
    for (const row of (prices ?? []) as Row[]) {
      if (!byKey.has(row.product_key)) byKey.set(row.product_key, row);
    }

    const packed: PackItem[] = lines.map((line) => {
      const row = byKey.get(line.key);
      return {
        label: line.label,
        quantity: line.quantity,
        price: row ? toFoundPrice(row) : null,
      };
    });
    return { industry: pack.key, packLabel: pack.label, items: packed };
  });

/** Every pack that exists, for the Budget tab's picker. */
export const getStarterPackIndustries = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const client = database(context.supabase);
    const { data } = await client.from("starter_pack_items").select("industry");
    const stored = ((data ?? []) as Array<{ industry: string }>).map((row) => row.industry);
    const keys = [...new Set([...STARTER_PACKS.map((pack) => pack.key), ...stored])].sort();
    return { industries: keys.length ? keys : ["salon"] };
  });

/** How many searches this month's budget has used. */
export const getSearchBudget = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const client = database(supabaseAdmin);
    const { count } = await client
      .from("price_searches")
      .select("id", { count: "exact", head: true })
      .eq("month", monthKey());
    return { used: typeof count === "number" ? count : 0, cap: MONTHLY_SEARCH_CAP };
  });
