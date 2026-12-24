import { beforeEach, describe, expect, it } from "vitest";
import {
  cachePublicPage,
  clearPublicPageCache,
  getCachedPublicPage,
  publicPageCacheKey,
} from "@/lib/public-page-cache";

const html = () =>
  new Response("<html><body>grants</body></html>", {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
  });

beforeEach(() => {
  clearPublicPageCache();
});

describe("public grant page cache", () => {
  it("caches only GET requests for the public grant paths", () => {
    const key = (url: string, method = "GET") => publicPageCacheKey(new Request(url, { method }));
    expect(key("https://example.test/grants")).toBe("/grants");
    expect(key("https://example.test/grants/")).toBe("/grants");
    expect(key("https://example.test/grants/microgrants?utm_source=x")).toBe(
      "/grants/microgrants",
    );
    expect(key("https://example.test/grants/state/iowa")).toBe("/grants/state/iowa");
    expect(key("https://example.test/grants", "POST")).toBeNull();
    expect(key("https://example.test/")).toBe("/");
    expect(key("https://example.test/?x=1")).toBeNull();
    expect(key("https://example.test/grants/state")).toBeNull();
    expect(key("https://example.test/grants/a/b")).toBeNull();
    expect(key("https://example.test/trust")).toBe("/trust");
    expect(key("https://example.test/trust/")).toBe("/trust");
    expect(key("https://example.test/about?utm_source=x")).toBe("/about");
    expect(key("https://example.test/privacy")).toBe("/privacy");
    expect(key("https://example.test/terms")).toBe("/terms");
    expect(key("https://example.test/trust/someone")).toBeNull();
    expect(key("https://example.test/admin/analytics")).toBeNull();
    expect(key("https://example.test/discover-profile")).toBeNull();
    expect(key("https://example.test/dashboard")).toBeNull();
  });

  it("returns the cached HTML until it expires", async () => {
    const now = 1_000_000;
    expect(getCachedPublicPage("/grants", now)).toBeNull();
    await cachePublicPage("/grants", html(), now);
    const hit = getCachedPublicPage("/grants", now + 1000);
    expect(hit?.status).toBe(200);
    expect(hit?.headers.get("content-type")).toContain("text/html");
    expect(await hit?.text()).toContain("grants");
    expect(getCachedPublicPage("/grants", now + 5 * 60 * 1000 + 1)).toBeNull();
  });

  it("does not replay cookies or encoded-body headers from a cached page", async () => {
    await cachePublicPage(
      "/grants",
      new Response("<html></html>", {
        status: 200,
        headers: [
          ["content-type", "text/html; charset=utf-8"],
          ["set-cookie", "sid=secret"],
          ["content-length", "13"],
        ],
      }),
      1,
    );
    const hit = getCachedPublicPage("/grants", 2)!;
    expect(hit.headers.get("content-type")).toContain("text/html");
    expect(hit.headers.get("set-cookie")).toBeNull();
    expect(hit.headers.get("content-length")).toBeNull();
  });

  it("does not cache errors, JSON or no-store responses", async () => {
    await cachePublicPage("/grants", new Response("missing", { status: 404 }), 1);
    await cachePublicPage(
      "/grants",
      new Response("{}", { status: 200, headers: { "content-type": "application/json" } }),
      1,
    );
    await cachePublicPage(
      "/grants",
      new Response("<html></html>", {
        status: 200,
        headers: { "content-type": "text/html", "cache-control": "no-store" },
      }),
      1,
    );
    expect(getCachedPublicPage("/grants", 2)).toBeNull();
  });
});
