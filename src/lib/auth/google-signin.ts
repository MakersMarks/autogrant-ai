import { getProviderAvailability } from "./provider-availability";
import { signInWithSupabaseOAuth } from "./supabase-oauth";

export type GoogleSignInOutcome = "redirected" | "disabled" | "unreachable" | "error";

/**
 * The single owner of "start Google sign-in": checks the project, then hands off
 * to Supabase. It never throws, so callers only have to render an outcome.
 */
export async function startGoogleSignIn(redirectTo: string): Promise<GoogleSignInOutcome> {
  try {
    const availability = await getProviderAvailability("google");

    if (availability === "unknown") return "unreachable";
    if (availability === "disabled") return "disabled";

    const error = await signInWithSupabaseOAuth("google", redirectTo);
    return error ? "error" : "redirected";
  } catch {
    return "error";
  }
}
