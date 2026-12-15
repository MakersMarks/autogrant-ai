import { createFileRoute } from "@tanstack/react-router";
import { GrantsIndexPage, type GrantsIndexHub } from "@/components/marketing/GrantsIndexPage";
import { hubLeadRows, publishedHubs, stateHubs } from "@/lib/grants/public-hubs";
import { SITE_IMAGE, SITE_IMAGE_ALT, SITE_NAME, SITE_URL } from "@/lib/seo";

const TITLE = "Small Business Grants by Owner, Trade and State | AutoGrant AI";
const DESCRIPTION =
  "Browse checked small business grants by owner group, by industry and by state. Amounts, deadlines and the funder's own application page on every listing.";

export const Route = createFileRoute("/grants/")({
  staticData: { sitemap: true },
  loader: () => {
    const today = new Date().toISOString().slice(0, 10);
    const hubs: GrantsIndexHub[] = publishedHubs(today).map((hub) => ({
      slug: hub.slug,
      heading: hub.heading,
      description: hub.description,
      count: hubLeadRows(hub, today).length,
      kind: hub.kind,
    }));
    return { today, hubs, states: stateHubs(today) };
  },
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { property: "og:url", content: `${SITE_URL}/grants` },
      { property: "og:site_name", content: SITE_NAME },
      { property: "og:image", content: SITE_IMAGE },
      { property: "og:image:alt", content: SITE_IMAGE_ALT },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: TITLE },
      { name: "twitter:description", content: DESCRIPTION },
      { name: "twitter:image", content: SITE_IMAGE },
    ],
    links: [{ rel: "canonical", href: "/grants" }],
  }),
  component: GrantsIndexRoute,
});

function GrantsIndexRoute() {
  const { today, hubs, states } = Route.useLoaderData();
  return (
    <GrantsIndexPage today={today} hubs={hubs} states={states} />
  );
}
