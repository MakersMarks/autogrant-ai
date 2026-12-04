// Security headers for every response that leaves the Worker.
//
// They live here rather than in a public/_headers file because the document at
// "/" is rendered by the Worker: a _headers file is only honoured for the static
// asset binding, so the page a visitor actually loads would carry none of these.
// Static assets never reach the Worker, so the same list is declared a second
// time in public/_headers; security-headers.test.ts fails if the two drift.
export const SECURITY_HEADERS: Record<string, string> = {
  "cross-origin-opener-policy": "same-origin",
  // Microphone stays same-origin only: Stark's dictation is the sole user.
  // geolocation=(self): the onboarding and intake cards offer "Use my current
  // location". The header used to block it outright, so the browser refused
  // before it could ever prompt and the card blamed the user's settings.
  "permissions-policy": "camera=(), geolocation=(self), microphone=(self), payment=()",
  "referrer-policy": "strict-origin-when-cross-origin",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
};

// Report-only on purpose. The document ships an inline hydration script, so an
// enforced script-src would either break the app or need 'unsafe-inline' (which
// removes most of its value). A nonce-based policy is a separate change; until
// then this records what the app really talks to without ever blocking it.
function contentSecurityPolicyReportOnly(): string {
  const supabase = (process.env["SUPABASE_URL"] ?? "").replace(/\/+$/u, "");
  const connectSrc = ["'self'"];
  if (supabase) connectSrc.push(supabase, supabase.replace(/^https:/u, "wss:"));

  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: https://fonts.gstatic.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "script-src 'self' 'unsafe-inline'",
    `connect-src ${connectSrc.join(" ")}`,
    "frame-src 'self' blob:",
    "form-action 'self'",
    "worker-src 'self' blob:",
  ].join("; ");
}

export function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(name)) headers.set(name, value);
  }
  if (!headers.has("content-security-policy-report-only")) {
    headers.set("content-security-policy-report-only", contentSecurityPolicyReportOnly());
  }

  // Streaming is preserved: response.body is handed straight to the new Response.
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
