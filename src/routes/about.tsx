import { createFileRoute } from "@tanstack/react-router";
import { AboutPage } from "@/components/marketing/AboutPage";

export const Route = createFileRoute("/about")({
  head: () => ({
    meta: [
      { title: "About AutoGrant AI — Grants, not guesswork" },
      {
        name: "description",
        content:
          "Why AutoGrant AI exists: grant discovery and proposal drafting for small businesses, researchers, and nonprofits. Non-dilutive funding only — no loans, no equity, no guarantees.",
      },
      { property: "og:title", content: "About AutoGrant AI — Grants, not guesswork" },
      {
        property: "og:description",
        content:
          "A grant workspace built for the people doing the work. Non-dilutive funding only.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AboutPage,
});
