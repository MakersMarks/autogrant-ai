import { createFileRoute, notFound } from "@tanstack/react-router";
import { GrantHubPage } from "@/components/marketing/GrantHubPage";
import {
  hubBySlug,
  hubGroups,
  publishedHubs,
  stateHubs,
  type HubGroup,
} from "@/lib/grants/public-hubs";
import { SITE_IMAGE, SITE_IMAGE_ALT, SITE_NAME, SITE_URL } from "@/lib/seo";

type HubLoaderData = {
  slug: string;
  heading: string;
  description: string;
  intro: string;
  groups: HubGroup[];
  today: string;
};

export const Route = createFileRoute("/grants/$slug")({
  // Each hub path is listed in the sitemap by hand, because a parameterized
  // route cannot be expanded from the route tree alone.
  staticData: { sitemap: false },
  loader: ({ params }): HubLoaderData => {
    const hub = hubBySlug(params.slug);
    const today = new Date().toISOString().slice(0, 10);
    const groups = hub ? hubGroups(hub, today) : [];
    if (!hub || groups.length === 0) throw notFound();
    return {
      slug: hub.slug,
      heading: hub.heading,
      description: hub.description,
      intro: hub.intro,
      groups,
      today,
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
  const siblings = publishedHubs(data.today).filter((hub) => hub.slug !== data.slug);
  const related = [
    { href: "/grants", label: "All grant pages" },
    ...siblings.map((hub) => ({ href: `/grants/${hub.slug}`, label: hub.heading })),
    ...stateHubs(data.today).map((state) => ({
      href: `/grants/state/${state.slug}`,
      label: `${state.name} grants`,
    })),
  ];
  return (
    <GrantHubPage
      path={`/grants/${data.slug}`}
      heading={data.heading}
      description={data.description}
      intro={data.intro}
      groups={data.groups}
      today={data.today}
      related={related}
    />
  );
}
