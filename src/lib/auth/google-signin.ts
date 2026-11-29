import { startOAuthSignIn, type OAuthSignInOutcome } from "./oauth-signin";

export type GoogleSignInOutcome = OAuthSignInOutcome;

/**
 * Google sign-in through the Supabase project itself. Kept as a named wrapper
 * so callers and tests depend on Google's contract, not the shared helper.
 */
export function startGoogleSignIn(redirectTo: string): Promise<GoogleSignInOutcome> {
  return startOAuthSignIn("google", redirectTo);
}
