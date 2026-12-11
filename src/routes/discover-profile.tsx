import { createFileRoute } from "@tanstack/react-router";
import { SmartMatchQuiz } from "@/components/autogrant/SmartMatchQuiz";
import { SITE_IMAGE, SITE_IMAGE_ALT, SITE_NAME, SITE_URL } from "@/lib/seo";

export const Route = createFileRoute("/discover-profile")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: "Grant Match Quiz for Small Businesses | AutoGrant AI" },
      {
        name: "description",
        content:
          "Answer a few questions about your business and see grants that fit. Federal, state and foundation programs. No loans or equity.",
      },
      { property: "og:title", content: "Grant Match Quiz | AutoGrant AI" },
      {
        property: "og:description",
        content:
          "Answer a few questions about your business and see grants that fit.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: `${SITE_URL}/discover-profile` },
      { property: "og:site_name", content: SITE_NAME },
      { property: "og:image", content: SITE_IMAGE },
      { property: "og:image:alt", content: SITE_IMAGE_ALT },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: SITE_IMAGE },
    ],
    links: [{ rel: "canonical", href: "/discover-profile" }],
  }),
  component: SmartMatchQuiz,
});
