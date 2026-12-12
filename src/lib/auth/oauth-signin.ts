import { lovable } from "@/integrations/lovable";
import { isLovablePreviewHost } from "./lovable-host";
import { getProviderAvailability } from "./provider-availability";
import { signInWithSupabaseOAuth } from "./supabase-oauth";

export type OAuthSignInOutcome = "redirected" | "disabled" | "unreachable" | "error";

/**
 * The single owner of "start a social sign-in": check the project, then hand off
 * to Supabase. It never throws, so callers only have to render an outcome.
 */
export async function startOAuthSignIn(
  provider: "google" | "apple",
  redirectTo: string,
  hostname = typeof window === "undefined" ? "" : window.location.hostname,
): Promise<OAuthSignInOutcome> {
  // Lovable previews are framed and their preview URLs can reject a top-level
  // Supabase callback with a 403. Use Lovable's same-origin broker there; it
  // opens the provider in a popup and returns tokens to the preview frame.
  // This must run before any other await so the browser keeps the click's user
  // activation and does not block the sign-in popup.
  if (isLovablePreviewHost(hostname)) {
    try {
      const result = await lovable.auth.signInWithOAuth(provider, {
        redirect_uri: redirectTo,
        // Show the account chooser instead of signing in the last account again.
        extraParams: provider === "google" ? { prompt: "select_account" } : {},
      });
      return result.error ? "error" : "redirected";
    } catch {
      return "error";
    }
  }

  try {
    const availability = await getProviderAvailability(provider);

    if (availability === "unknown") return "unreachable";
    if (availability === "disabled") return "disabled";

    const error = await signInWithSupabaseOAuth(provider, redirectTo);
    return error ? "error" : "redirected";
  } catch {
    return "error";
  }
}
