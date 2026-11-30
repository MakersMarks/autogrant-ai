import { startOAuthSignIn, type OAuthSignInOutcome } from "./oauth-signin";

export type AppleSignInOutcome = OAuthSignInOutcome;

/**
 * Apple sign-in through the Supabase project itself.
 *
 * It used to go through Lovable's broker, which only exists on Lovable hosting
 * and only for providers enabled there. This path works on any origin, so it
 * survives the Cloudflare deployment.
 */
export function startAppleSignIn(redirectTo: string): Promise<AppleSignInOutcome> {
  return startOAuthSignIn("apple", redirectTo);
}
