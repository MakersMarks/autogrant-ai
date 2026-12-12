import { supabase } from "@/integrations/supabase/client";

/**
 * Starts Supabase's own OAuth flow.
 *
 * `lovable.auth.signInWithOAuth` posts to Lovable's same-origin broker
 * (`/~oauth/initiate`), which only exists on Lovable hosting and only supports
 * providers enabled for the Lovable project. This path works on any origin, so
 * Google sign-in survives leaving Lovable and works locally.
 *
 * Requires the provider to be enabled in the Supabase project, and `redirectTo`
 * to be listed under Authentication -> URL Configuration.
 */
export async function signInWithSupabaseOAuth(
  provider: "google" | "apple",
  redirectTo: string,
): Promise<Error | null> {
  // Ask Google for its account chooser on every sign-in. Without this prompt,
  // Google reuses the last account used in this browser, so an applicant who
  // has more than one Google account cannot pick a different one.
  const queryParams = provider === "google" ? { prompt: "select_account" } : null;
  const { error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo, ...(queryParams ? { queryParams } : {}) },
  });

  return error ?? null;
}
