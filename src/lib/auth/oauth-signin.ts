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
): Promise<OAuthSignInOutcome> {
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
