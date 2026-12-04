import { createFileRoute, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { loadOAuthConsent } from "@/lib/oauth-consent";
import { AgentConsent } from "@/components/autogrant/AgentConsent";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/.lovable/oauth/consent")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>) => ({ authorization_id: typeof search["authorization_id"] === "string" ? search["authorization_id"] : "" }),
  beforeLoad: async ({ search, location }) => {
    if (!search.authorization_id) throw new Error("This connection request is incomplete. Restart it from your assistant.");
    const { data, error } = await supabase.auth.getSession();
    if (error) throw new Error("Could not check your sign-in. Please try again.");
    if (!data.session) throw redirect({ to: "/login", search: { next: location.pathname + location.searchStr + location.hash } });
  },
  loader: async ({ location }) => {
    const id = new URLSearchParams(location.searchStr).get("authorization_id") ?? "";
    const details = await loadOAuthConsent(supabase.auth.oauth, id);
    if ("redirect" in details) throw redirect({ href: details.redirect });
    return details;
  },
  head: () => ({ meta: [
    { title: "Approve agent access — AutoGrant" },
    { name: "description", content: "Review and approve read-only assistant access to your private AutoGrant information." },
    { property: "og:title", content: "Approve agent access — AutoGrant" },
    { property: "og:description", content: "You control which assistant can read your AutoGrant account." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex" },
  ] }),
  pendingComponent: () => <main className="p-6 text-foreground" role="status">Checking connection request…</main>,
  errorComponent: ({ error, reset }) => <main className="min-h-screen bg-background text-foreground p-6 flex items-center justify-center">
    <div className="max-w-lg space-y-4"><h1 className="text-2xl font-semibold">Connection unavailable</h1><p role="alert">{error instanceof Error ? error.message : "The connection request could not be loaded."}</p><Button variant="outline" onClick={reset}>Try again</Button></div>
  </main>,
  component: Consent,
});

function Consent() {
  const details = Route.useLoaderData();
  const { authorization_id } = Route.useSearch();
  return <AgentConsent authorizationId={authorization_id} clientName={details.client.name} clientUri={details.client.uri} accountEmail={details.user.email} />;
}