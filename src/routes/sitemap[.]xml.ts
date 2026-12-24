import { createFileRoute } from "@tanstack/react-router";
import { getRouterInstance } from "@tanstack/react-start";
import { publicSiteOrigin, sitemapStaticPaths, sitemapXML, type SitemapEntry } from "@/lib/sitemap";
import { snapshotHubPaths } from "@/lib/grants/public-directory-snapshot";

export const Route = createFileRoute("/sitemap.xml")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: async ({ request }) => {
        let BASE_URL: string;
        try {
          BASE_URL = publicSiteOrigin(request.url, process.env["SITE_URL"]);
        } catch {
          return new Response("Sitemap domain not configured", {
            status: 503,
            headers: { "Cache-Control": "no-store" },
          });
        }
        const router = await getRouterInstance();
        const staticPaths = sitemapStaticPaths(router);
        // The grant hubs use one route with a parameter, so the route tree
        // cannot expand them. Their real paths come from the prebuilt directory
        // snapshot, and a hub with nothing to show is not listed.
        const known = new Set(staticPaths.map((path) => path.replace(/\/+$/u, "") || "/"));
        const hubPaths = snapshotHubPaths().filter(
          (path) => !known.has(path.replace(/\/+$/u, "") || "/"),
        );
        const entries: SitemapEntry[] = [...staticPaths, ...hubPaths].map((path) => ({ path }));
        if (entries.length === 0) {
          return new Response(
            'No pages are included in this sitemap. Check route decisions and ancestor exclusions. Setting "exclude-subtree" on the root excludes the entire site.',
            { status: 404, headers: { "Cache-Control": "no-store" } },
          );
        }
        // Keep the sitemap out of edge caches. A cached copy from a deploy
        // window can outlive the deploy and show Google an error page for an
        // hour, which looks like a broken sitemap even after the site is fixed.
        return new Response(sitemapXML(BASE_URL, entries), {
          headers: { "Content-Type": "application/xml", "Cache-Control": "no-store" },
        });
      },
    },
  },
});
