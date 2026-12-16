import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { isOldPrice, priceText, readLabel } from "./price-table";
import { resolveStarterPack } from "./starter-packs";

/**
 * The starter pack for a visitor who has no account.
 *
 * A founder needs to see that a real price is real before making an account,
 * so this reads the same `starter_pack_items` and `product_prices` rows the
 * signed-in Budget tab uses, through the server-only client. It returns only
 * shop facts: no user, profile or draft data. A trade with no table rows uses
 * its code pack (src/lib/prices/starter-packs.ts), so every trade has its own
 * item list. A line with no saved price says so; nothing is estimated.
 */
export type PublicPackPrice = {
  productName: string;
  storeName: string;
  productUrl: string;
  priceText: string;
  priceCents: number;
  currency: string;
  variant: string;
  checkedOn: string;
  readLabel: string;
  old: boolean;
};

export type PublicPackItem = {
  label: string;
  quantity: number;
  price: PublicPackPrice | null;
};

export type PublicStarterPack = {
  industry: string;
  packLabel: string;
  /** True when a named trade's pack was used. */
  matched: boolean;
  items: PublicPackItem[];
  /** Lines that carry a saved store price. */
  priced: number;
  reason: string;
};

type Row = {
  product_key: string;
  product_name: string;
  store_name: string;
  product_url: string;
  price_cents: number;
  currency: string;
  variant: string | null;
  checked_on: string;
};

const schema = z.object({
  business: z.string().trim().max(40).optional(),
  words: z.string().trim().max(80).optional(),
  industry: z.string().trim().max(40).optional(),
});

export const getPublicStarterPack = createServerFn({ method: "POST" })
  .inputValidator((input) => schema.parse(input ?? {}))
  .handler(async ({ data }): Promise<PublicStarterPack> => {
    const { pack, matched } = resolveStarterPack(data);
    const empty: PublicStarterPack = {
      industry: pack.key,
      packLabel: pack.label,
      matched,
      items: [],
      priced: 0,
      reason: "",
    };
    let client: Pick<import("@supabase/supabase-js").SupabaseClient, "from">;
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      client = supabaseAdmin as unknown as typeof client;
    } catch {
      return { ...empty, reason: "The price table is not reachable just now." };
    }

    // A hand-checked row in starter_pack_items wins over the code pack.
    const { data: stored, error } = await client
      .from("starter_pack_items")
      .select("*")
      .eq("industry", pack.key)
      .order("sort_order", { ascending: true });
    if (error) return { ...empty, reason: "The price table could not be read just now." };

    const lines = (stored ?? []).length
      ? (stored as Array<Record<string, unknown>>).map((item) => ({
          key: String(item["item_key"]),
          label: String(item["label"]),
          quantity: Number(item["quantity"] ?? 1) || 1,
        }))
      : pack.lines;
    if (!lines.length) return empty;

    const keys = lines.map((line) => line.key);
    // The same product key is the same product, so a price read for another
    // trade's pack still prices this line.
    const { data: prices } = await client
      .from("product_prices")
      .select("*")
      .in("product_key", keys);
    const byKey = new Map<string, Row>();
    for (const row of (prices ?? []) as Row[]) {
      if (!byKey.has(row.product_key)) byKey.set(row.product_key, row);
    }

    const packed: PublicPackItem[] = lines.map((line) => {
      const row = byKey.get(line.key);
      return {
        label: line.label,
        quantity: line.quantity,
        price: row
          ? {
              productName: row.product_name,
              storeName: row.store_name,
              productUrl: row.product_url,
              priceText: priceText(row.price_cents, row.currency),
              priceCents: row.price_cents,
              currency: row.currency,
              variant: row.variant ?? "",
              checkedOn: row.checked_on,
              readLabel: readLabel(row.checked_on),
              old: isOldPrice(row.checked_on),
            }
          : null,
      };
    });
    return {
      industry: pack.key,
      packLabel: pack.label,
      matched,
      items: packed,
      priced: packed.filter((item) => item.price).length,
      reason: "",
    };
  });
