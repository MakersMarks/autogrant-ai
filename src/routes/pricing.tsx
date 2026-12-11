import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * The pricing page is gone: the product charges nothing. The Worker answers
 * with a permanent redirect before the router runs; this route is the same
 * answer for a dev server or a host that skips the entry.
 */
export const Route = createFileRoute("/pricing")({
  staticData: { sitemap: false },
  beforeLoad: () => {
    throw redirect({ to: "/", statusCode: 301 });
  },
});
