import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { monthKey, MONTHLY_SEARCH_CAP, type SavedPriceRow } from "./price-table";
import {
  foundPriceFromRow,
  lookupEquipmentPrices,
  type FoundPrice,
  type PriceLookupDb,
} from "./price-lookup.server";
import { resolveStarterPack, STARTER_PACKS } from "./starter-packs";

export type { FoundPrice } from "./price-lookup.server";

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

type Db = Pick<import("@supabase/supabase-js").SupabaseClient, "from">;

const database = (supabase: unknown): Db => supabase as Db;

const findSchema = z.object({
  query: z.string().trim().min(3).max(120),
  industry: z.string().trim().min(2).max(40).default("salon"),
});

export const findEquipmentPrice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => findSchema.parse(input))
  .handler(async ({ data }) => {
    // Authentication above is mandatory before privileged shared writes/log access.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const client = database(supabaseAdmin) as unknown as PriceLookupDb;
    const result = await lookupEquipmentPrices(client, {
      query: data.query,
      industry: data.industry,
      // Return several real store options so the founder can choose the item
      // that fits the project instead of accepting the first price alone.
      limit: 3,
    });
    const options = result.options ?? [];
    const price = options[0];
    if (result.status === "found" && price) {
      return { status: "found" as const, price, options, used: result.used ?? 1 };
    }
    if (price) return { status: "saved" as const, price, options };
    if (result.status === "no_key") return { status: "no_key" as const, options: [] };
    if (result.status === "key_refused")
      return { status: "key_refused" as const, options: [] };
    if (result.status === "budget") {
      return {
        status: "budget" as const,
        options: [],
        used: result.used ?? 0,
        cap: result.cap ?? MONTHLY_SEARCH_CAP,
      };
    }
    if (result.status === "search_failed") {
      return { status: "search_failed" as const, options: [], used: result.used ?? 0 };
    }
    return { status: "not_found" as const, options: [], used: result.used ?? 1 };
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
        price: row ? foundPriceFromRow(row) : null,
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
