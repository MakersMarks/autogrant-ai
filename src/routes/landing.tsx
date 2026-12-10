import { createFileRoute } from "@tanstack/react-router";
import { LandingPage } from "@/components/marketing/LandingPage";
import { SITE_IMAGE, SITE_IMAGE_ALT, SITE_NAME, SITE_URL } from "@/lib/seo";

export const Route = createFileRoute("/landing")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Free Small Business Grant Finder | AutoGrant AI" },
      {
        name: "description",
        content:
          "Find grants for your small business, check eligibility and draft the application. Federal, state and foundation programs. No loans or equity. Free during the beta.",
      },
      { property: "og:title", content: "Free Small Business Grant Finder | AutoGrant AI" },
      {
        property: "og:description",
        content:
          "Find grants that fit and draft the application in one workspace. Non-dilutive funding only.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: SITE_URL },
      { property: "og:site_name", content: SITE_NAME },
      { property: "og:image", content: SITE_IMAGE },
      { property: "og:image:alt", content: SITE_IMAGE_ALT },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: SITE_IMAGE },
    ],
    // The page is the same offer as the home page; one canonical copy is enough.
    links: [{ rel: "canonical", href: "/" }],
  }),
  component: LandingPage,
});
