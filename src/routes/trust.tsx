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
          "What AutoGrant AI indexes, the non-dilutive rule, the data sources, how a draft is grounded and how your data is handled.",
      },
      { property: "og:title", content: "Trust and Facts | AutoGrant AI" },
      {
        property: "og:description",
        content:
          "Non-dilutive grants only. Data from Grants.gov and checked programs. Private Vault. No guessed amounts or deadlines.",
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
