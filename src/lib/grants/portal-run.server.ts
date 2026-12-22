/**
 * One saved-login read for a page that looks login-gated. This lets the public
 * notice reader use the founder's own saved portal login when the public page
 * stops at a sign-in screen. It does nothing when no saved login matches, so an
 * ordinary public read never waits on a browser.
 */

import type { PageSnapshot } from "@/lib/grants/page-snapshot";
import type { PortalBrowserRunnerResult } from "@/lib/grants/portal-browser";

export type PortalAutoRead =
  | { status: "ok"; snapshot: PageSnapshot }
  | { status: "skipped"; message: string }
  | Exclude<PortalBrowserRunnerResult, { status: "ok" }>;

export async function tryPortalBrowserForUrl(
  userId: string,
  targetUrl: string,
): Promise<PortalAutoRead> {
  try {
    const { portalBrowserConfigured, runPortalBrowser } = await import(
      "@/lib/grants/portal-browser.server"
    );
    if (!portalBrowserConfigured()) {
      return { status: "not_configured", message: "Portal browser is not configured." };
    }
    const { claimPortalLogin, findPortalLoginIdForUrl } = await import(
      "@/lib/grants/portal-credentials.server"
    );
    const connectionId = await findPortalLoginIdForUrl(userId, targetUrl);
    if (!connectionId) return { status: "skipped", message: "No saved login matches this page." };
    const secret = await claimPortalLogin(userId, connectionId);
    // A saved application form link is more precise than the public page
    // that stopped at the sign-in wall, so use it first.
    const result = await runPortalBrowser({
      ...secret,
      applicationUrl: secret.applicationUrl ?? targetUrl,
    });
    if (result.status === "ok") return { status: "ok", snapshot: result.snapshot };
    return result;
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message.slice(0, 200)
          : "AutoGrant could not read this portal with the saved login.",
    };
  }
}
