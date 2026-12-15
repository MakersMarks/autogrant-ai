import { createFileRoute, notFound } from "@tanstack/react-router";
import { GrantHubPage } from "@/components/marketing/GrantHubPage";
import {
  stateHubFor,
  stateHubGroups,
  stateHubs,
  type HubGroup,
} from "@/lib/grants/public-hubs";
import { SITE_IMAGE, SITE_IMAGE_ALT, SITE_NAME, SITE_URL } from "@/lib/seo";

type StateLoaderData = {
  slug: string;
  code: string;
  name: string;
  groups: HubGroup[];
  today: string;
};

export const Route = createFileRoute("/grants/state/$code")({
  staticData: { sitemap: false },
  loader: ({ params }): StateLoaderData => {
    const state = stateHubFor(params.code);
    if (!state) throw notFound();
    const today = new Date().toISOString().slice(0, 10);
    const groups = stateHubGroups(state.code, today);
    if (groups.length === 0) throw notFound();
    return { slug: params.code, code: state.code, name: state.name, groups, today };
  },
  head: ({ loaderData }) => {
    const name = loaderData?.name ?? "Your state";
    const title = `${name} Small Business Grants | AutoGrant AI`;
    const description = loaderData
      ? `Checked ${name} small business grants and the national programs open to a business in ${name}, with the funder's own amount and deadline.`
      : "Checked small business grants by state, with the funder's own amount and deadline.";
    const path = loaderData ? `/grants/state/${loaderData.slug}` : "/grants";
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
  component: StateRoute,
});

function StateRoute() {
  const data = Route.useLoaderData();
  const others = stateHubs(data.today).filter((state) => state.code !== data.code);
  const heading = `${data.name} Small Business Grants`;
  return (
    <GrantHubPage
      path={`/grants/state/${data.slug}`}
      heading={heading}
      description={`Checked ${data.name} small business grants and the national programs open to a business in ${data.name}, with the funder's own amount and deadline.`}
      intro={`The first list holds every checked program that names ${data.name} as the place the business must be. The second list holds the national programs open to a business in ${data.name}. Each row shows the amount, the deadline and the funder's own page.`}
      groups={data.groups}
      today={data.today}
      related={[
        { href: "/grants", label: "All grant pages" },
        ...others.map((state) => ({
          href: `/grants/state/${state.slug}`,
          label: `${state.name} grants`,
        })),
      ]}
    />
  );
}
