import { createFileRoute } from "@tanstack/react-router";
import { TrustPage } from "@/components/marketing/TrustPage";
import { SITE_IMAGE, SITE_IMAGE_ALT, SITE_NAME, SITE_URL } from "@/lib/seo";

export const Route = createFileRoute("/trust")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: "Trust and Facts | AutoGrant AI" },
      {
        name: "description",
        content:
          "What AutoGrant AI lists, the money it leaves out, where the facts come from, and how we protect your data.",
      },
      { property: "og:title", content: "Trust and Facts | AutoGrant AI" },
      {
        property: "og:description",
        content:
          "Grants and prizes only, with no loans. Data from Grants.gov and checked programs. A private Vault. No guessed amounts or deadlines.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: `${SITE_URL}/trust` },
      { property: "og:site_name", content: SITE_NAME },
      { property: "og:image", content: SITE_IMAGE },
      { property: "og:image:alt", content: SITE_IMAGE_ALT },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: SITE_IMAGE },
    ],
    links: [{ rel: "canonical", href: "/trust" }],
  }),
  component: TrustPage,
});
