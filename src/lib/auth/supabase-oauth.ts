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
  const { error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo },
  });

  return error ?? null;
}
