import type { OAuthAuthorizationDetails, OAuthRedirect, SupabaseClient } from "@supabase/supabase-js";

type OAuthApi = SupabaseClient["auth"]["oauth"];

function redirectUrl(data: OAuthRedirect | null): string {
  if (!data?.redirect_url) throw new Error("The sign-in service did not return a connection destination. Please restart the connection.");
  const url = new URL(data.redirect_url);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("The connection destination is invalid.");
  return url.href;
}

export async function loadOAuthConsent(api: OAuthApi, authorizationId: string): Promise<OAuthAuthorizationDetails | { redirect: string }> {
  if (!authorizationId) throw new Error("This connection request is missing its authorization ID. Restart the connection from your assistant.");
  const { data, error } = await api.getAuthorizationDetails(authorizationId);
  if (error || !data) throw new Error("This connection request is unavailable or expired. Restart the connection from your assistant.");
  if ("redirect_url" in data) return { redirect: redirectUrl(data) };
  return data;
}

export async function decideOAuthConsent(api: OAuthApi, authorizationId: string, approve: boolean): Promise<string> {
  if (!authorizationId) throw new Error("Restart the connection from your assistant.");
  const { data, error } = approve
    ? await api.approveAuthorization(authorizationId, { skipBrowserRedirect: true })
    : await api.denyAuthorization(authorizationId, { skipBrowserRedirect: true });
  if (error) throw new Error("Your decision could not be saved. Try again or restart the connection.");
  return redirectUrl(data);
}