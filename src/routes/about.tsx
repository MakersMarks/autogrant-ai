import { createFileRoute } from "@tanstack/react-router";
import { AboutPage } from "@/components/marketing/AboutPage";

export const Route = createFileRoute("/about")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: "About AutoGrant AI — Built for small businesses" },
      {
        name: "description",
        content:
          "AutoGrant AI, built by Iowa-based Magonee, helps small businesses find non-dilutive grants and prepare submission-ready applications. Free during open beta.",
      },
      { property: "og:title", content: "About AutoGrant AI — Built for small businesses" },
      {
        property: "og:description",
        content:
          "Grant discovery and proposal preparation for small businesses. Non-dilutive funding only.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AboutPage,
});
