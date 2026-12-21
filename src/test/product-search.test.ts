import { describe, expect, it } from "vitest";
import { productResultsFromBrave, productResultsFromExa } from "@/lib/grants/product-search";

describe("store search results", () => {
  it("keeps the store pages with their host", () => {
    const results = productResultsFromBrave({
      web: {
        results: [
          {
            title: "Lunet Salon Styling Chair",
            url: "https://www.minervabeauty.com/product/lunet-salon-styling-chair/",
            description: "Salon styling chair.",
          },
        ],
      },
    });
    expect(results).toEqual([
      {
        title: "Lunet Salon Styling Chair",
        url: "https://www.minervabeauty.com/product/lunet-salon-styling-chair/",
        description: "Salon styling chair.",
        host: "minervabeauty.com",
      },
    ]);
  });

  it("drops social posts, videos and non-HTTPS links", () => {
    const results = productResultsFromBrave({
      web: {
        results: [
          { title: "A Pinterest pin", url: "https://www.pinterest.com/pin/1" },
          { title: "A video", url: "https://www.youtube.com/watch?v=1" },
          { title: "Not secure", url: "http://example.com/chair" },
          { title: "Sally Beauty dryer", url: "https://www.sallybeauty.com/dryer" },
        ],
      },
    });
    expect(results.map((result) => result.host)).toEqual(["sallybeauty.com"]);
  });

  it("keeps one entry per link and stops at six", () => {
    const many = Array.from({ length: 9 }, (_, index) => ({
      title: `Chair ${index}`,
      url: `https://store${index}.example/chair`,
    }));
    const results = productResultsFromBrave({ web: { results: [...many, many[0]!] } });
    expect(results).toHaveLength(6);
    expect(new Set(results.map((result) => result.url)).size).toBe(6);
  });

  it("returns nothing for a payload without results", () => {
    expect(productResultsFromBrave(null)).toEqual([]);
    expect(productResultsFromBrave({ web: {} })).toEqual([]);
  });

  it("maps Exa results to the same store pages", () => {
    const results = productResultsFromExa({
      results: [
        {
          title: "Apple Mac mini M4",
          url: "https://www.apple.com/shop/buy-mac/mac-mini",
          text: "Mac mini with M4 chip.",
        },
        { title: "A video", url: "https://www.youtube.com/watch?v=1" },
      ],
    });
    expect(results).toEqual([
      {
        title: "Apple Mac mini M4",
        url: "https://www.apple.com/shop/buy-mac/mac-mini",
        description: "Mac mini with M4 chip.",
        host: "apple.com",
      },
    ]);
  });
});
