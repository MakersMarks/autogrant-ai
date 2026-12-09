import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { isOldPrice, priceText, readLabel } from "./price-table";

/**
 * The starter pack for a visitor who has no account.
 *
 * A founder needs to see that a real price is real before making an account,
 * so this reads the same `starter_pack_items` and `product_prices` rows the
 * signed-in Budget tab uses, through the server-only client. It returns only
 * shop facts: no user, profile or draft data. When the read fails it returns
 * an empty pack with a plain reason, never an estimated number.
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
  industry: z.string().trim().min(2).max(40).default("salon"),
});

export const getPublicStarterPack = createServerFn({ method: "POST" })
  .inputValidator((input) => schema.parse(input ?? {}))
  .handler(async ({ data }) => {
    const empty = { industry: data.industry, items: [] as PublicPackItem[], reason: "" };
    let client: { from: (table: string) => any };
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      client = supabaseAdmin as unknown as typeof client;
    } catch {
      return { ...empty, reason: "The price table is not reachable just now." };
    }

    const { data: items, error } = await client
      .from("starter_pack_items")
      .select("*")
      .eq("industry", data.industry)
      .order("sort_order", { ascending: true });
    if (error) return { ...empty, reason: "The price table could not be read just now." };
    if (!items?.length) return empty;

    const keys = (items as Array<{ item_key: string }>).map((item) => item.item_key);
    const { data: prices } = await client
      .from("product_prices")
      .select("*")
      .in("product_key", keys)
      .eq("industry", data.industry);
    const byKey = new Map<string, Row>();
    for (const row of (prices ?? []) as Row[]) byKey.set(row.product_key, row);

    const packed: PublicPackItem[] = (items as Array<Record<string, unknown>>).map((item) => {
      const row = byKey.get(String(item["item_key"]));
      return {
        label: String(item["label"]),
        quantity: Number(item["quantity"] ?? 1) || 1,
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
    return { industry: data.industry, items: packed, reason: "" };
  });
