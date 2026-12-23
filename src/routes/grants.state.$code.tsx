import { createFileRoute, notFound, redirect } from "@tanstack/react-router";
import { GrantHubPage } from "@/components/marketing/GrantHubPage";
import {
  stateHubFor,
  stateHubGroups,
  stateHubs,
  stateRouteAction,
  type HubGroup,
} from "@/lib/grants/public-hubs";
import { publicDirectorySnapshot } from "@/lib/grants/public-directory-snapshot";
import { SITE_IMAGE, SITE_IMAGE_ALT, SITE_NAME, SITE_URL } from "@/lib/seo";

type StateLoaderData = {
  slug: string;
  code: string;
  name: string;
  groups: HubGroup[];
  today: string;
  checkedDate: string;
  snapshotDate: string;
  related: Array<{ href: string; label: string }>;
};

export const Route = createFileRoute("/grants/state/$code")({
  staticData: { sitemap: false },
  loader: async ({ params }): Promise<StateLoaderData> => {
    // Read the frozen build-time snapshot, so client navigation to a state page
    // never calls a server function on the Worker.
    const directory = publicDirectorySnapshot;
    const today = directory.snapshotDate;
    const action = stateRouteAction(params.code, today, directory.rows);
    if (action === "not-found") throw notFound();
    if (action === "redirect") throw redirect({ to: "/grants", statusCode: 302 });
    const state = stateHubFor(params.code);
    if (!state) throw notFound();
    const groups = stateHubGroups(state.code, today, directory.rows);
    if (groups.length === 0) throw redirect({ to: "/grants", statusCode: 302 });
    const others = stateHubs(today, directory.rows).filter((item) => item.code !== state.code);
    return {
      slug: params.code,
      code: state.code,
      name: state.name,
      groups,
      today,
      checkedDate: directory.checkedDate,
      snapshotDate: directory.snapshotDate,
      related: [
        { href: "/grants", label: "All grant pages" },
        ...others.map((item) => ({
          href: `/grants/state/${item.slug}`,
          label: `${item.name} grants`,
        })),
      ],
    };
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
  const heading = `${data.name} Small Business Grants`;
  const hasStateRows = data.groups.some((group) => group.key === "in-state");
  return (
    <GrantHubPage
      path={`/grants/state/${data.slug}`}
      heading={heading}
      description={`Checked ${data.name} small business grants and the national programs open to a business in ${data.name}, with the funder's own amount and deadline.`}
      intro={
        hasStateRows
          ? `The first list holds checked programs that name ${data.name} as the place the business must be. The second list holds national programs open to a business in ${data.name}.`
          : `No checked program names ${data.name} as the place the business must be yet. These national programs are open to a business in ${data.name}.`
      }
      groups={data.groups}
      today={data.today}
      checkedDate={data.checkedDate}
      snapshotDate={data.snapshotDate}
      related={data.related}
    />
  );
}
