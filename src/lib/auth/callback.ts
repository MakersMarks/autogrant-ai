/**
 * Supabase returns OAuth results to the site URL as URL parameters:
 * a session in the fragment for the implicit flow, a code for PKCE, or an
 * error in both places. The app used to ignore all of them, so a failed
 * Google sign-in silently landed back on the marketing page and looked like
 * an endless sign-in loop. Parsing them explicitly lets the UI either finish
 * the session or explain what the provider returned.
 */
export type AuthCallback =
  | { kind: "none" }
  | { kind: "error"; code: string; description: string }
  | { kind: "session"; accessToken: string; refreshToken: string }
  | { kind: "code"; code: string };

const AUTH_PARAMS = [
  "access_token",
  "refresh_token",
  "expires_in",
  "expires_at",
  "token_type",
  "type",
  "provider_token",
  "provider_refresh_token",
  "code",
  "error",
  "error_code",
  "error_description",
  "sb",
] as const;

function collect(search: string, hash: string): URLSearchParams {
  const params = new URLSearchParams(search);
  const fragment = hash.startsWith("#") ? hash.slice(1) : hash;
  for (const [key, value] of new URLSearchParams(fragment)) {
    // The query string is the canonical copy when both carry a value.
    if (!params.has(key)) params.set(key, value);
  }
  return params;
}

export function parseAuthCallback(search: string, hash: string): AuthCallback {
  const params = collect(search, hash);
  const code = params.get("error") ?? params.get("error_code");
  if (code) {
    return {
      kind: "error",
      code,
      description: (params.get("error_description") ?? "").slice(0, 300),
    };
  }

  const accessToken = params.get("access_token");
  const refreshToken = params.get("refresh_token");
  if (accessToken && refreshToken) {
    return { kind: "session", accessToken, refreshToken };
  }

  const authCode = params.get("code");
  if (authCode) return { kind: "code", code: authCode };

  return { kind: "none" };
}

/** A short, honest explanation for the provider's error code. */
export function authCallbackMessage(code: string, description: string): string {
  const detail = description.trim();
  switch (code) {
    case "access_denied":
      return "Google sign-in was canceled before it finished. Try again when you're ready.";
    case "bad_oauth_state":
      return "The sign-in attempt expired before it finished. Try again in this same tab; if it keeps happening, allow cookies for this site.";
    case "bad_code_verifier":
      return "This browser didn't keep the sign-in attempt. Try again in this same tab, and don't open the Google page in a different browser.";
    case "identity_already_exists":
      return "That Google account is already connected to an AutoGrant account. Sign in with the method you used originally.";
    case "provider_disabled":
      return "Google sign-in is not enabled for this project yet. Use your email and password instead.";
    default:
      return detail
        ? `Sign-in couldn't finish: ${detail}`
        : "Sign-in couldn't finish. Try again, or use your email and password.";
  }
}

/** Removes the auth result from the address bar so a refresh doesn't replay it. */
export function clearAuthCallbackFromUrl(): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  for (const key of AUTH_PARAMS) url.searchParams.delete(key);
  if (url.hash) {
    const fragment = new URLSearchParams(url.hash.slice(1));
    for (const key of AUTH_PARAMS) fragment.delete(key);
    url.hash = fragment.toString() ? `#${fragment.toString()}` : "";
  }
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
}
