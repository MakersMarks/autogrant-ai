// Public Supabase values, filled from the build when the host did not set them.
//
// The browser bundle has always carried this pair: Vite inlines VITE_SUPABASE_*
// at build time, which is why the page and sign-in work on a host that never
// configured runtime values. The server functions read process.env instead, so
// on such a host every authenticated request failed with "Missing Supabase
// environment variable(s)" even though the same two public values were already
// compiled into the deployment.
//
// Only these two public values are filled from the build. The service-role and
// AI keys are never inlined, so they still have to come from the host's secret
// store, and a host that sets SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY itself
// always wins.
//
// The pair is filled all-or-nothing. Filling one value on a host that set only
// the other could pair one project's URL with another project's key, which
// Supabase answers with "Invalid API key"; leaving the host's single value alone
// keeps the explicit missing-variable error, which names what to fix.

export type SupabaseBuildEnv = {
  url?: string;
  publishableKey?: string;
};

function buildTimeSupabaseEnv(): SupabaseBuildEnv {
  return {
    url: import.meta.env["VITE_SUPABASE_URL"],
    publishableKey: import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"],
  };
}

export function applySupabaseBuildEnvFallback(
  target: Record<string, string | undefined>,
  buildEnv: SupabaseBuildEnv,
): string[] {
  const hostHasUrl = Boolean(target["SUPABASE_URL"]);
  const hostHasKey = Boolean(target["SUPABASE_PUBLISHABLE_KEY"]);

  // A half-configured host keeps its one value and its actionable error.
  if (hostHasUrl || hostHasKey) return [];
  if (!buildEnv.url || !buildEnv.publishableKey) return [];

  target["SUPABASE_URL"] = buildEnv.url;
  target["SUPABASE_PUBLISHABLE_KEY"] = buildEnv.publishableKey;
  return ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY"];
}

let fallbackFailureLogged = false;

// process.env is an immutable proxy on some Workers runtimes. A rejected write
// returns null so the caller can retry on a later request instead of treating
// the one attempt as final; the warning is logged once, not once per request.
export function installSupabaseBuildEnvFallback(
  target: Record<string, string | undefined> = process.env,
  buildEnv: SupabaseBuildEnv = buildTimeSupabaseEnv(),
): string[] | null {
  try {
    return applySupabaseBuildEnvFallback(target, buildEnv);
  } catch (error) {
    if (!fallbackFailureLogged) {
      fallbackFailureLogged = true;
      console.warn("[Supabase] Could not apply the build-time public env fallback.", error);
    }
    return null;
  }
}
