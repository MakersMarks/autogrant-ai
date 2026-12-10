import { createFileRoute } from "@tanstack/react-router";
import { PricingPage } from "@/components/marketing/PricingPage";
import { SITE_IMAGE, SITE_IMAGE_ALT, SITE_NAME, SITE_URL } from "@/lib/seo";

export const Route = createFileRoute("/pricing")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: "Pricing | Free During the Open Beta — AutoGrant AI" },
      {
        name: "description",
        content:
          "AutoGrant AI is free during the open beta, with no card. The paid plan after the beta has no set price yet; it will be posted here before anything is charged.",
      },
      { property: "og:title", content: "Pricing | Free During the Open Beta — AutoGrant AI" },
      {
        property: "og:description",
        content: "Free during the open beta. Price after the beta to be announced.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: `${SITE_URL}/pricing` },
      { property: "og:site_name", content: SITE_NAME },
      { property: "og:image", content: SITE_IMAGE },
      { property: "og:image:alt", content: SITE_IMAGE_ALT },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: SITE_IMAGE },
    ],
    links: [{ rel: "canonical", href: "/pricing" }],
  }),
  component: PricingPage,
});
