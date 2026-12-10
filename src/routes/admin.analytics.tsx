import { createFileRoute } from "@tanstack/react-router";

import { OwnerAnalytics } from "@/components/analytics/OwnerAnalytics";

export const Route = createFileRoute("/admin/analytics")({
  staticData: { sitemap: false },
  ssr: false,
  head: () => ({
    meta: [
      { title: "Owner analytics — AutoGrant AI" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "description", content: "Private analytics for the owner of AutoGrant AI." },
    ],
  }),
  component: OwnerAnalytics,
});
