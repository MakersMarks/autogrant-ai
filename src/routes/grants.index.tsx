import { createFileRoute } from "@tanstack/react-router";
import { GrantsIndexPage, type GrantsIndexHub } from "@/components/marketing/GrantsIndexPage";
import { hubListedCount, publishedHubs, stateMapData } from "@/lib/grants/public-hubs";
import { publicDirectorySnapshot } from "@/lib/grants/public-directory-snapshot";
import { SITE_IMAGE, SITE_IMAGE_ALT, SITE_NAME, SITE_URL } from "@/lib/seo";
import { countConfirmedOpen } from "@/lib/grants/opportunity-status";

const TITLE = "Small Business Grants by Trade and State | AutoGrant AI";
const DESCRIPTION =
  "Browse checked small business grants by owner group, by industry and by state. Amounts, deadlines and the funder's own application page on every listing.";

export const Route = createFileRoute("/grants/")({
  staticData: { sitemap: true },
  loader: async () => {
    // Read the frozen build-time snapshot, not a Worker server function, so
    // client navigation never runs on the Worker's 10 ms CPU budget.
    const directory = publicDirectorySnapshot;
    const today = directory.snapshotDate;
    const rows = directory.rows;
    const hubs: GrantsIndexHub[] = publishedHubs(today, rows).map((hub) => ({
      slug: hub.slug,
      heading: hub.heading,
      description: hub.description,
      count: hubListedCount(hub, today, rows),
      kind: hub.kind,
    }));
    return {
      hubs,
      states: stateMapData(today, rows),
      checkedDate: directory.checkedDate,
      snapshotDate: directory.snapshotDate,
      total: countConfirmedOpen(rows),
    };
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
  const { hubs, states, checkedDate, snapshotDate, total } = Route.useLoaderData();
  return (
    <GrantsIndexPage
      hubs={hubs}
      states={states}
      checkedDate={checkedDate}
      snapshotDate={snapshotDate}
      total={total}
    />
  );
}
