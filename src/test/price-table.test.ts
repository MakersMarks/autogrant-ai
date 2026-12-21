import { describe, expect, it } from "vitest";

import {
  bestSavedMatch,
  matchingSavedPrices,
  centsFromPriceText,
  isOldPrice,
  isProductPageUrl,
  monthKey,
  packTotalText,
  priceText,
  productKey,
  readLabel,
  type SavedPriceRow,
} from "@/lib/prices/price-table";

const row = (over: Partial<SavedPriceRow>): SavedPriceRow => ({
  product_key: "styling-chair",
  product_name: "Lunet Salon Styling Chair",
  industry: "salon",
  store_name: "minervabeauty.com",
  product_url: "https://www.minervabeauty.com/product/lunet-salon-styling-chair",
  price_cents: 46900,
  currency: "USD",
  variant: "",
  checked_on: "2026-12-09",
  ...over,
});

describe("product key", () => {
  it("ignores filler words so a founder's phrase finds the saved row", () => {
    expect(productKey("Salon styling chair")).toBe("styling-chair");
    expect(productKey("Professional Hydraulic Styling Chair")).toBe("hydraulic-styling-chair");
    expect(productKey("MacBook Pro")).toBe("macbook-pro");
    expect(productKey("  — ")).toBe("");
  });

  it("matches a saved row when the words overlap enough", () => {
    const rows = [row({}), row({ product_key: "hair-clipper", product_name: "Clipper" })];
    expect(bestSavedMatch(rows, "salon styling chair")?.product_key).toBe("styling-chair");
    expect(bestSavedMatch(rows, "styling chairs")?.product_key).toBe("styling-chair");
    expect(bestSavedMatch(rows, "hair clipper")?.product_key).toBe("hair-clipper");
    expect(bestSavedMatch(rows, "pedicure spa")).toBeNull();
    // A different product with one shared word must not reuse this price.
    expect(bestSavedMatch(rows, "pedicure chair")).toBeNull();
    expect(bestSavedMatch(rows, "hydraulic styling chair")).toBeNull();
  });

  it("returns several distinct saved options for the same item", () => {
    const rows = [
      row({}),
      row({
        product_name: "Deluxe Styling Chair",
        product_url: "https://www.othershop.com/product/deluxe-styling-chair",
      }),
      row({ product_url: "https://www.minervabeauty.com/product/lunet-salon-styling-chair" }),
      row({
        product_key: "hair-clipper",
        product_name: "Clipper",
        product_url: "https://shop.example/clipper",
      }),
    ];
    const matches = matchingSavedPrices(rows, "styling chair", 3);
    expect(matches).toHaveLength(2);
    expect(matches.map((item) => item.product_url)).toEqual([
      "https://www.minervabeauty.com/product/lunet-salon-styling-chair",
      "https://www.othershop.com/product/deluxe-styling-chair",
    ]);
  });
});

describe("price text", () => {
  it("reads a printed price as cents and prints it back", () => {
    expect(centsFromPriceText("$469")).toBe(46900);
    expect(centsFromPriceText("$1,679.10")).toBe(167910);
    expect(centsFromPriceText("free")).toBeNull();
    expect(centsFromPriceText("$0")).toBeNull();
    expect(priceText(46900)).toBe("$469");
    expect(priceText(167910)).toBe("$1,679.10");
    expect(priceText(100000, "USD")).toBe("$1,000");
  });
});

describe("price freshness", () => {
  it("marks a row older than thirty days as old instead of hiding it", () => {
    const today = new Date("2026-12-09T12:00:00Z");
    expect(isOldPrice("2026-12-09", today)).toBe(false);
    expect(isOldPrice("2026-11-10", today)).toBe(false);
    expect(isOldPrice("2026-11-08", today)).toBe(true);
    expect(readLabel("2026-12-09", today)).toContain("Read Dec 9, 2026");
    expect(readLabel("2026-11-08", today)).toContain("old — confirm");
  });

  it("adds saved page prices into a pack total, never into cents-sized dollars", () => {
    expect(
      packTotalText([
        { quantity: 1, priceCents: 46900 },
        { quantity: 2, priceCents: 3600 },
        { quantity: 1, priceCents: null },
      ]),
    ).toBe("$541");
  });

  it("accepts only a single product page, never a list of products", () => {
    expect(
      isProductPageUrl("https://www.minervabeauty.com/product/lunet-salon-styling-chair"),
    ).toBe(true);
    expect(isProductPageUrl("https://shop.example.com/products/barber-chair")).toBe(true);
    expect(
      isProductPageUrl(
        "https://www.minervabeauty.com/category/salon-barber-equipment/salon-hooded-dryers-hair-steamers",
      ),
    ).toBe(false);
    expect(isProductPageUrl("https://shop.example.com/collections/all")).toBe(false);
    expect(isProductPageUrl("https://www.walmart.com/ip/HP-15-Laptop/123456789")).toBe(true);
    expect(isProductPageUrl("https://www.bestbuy.com/site/laptop/6446604.p?skuId=6446604")).toBe(
      true,
    );
    expect(isProductPageUrl("https://www.apple.com/shop/buy-mac/mac-mini")).toBe(true);
    expect(isProductPageUrl("https://shop.example.com/?s=chair")).toBe(false);
    expect(isProductPageUrl("not a url")).toBe(false);
  });

  it("counts by month for the search budget", () => {
    expect(monthKey(new Date("2026-12-09T12:00:00Z"))).toBe("2026-12");
  });
});
