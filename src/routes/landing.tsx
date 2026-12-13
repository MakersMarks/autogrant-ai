import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * The landing page rendered the same marketing copy as the home page under a
 * second title, while the home page was the only indexed copy. Two addresses
 * with one offer send mixed signals to a search engine, so this address answers
 * with a permanent redirect. An old link or a search result still lands on the
 * offer. Keep the home page at "/" as the single canonical copy.
 */
export const Route = createFileRoute("/landing")({
  staticData: { sitemap: false },
  beforeLoad: () => {
    throw redirect({ to: "/", statusCode: 301 });
  },
});
