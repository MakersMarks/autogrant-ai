import { describe, expect, it } from "vitest";
import {
  pageTitleFromHtml,
  parseProductLinks,
  productLinksFromHtml,
  pricesFromHtml,
  productMatchScore,
  readProductPage,
  storeLabelFromUrl,
} from "@/lib/grants/product-page";

describe("product page reading", () => {
  it("keeps the pasted store links, once each, and stops at six", () => {
    expect(
      parseProductLinks(
        "https://www.minervabeauty.com/chair https://www.minervabeauty.com/chair,\nnot a link https://www.sallybeauty.com/dryer",
      ),
    ).toEqual(["https://www.minervabeauty.com/chair", "https://www.sallybeauty.com/dryer"]);
    expect(
      parseProductLinks(
        Array.from({ length: 9 }, (_, index) => `https://store.example/item-${index}`).join(" "),
      ),
    ).toHaveLength(6);
  });

  it("finds one product page inside a store's category page, best match first", () => {
    const html = `
      <a href="/collections/barber-chairs">All barber chairs</a>
      <a href="/products/knox-gold-barber-chair">Knox Gold Barber Chair</a>
      <a href="https://other-store.example/products/barber-chair">Elsewhere</a>
      <a href="/products/barber-cape">Barber cape</a>
      <a href="/cart">Cart</a>`;
    expect(
      productLinksFromHtml(html, "https://keller4salon.com/collections/barber-chairs", [
        "barber",
        "chair",
      ]),
    ).toEqual([
      "https://keller4salon.com/products/knox-gold-barber-chair",
      "https://keller4salon.com/products/barber-cape",
    ]);
  });

  it("finds common retail product links on a laptop category page", () => {
    const bestBuyHtml = `
      <a href="/site/dell-inspiron-15-laptop/6446604.p?skuId=6446604">Dell Inspiron 15 Laptop</a>
      <a href="/site/computers-pcs/laptop-computers/abcat0502000.c">All laptops</a>`;
    expect(
      productLinksFromHtml(
        bestBuyHtml,
        "https://www.bestbuy.com/site/computers-pcs/laptop-computers/abcat0502000.c",
        ["laptop"],
      ),
    ).toEqual(["https://www.bestbuy.com/site/dell-inspiron-15-laptop/6446604.p"]);
    const walmartHtml = `
      <a href="/ip/HP-15-Laptop/123456789">HP 15 Laptop</a>
      <a href="/cp/computers-laptops-tablets/1089430">All laptops</a>`;
    expect(
      productLinksFromHtml(
        walmartHtml,
        "https://www.walmart.com/cp/computers-laptops-tablets/1089430",
        ["laptop"],
      ),
    ).toEqual(["https://www.walmart.com/ip/HP-15-Laptop/123456789"]);
  });

  it("does not follow a link that names none of the item's words", () => {
    const html = `<a href="/products/hood-dryer">Hood dryer</a>`;
    expect(
      productLinksFromHtml(html, "https://shop.example.com/category/dryers", ["pedicure", "tub"]),
    ).toEqual([]);
  });

  it("scores only pages whose title names the item, never an accessory", () => {
    const words = ["mac", "mini"];
    expect(
      productMatchScore(
        { title: "Buy Mac mini", url: "https://www.apple.com/shop/buy-mac/mac-mini" },
        words,
      ),
    ).toBeGreaterThan(0);
    expect(
      productMatchScore(
        {
          title: "Logitech MX Keys Mini for Mac Keyboard - Office Depot",
          url: "https://www.officedepot.com/a/products/9538752/Logitech-MX-Keys-Mini-for-MAC/",
        },
        words,
      ),
    ).toBe(0);
    expect(
      productMatchScore(
        {
          title: "Belkin Flip for Mac mini KVM audio switch",
          url: "https://www.officedepot.com/a/products/789038/Belkin-Flip-for-Mac-mini-KVM/",
        },
        words,
      ),
    ).toBe(0);
    expect(
      productMatchScore(
        {
          title: "Tryten Mac Mini Security Mount - Office Depot",
          url: "https://www.officedepot.com/a/products/827617/Tryten-Mac-Mini-Security-Mount/",
        },
        words,
      ),
    ).toBe(0);
    expect(
      productMatchScore(
        { title: "Hood Dryer with Stand", url: "https://spasalon.us/dryer" },
        ["hood", "dryer"],
      ),
    ).toBeGreaterThan(0);
    expect(
      productMatchScore(
        {
          title: "Apple Mac mini Desktop Computer with M4 chip",
          url: "https://www.costco.com/p/-/mac-mini-m4/4000225178",
        },
        ["mac", "mini", "m4"],
      ),
    ).toBeGreaterThan(0);
  });

  it("marks a page whose data says it is one product", () => {
    const page = readProductPage(
      "https://shop.example.com/products/chair",
      '<script type="application/ld+json">{"@type":"Product","name":"Chair"}</script><p>$469</p>',
    );
    expect(page.productSchema).toBe(true);
  });

  it("names the store from the link", () => {
    expect(storeLabelFromUrl("https://www.minervabeauty.com/styling-chair")).toBe(
      "minervabeauty.com",
    );
  });

  it("reads the page title, with the social title first", () => {
    expect(
      pageTitleFromHtml(
        '<meta property="og:title" content="Hydraulic Styling Chair" /><title>Shop</title>',
      ),
    ).toBe("Hydraulic Styling Chair");
    expect(pageTitleFromHtml("<title>Hood Dryer &amp; Stand</title>")).toBe("Hood Dryer & Stand");
    expect(pageTitleFromHtml("<h1><span>Salon</span> Chair</h1>")).toBe("Salon Chair");
  });

  it("reads the product price the page publishes, not stray money amounts", () => {
    expect(
      pricesFromHtml(
        '<meta property="product:price:amount" content="469" />' +
          "<p>$9.99 shipping</p><span>$20 off</span><script>var fee = 50;</script>",
      ),
    ).toEqual(["$469"]);
  });

  it("reads offer prices from the product data block, once each", () => {
    expect(
      pricesFromHtml(
        '<script type="application/ld+json">{"@type":"Product","offers":{"@type":"Offer","price":"289.00"}}</script>' +
          '<script type="application/ld+json">{"offers":[{"price":289.00},{"price":"1,150.00"}]}</script>',
      ),
    ).toEqual(["$289", "$1,150"]);
  });

  it("reads an item price element", () => {
    expect(pricesFromHtml('<span itemprop="price" content="129.50">$129.50</span>')).toEqual([
      "$129.50",
    ]);
  });

  it("returns no price for a page that publishes none", () => {
    expect(pricesFromHtml("<title>Blow Dryers</title><p>$100 $200 $500</p>")).toEqual([]);
  });

  it("reports a block page instead of prices", () => {
    const reading = readProductPage(
      "https://www.amazon.com/s?k=blow+dryer",
      "<title>Sorry! Something went wrong!</title><p>$49.99</p>",
    );
    expect(reading.blocked).toBe(true);
    expect(reading.prices).toEqual([]);
    expect(reading.store).toBe("amazon.com");
  });

  it("reads a real page as not blocked, with its store and prices", () => {
    const reading = readProductPage(
      "https://www.minervabeauty.com/chair",
      '<title>Hydraulic Styling Chair</title><meta property="product:price:amount" content="289.00" />',
    );
    expect(reading.blocked).toBe(false);
    expect(reading.title).toBe("Hydraulic Styling Chair");
    expect(reading.prices).toEqual(["$289"]);
  });

  it("does not treat a cookie banner as a bot wall", () => {
    const reading = readProductPage(
      "https://www.minervabeauty.com/chair",
      '<title>Salon Chair</title><div>Enable cookies to continue</div><meta property="product:price:amount" content="289" />',
    );
    expect(reading.blocked).toBe(false);
    expect(reading.prices).toEqual(["$289"]);
  });
});
