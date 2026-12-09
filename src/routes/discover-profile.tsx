import { createFileRoute } from "@tanstack/react-router";
import { SmartMatchQuiz } from "@/components/autogrant/SmartMatchQuiz";

export const Route = createFileRoute("/discover-profile")({
  staticData: { sitemap: true },
  ssr: false,
  head: () => ({
    meta: [
      { title: "AutoGrant AI — Grant Match Profile" },
      {
        name: "description",
        content:
          "Find funding opportunities suited to your business with AutoGrant AI's grant match profile.",
      },
      { property: "og:title", content: "AutoGrant AI — Grant Match Profile" },
      {
        property: "og:description",
        content:
          "Find funding opportunities suited to your business with AutoGrant AI's grant match profile.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: SmartMatchQuiz,
});
