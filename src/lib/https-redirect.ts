/**
 * The permanent HTTPS address for a plain HTTP public request, or null when
 * the request is already on HTTPS or runs on a local dev address.
 */
export function httpsRedirectUrl(requestUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(requestUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]") {
    return null;
  }
  url.protocol = "https:";
  return url.toString();
}
