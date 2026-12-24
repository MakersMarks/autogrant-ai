import { createFileRoute, notFound, redirect } from "@tanstack/react-router";
import { GrantHubPage } from "@/components/marketing/GrantHubPage";
import type { HubGroup } from "@/lib/grants/public-hubs";
import {
  snapshotCheckedDate,
  snapshotHubFor,
  snapshotHubGroups,
  snapshotIsKnownHub,
  snapshotPublishedHubs,
  snapshotStateHubList,
  snapshotTodayNow,
} from "@/lib/grants/public-directory-snapshot";
import { SITE_IMAGE, SITE_IMAGE_ALT, SITE_NAME, SITE_URL } from "@/lib/seo";

type HubLoaderData = {
  slug: string;
  heading: string;
  description: string;
  intro: string;
  groups: HubGroup[];
  today: string;
  checkedDate: string;
  related: Array<{ href: string; label: string }>;
};

export const Route = createFileRoute("/grants/$slug")({
  // Each hub path is listed in the sitemap by hand, because a parameterized
  // route cannot be expanded from the route tree alone.
  staticData: { sitemap: false },
  loader: async ({ params }): Promise<HubLoaderData> => {
    const today = snapshotTodayNow();
    const hub = snapshotHubFor(params.slug);
    if (!hub) {
      // A real hub with too few open programs goes back to /grants; a slug the
      // site never had stays a 404.
      if (snapshotIsKnownHub(params.slug)) throw redirect({ to: "/grants", statusCode: 302 });
      throw notFound();
    }
    const groups = snapshotHubGroups(hub.slug, today);
    if (!groups || groups.length === 0) throw redirect({ to: "/grants", statusCode: 302 });
    const related = [
      { href: "/grants", label: "All grant pages" },
      ...snapshotPublishedHubs(today)
        .filter((item) => item.slug !== hub.slug)
        .map((item) => ({ href: `/grants/${item.slug}`, label: item.heading })),
      ...snapshotStateHubList().map((state) => ({
        href: `/grants/state/${state.slug}`,
        label: `${state.name} grants`,
      })),
    ];
    return {
      slug: hub.slug,
      heading: hub.heading,
      description: hub.description,
      intro: hub.intro,
      groups,
      today,
      checkedDate: snapshotCheckedDate(),
      related,
    };
  },
  head: ({ loaderData }) => {
    const title = loaderData
      ? `${loaderData.heading} | AutoGrant AI`
      : "Small Business Grants | AutoGrant AI";
    const description =
      loaderData?.description ??
      "Checked small business grants with the funder's own amount, deadline and application page.";
    const path = loaderData ? `/grants/${loaderData.slug}` : "/grants";
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { property: "og:url", content: `${SITE_URL}${path}` },
        { property: "og:site_name", content: SITE_NAME },
        { property: "og:image", content: SITE_IMAGE },
        { property: "og:image:alt", content: SITE_IMAGE_ALT },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: description },
        { name: "twitter:image", content: SITE_IMAGE },
      ],
      links: [{ rel: "canonical", href: path }],
    };
  },
  component: HubRoute,
});

function HubRoute() {
  const data = Route.useLoaderData();
  return (
    <GrantHubPage
      path={`/grants/${data.slug}`}
      heading={data.heading}
      description={data.description}
      intro={data.intro}
      groups={data.groups}
      today={data.today}
      checkedDate={data.checkedDate}
      related={data.related}
    />
  );
}
