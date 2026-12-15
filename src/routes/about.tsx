import { createFileRoute } from "@tanstack/react-router";
import { AboutPage } from "@/components/marketing/AboutPage";
import { SITE_IMAGE, SITE_IMAGE_ALT, SITE_NAME, SITE_URL } from "@/lib/seo";

export const Route = createFileRoute("/about")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: "About AutoGrant AI | Grant Help for Small Businesses" },
      {
        name: "description",
        content:
          "AutoGrant AI, built by Iowa-based Magonee, helps small businesses find grants they do not repay and prepare ready-to-file applications.",
      },
      { property: "og:title", content: "About AutoGrant AI | Grant Help for Small Businesses" },
      {
        property: "og:description",
        content:
          "Grant search and application help for small businesses. Grants and prizes only, with no loans.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: `${SITE_URL}/about` },
      { property: "og:site_name", content: SITE_NAME },
      { property: "og:image", content: SITE_IMAGE },
      { property: "og:image:alt", content: SITE_IMAGE_ALT },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: SITE_IMAGE },
    ],
    links: [{ rel: "canonical", href: "/about" }],
  }),
  component: AboutPage,
});
