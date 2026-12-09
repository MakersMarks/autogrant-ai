import { createFileRoute } from "@tanstack/react-router";
import { PricingPage } from "@/components/marketing/PricingPage";

export const Route = createFileRoute("/pricing")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: "Pricing — AutoGrant AI is free during the open beta" },
      {
        name: "description",
        content:
          "AutoGrant AI is free during the open beta, with no card. The paid plan after the beta has no set price yet; it will be posted here before anything is charged.",
      },
      { property: "og:title", content: "AutoGrant AI pricing — free during the open beta" },
      {
        property: "og:description",
        content: "Free during the open beta. Price after the beta to be announced.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PricingPage,
});
