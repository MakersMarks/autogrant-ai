import { createRootRoute, createRoute, createRouter } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";
import { publicSiteOrigin, sitemapStaticPaths, sitemapXML } from "@/lib/sitemap";

describe("public sitemap", () => {
  it("includes public static pages but excludes private subtrees and parameterized routes", () => {
    const root = createRootRoute({ staticData: { sitemap: false } });
    const home = createRoute({
      getParentRoute: () => root,
      path: "/",
      staticData: { sitemap: true },
    });
    const about = createRoute({
      getParentRoute: () => root,
      path: "about",
      staticData: { sitemap: true },
    });
    const privateRoute = createRoute({
      getParentRoute: () => root,
      path: "private",
      staticData: { sitemap: "exclude-subtree" },
    });
    const child = createRoute({
      getParentRoute: () => privateRoute,
      path: "files",
      staticData: { sitemap: true },
    });
    const dynamic = createRoute({
      getParentRoute: () => root,
      path: "grant/$id",
      staticData: { sitemap: true },
    });
    const router = createRouter({
      routeTree: root.addChildren([home, about, privateRoute.addChildren([child]), dynamic]),
    });
    expect(sitemapStaticPaths(router)).toEqual(["/", "/about"]);
  });

  it("uses the published origin, deduplicates pages, and omits invented modification dates", () => {
    const xml = sitemapXML("https://autograntai.lovable.app", [
      { path: "/" },
      { path: "/about" },
      { path: "/about" },
    ]);
    expect(xml.match(/<loc>/g)).toHaveLength(2);
    expect(xml).toContain("<loc>https://autograntai.lovable.app/about</loc>");
    expect(xml).not.toContain("lastmod");
    expect(xml).not.toContain("preview");
  });

  it("uses the request origin so every domain publishes its own links", () => {
    expect(publicSiteOrigin("https://www.example.com/sitemap.xml")).toBe("https://www.example.com");
    expect(publicSiteOrigin("http://localhost:3000/sitemap.xml")).toBe("http://localhost:3000");
    expect(
      publicSiteOrigin("https://request.example/sitemap.xml", "https://configured.example/"),
    ).toBe("https://configured.example");
    expect(() => publicSiteOrigin("ftp://example.com/sitemap.xml")).toThrow(
      "The sitemap base URL must be the public site origin",
    );
  });

  it("rejects paths outside the public origin", () => {
    expect(() =>
      sitemapXML("https://autograntai.lovable.app", [{ path: "//another.example/" }]),
    ).toThrow("Invalid sitemap path");
  });
});
