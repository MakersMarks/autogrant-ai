import { afterEach, describe, expect, it, vi } from "vitest";
import { lookupEquipmentPrices, type PriceLookupDb } from "@/lib/prices/price-lookup.server";

function jsonResponse(url: string, body: unknown): Response {
  return {
    ok: true,
    status: 200,
    url,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

function htmlResponse(url: string, html: string): Response {
  return {
    ok: true,
    status: 200,
    url,
    headers: new Headers({ "content-type": "text/html; charset=utf-8" }),
    text: async () => html,
    json: async () => ({}),
  } as unknown as Response;
}

function fakeDb(rows: unknown[] = []) {
  const upserted: unknown[] = [];
  const searches: unknown[] = [];
  const db = {
    from(table: string) {
      if (table === "product_prices") {
        return {
          select: () => ({ limit: async () => ({ data: rows, error: null }) }),
          upsert: (row: unknown) => {
            upserted.push(row);
            return { select: () => ({ single: async () => ({ data: row, error: null }) }) };
          },
        };
      }
      if (table === "price_searches") {
        return {
          select: () => ({ eq: async () => ({ count: 5, error: null }) }),
          insert: async (value: unknown) => {
            searches.push(value);
            return { error: null };
          },
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
  };
  return { db: db as unknown as PriceLookupDb, upserted, searches };
}

function productHtml(title: string, price: string): string {
  return `<title>${title}</title><script type="application/ld+json">{"@type":"Product","name":"${title}","offers":{"@type":"Offer","price":"${price}"}}</script>`;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("equipment price options", () => {
  it("collects several priced products from store category pages", async () => {
    vi.stubEnv("BRAVE_SEARCH_API_KEY", "test-key");
    const pages: Record<string, string> = {
      "https://www.walmart.com/cp/computers-laptops-tablets/1089430":
        '<a href="/ip/HP-15-6-Laptop/123456789">HP 15.6 Laptop</a><a href="/ip/Dell-Inspiron-15-Laptop/987654321">Dell Inspiron 15 Laptop</a>',
      "https://www.bestbuy.com/site/computers-pcs/laptop-computers/abcat0502000.c?id=abcat0502000":
        '<a href="/site/dell-inspiron-15-laptop/6446604.p?skuId=6446604">Dell Inspiron 15 Laptop</a>',
      "https://www.walmart.com/ip/HP-15-6-Laptop/123456789": productHtml(
        "HP 15.6 Laptop",
        "549.00",
      ),
      "https://www.walmart.com/ip/Dell-Inspiron-15-Laptop/987654321": productHtml(
        "Dell Inspiron 15 Laptop",
        "699.99",
      ),
      "https://www.bestbuy.com/site/dell-inspiron-15-laptop/6446604.p": productHtml(
        "Dell Inspiron 15 Laptop",
        "649.99",
      ),
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url.startsWith("https://api.search.brave.com/")) {
          return jsonResponse(url, {
            web: {
              results: [
                {
                  title: "Walmart Laptops",
                  url: "https://www.walmart.com/cp/computers-laptops-tablets/1089430",
                  description: "Laptops",
                },
                {
                  title: "Best Buy Laptops",
                  url: "https://www.bestbuy.com/site/computers-pcs/laptop-computers/abcat0502000.c?id=abcat0502000",
                  description: "Laptops",
                },
              ],
            },
          });
        }
        const html = pages[url];
        if (!html)
          return { ok: false, status: 404, url, headers: new Headers() } as unknown as Response;
        return htmlResponse(url, html);
      }),
    );
    const { db, upserted, searches } = fakeDb();

    const result = await lookupEquipmentPrices(db, {
      query: "laptop",
      industry: "general",
      limit: 3,
    });

    expect(result.status).toBe("found");
    expect(result.options.map((option) => option.priceText)).toEqual([
      "$549",
      "$699.99",
      "$649.99",
    ]);
    expect(result.options.map((option) => option.storeName)).toEqual([
      "walmart.com",
      "walmart.com",
      "bestbuy.com",
    ]);
    expect(result.options[0]?.readLabel).toMatch(/Read /);
    expect(upserted).toHaveLength(3);
    expect(searches).toHaveLength(1);
    expect(searches[0]).toMatchObject({ query: "laptop", found: true });
  });

  it("returns saved priced options without searching again", async () => {
    vi.stubEnv("BRAVE_SEARCH_API_KEY", "test-key");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const rows = [
      {
        product_key: "styling-chair",
        product_name: "Lunet Styling Chair",
        industry: "salon",
        store_name: "minervabeauty.com",
        product_url: "https://www.minervabeauty.com/product/lunet-chair",
        price_cents: 46900,
        currency: "USD",
        variant: "",
        checked_on: "2026-12-09",
      },
      {
        product_key: "styling-chair",
        product_name: "Deluxe Styling Chair",
        industry: "salon",
        store_name: "othershop.com",
        product_url: "https://www.othershop.com/product/deluxe-chair",
        price_cents: 52900,
        currency: "USD",
        variant: "",
        checked_on: "2026-12-09",
      },
    ];
    const { db, upserted, searches } = fakeDb(rows);

    const result = await lookupEquipmentPrices(db, {
      query: "styling chair",
      industry: "salon",
      limit: 2,
    });

    expect(result.status).toBe("saved");
    expect(result.options).toHaveLength(2);
    expect(result.options.map((option) => option.priceText)).toEqual(["$469", "$529"]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(upserted).toHaveLength(0);
    expect(searches).toHaveLength(0);
  });

  it("says when search is off instead of guessing a price", async () => {
    vi.stubEnv("BRAVE_SEARCH_API_KEY", "");
    vi.stubEnv("EXA_API_KEY", "");
    const { db } = fakeDb();

    const result = await lookupEquipmentPrices(db, {
      query: "laptop",
      industry: "general",
      limit: 3,
    });

    expect(result).toEqual({ status: "no_key", options: [] });
  });

  it("falls back to Exa when Brave is not set and rejects accessory pages", async () => {
    vi.stubEnv("BRAVE_SEARCH_API_KEY", "");
    vi.stubEnv("EXA_API_KEY", "exa-key");
    const pages: Record<string, string> = {
      "https://www.apple.com/shop/buy-mac/mac-mini": productHtml("Buy Mac mini", "899.00"),
      "https://www.officedepot.com/a/products/789038/Belkin-Flip-for-Mac-mini-KVM/":
        productHtml("Belkin Flip for Mac mini KVM audio switch", "41.95"),
    };
    const fetchMock = vi.fn(async (input: unknown) => {
      const url = String(input);
      if (url === "https://api.exa.ai/search") {
        return jsonResponse(url, {
          results: [
            {
              title: "Apple Mac mini M4",
              url: "https://www.apple.com/shop/buy-mac/mac-mini",
            },
            {
              title: "Belkin KVM switch",
              url: "https://www.officedepot.com/a/products/789038/Belkin-Flip-for-Mac-mini-KVM/",
            },
          ],
        });
      }
      const html = pages[url];
      if (!html)
        return { ok: false, status: 404, url, headers: new Headers() } as unknown as Response;
      return htmlResponse(url, html);
    });
    vi.stubGlobal("fetch", fetchMock);
    const { db, searches } = fakeDb();

    const result = await lookupEquipmentPrices(db, {
      query: "Mac mini",
      industry: "general",
      limit: 3,
    });

    expect(result.status).toBe("found");
    expect(result.options.map((option) => option.priceText)).toEqual(["$899"]);
    expect(result.options[0]?.storeName).toBe("apple.com");
    expect(searches).toHaveLength(2);
    expect(fetchMock.mock.calls.some(([url]) => String(url) === "https://api.exa.ai/search")).toBe(
      true,
    );
  });
});
