import { createFileRoute } from "@tanstack/react-router";
import { LandingPage } from "@/components/marketing/LandingPage";

export const Route = createFileRoute("/landing")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: "AutoGrant AI — The Funding Catalyst" },
      {
        name: "description",
        content:
          "AI-powered grant discovery and proposal generation for small businesses, researchers, and nonprofits. Non-dilutive funding only — no loans, no equity.",
      },
      { property: "og:title", content: "AutoGrant AI — The Funding Catalyst" },
      {
        property: "og:description",
        content:
          "Find grants that fit and draft the application in one workspace. Non-dilutive funding only.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: LandingPage,
});
