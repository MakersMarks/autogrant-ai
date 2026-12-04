import { createFileRoute, redirect } from "@tanstack/react-router";
import { AuthScreen } from "@/components/autogrant/AuthScreen";
import { supabase } from "@/integrations/supabase/client";
import { oauthReturnPath } from "@/lib/oauth-return-path";

export const Route = createFileRoute("/login")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>) => ({ next: oauthReturnPath(search["next"]) }),
  beforeLoad: async ({ search }) => {
    const { data } = await supabase.auth.getSession();
    if (data.session) throw redirect({ href: search.next });
  },
  head: () => ({ meta: [
    { title: "Sign in — AutoGrant agent connections" },
    { name: "description", content: "Sign in to approve a private AutoGrant agent connection." },
    { property: "og:title", content: "Sign in — AutoGrant agent connections" },
    { property: "og:description", content: "Securely return to your AutoGrant authorization request." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: Login,
});

function Login() {
  const { next } = Route.useSearch();
  return <AuthScreen nextPath={next} />;
}