/**
 * Drive Cloudflare Browser Run for one saved portal login.
 *
 * Cloudflare receives a short Playwright function that signs in with the saved
 * login, reads the visible application page and returns a JSON snapshot. The
 * session is closed as soon as the script returns, so browser time stays short.
 * No cookie, password or session is stored or returned.
 */

import {
  PORTAL_SCRIPT_TIMEOUT_MS,
  buildPortalBrowserScript,
  parsePortalBrowserResult,
  type PortalBrowserRunnerResult,
  type PortalLoginSecret,
} from "@/lib/grants/portal-browser";
import {
  PORTAL_SITE_SCAN_REQUEST_TIMEOUT_MS,
  PORTAL_SITE_SCAN_TIMEOUT_MS,
  buildPortalSiteScanScript,
  parsePortalSiteScanResult,
  type PortalSiteScanResume,
  type PortalSiteScanRunnerResult,
} from "@/lib/grants/portal-site-scan";

const CLOUDFLARE_API = "https://api.cloudflare.com/client/v4/accounts";
const REQUEST_TIMEOUT_MS = 90_000;

function browserAccount(): string {
  return process.env["CLOUDFLARE_ACCOUNT_ID"]?.trim() ?? "";
}

function browserToken(): string {
  return (
    process.env["CLOUDFLARE_BROWSER_TOKEN"]?.trim() ||
    process.env["CLOUDFLARE_API_TOKEN"]?.trim() ||
    ""
  );
}

export function portalBrowserConfigured(): boolean {
  return Boolean(browserAccount() && browserToken());
}

type CloudflareReply = {
  success?: boolean;
  result?: unknown;
  errors?: Array<{ code?: number; message?: string }>;
};

async function parseReply(response: Response): Promise<CloudflareReply | null> {
  try {
    return (await response.json()) as CloudflareReply;
  } catch {
    return null;
  }
}

/**
 * Read one portal page with the saved login. The browser is always asked to
 * close, and any CAPTCHA, one-time code or off-site sign-in redirect ends the
 * run with a plain message instead of trying to get past it.
 */
export async function runPortalBrowser(
  secret: PortalLoginSecret,
): Promise<PortalBrowserRunnerResult> {
  const accountId = browserAccount();
  const token = browserToken();
  if (!accountId || !token) {
    return {
      status: "not_configured",
      message:
        "The portal browser reader is not switched on yet. Add a Cloudflare API token with Browser Run Edit permission as CLOUDFLARE_BROWSER_TOKEN in the site secrets.",
    };
  }
  let code: string;
  try {
    code = buildPortalBrowserScript(secret);
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error ? error.message : "Check the saved portal links and try again.",
    };
  }
  let response: Response | null = null;
  let base = "browser-run";
  try {
    const body = JSON.stringify({
      code,
      library: "playwright",
      timeout: PORTAL_SCRIPT_TIMEOUT_MS,
    });
    const send = (pathBase: string) =>
      fetch(`${CLOUDFLARE_API}/${accountId}/${pathBase}/script`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    response = await send(base);
    if (response.status === 404) {
      base = "browser-rendering";
      response = await send(base);
    }
  } catch (error) {
    const timeout = error instanceof Error && error.name === "TimeoutError";
    return {
      status: "error",
      message: timeout
        ? "The portal browser took too long to answer. Try again in a minute."
        : "Could not reach the portal browser service. Try again in a minute.",
    };
  }
  const sessionId = response.headers.get("cf-browser-session-id");
  try {
    if (response.status === 401 || response.status === 403) {
      return {
        status: "error",
        message:
          "The browser service refused the Cloudflare token. Check that CLOUDFLARE_BROWSER_TOKEN has Browser Run Edit permission for this account.",
      };
    }
    if (response.status === 429) {
      return {
        status: "error",
        message: "The browser reader is busy right now. Try again in a minute.",
      };
    }
    const reply = await parseReply(response);
    if (!response.ok || !reply?.success) {
      return {
        status: "error",
        message:
          response.status === 400
            ? "The browser service could not run the portal reader. Check the portal links and try again."
            : "The portal browser service returned an error. Try again in a minute.",
      };
    }
    const parsed = parsePortalBrowserResult(reply.result);
    if (!parsed) {
      return {
        status: "error",
        message: "The portal browser sent an unexpected reply. Try again.",
      };
    }
    return parsed;
  } finally {
    if (sessionId) {
      try {
        await fetch(
          `${CLOUDFLARE_API}/${accountId}/${base}/devtools/browser/${encodeURIComponent(sessionId)}`,
          {
            method: "DELETE",
            headers: { Authorization: `Bearer ${token}` },
            signal: AbortSignal.timeout(5_000),
          },
        );
      } catch {
        // The session also closes at its idle timeout; a failed close is not fatal.
      }
    }
  }
}

/**
 * Sign in with the owner's saved portal login and scan the grant pages on that
 * same site. Each call uses Cloudflare Browser Run's maximum 120-second window
 * (a 60-page and 110-second budget inside it) and may continue from a queued
 * link list in a fresh call. The browser session is always asked to close; no
 * cookie or password is stored.
 */
export async function runPortalSiteScan(
  secret: PortalLoginSecret & { scanUrl?: string },
  resume?: PortalSiteScanResume,
): Promise<PortalSiteScanRunnerResult> {
  const accountId = browserAccount();
  const token = browserToken();
  if (!accountId || !token) {
    return {
      status: "not_configured",
      message:
        "The portal browser reader is not switched on yet. Add a Cloudflare API token with Browser Run Edit permission as CLOUDFLARE_BROWSER_TOKEN in the site secrets.",
    };
  }
  let code: string;
  try {
    code = buildPortalSiteScanScript({ ...secret, ...(resume ? { resume } : {}) });
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error ? error.message : "Check the saved portal links and try again.",
    };
  }
  let response: Response | null = null;
  let base = "browser-run";
  try {
    const body = JSON.stringify({
      code,
      library: "playwright",
      timeout: PORTAL_SITE_SCAN_TIMEOUT_MS,
    });
    const send = (pathBase: string) =>
      fetch(`${CLOUDFLARE_API}/${accountId}/${pathBase}/script`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body,
        signal: AbortSignal.timeout(PORTAL_SITE_SCAN_REQUEST_TIMEOUT_MS),
      });
    response = await send(base);
    if (response.status === 404) {
      base = "browser-rendering";
      response = await send(base);
    }
  } catch (error) {
    const timeout = error instanceof Error && error.name === "TimeoutError";
    return {
      status: "error",
      message: timeout
        ? "The portal site scan took too long to answer. Try again in a minute."
        : "Could not reach the portal browser service. Try again in a minute.",
    };
  }
  const sessionId = response.headers.get("cf-browser-session-id");
  try {
    if (response.status === 401 || response.status === 403) {
      return {
        status: "error",
        message:
          "The browser service refused the Cloudflare token. Check that CLOUDFLARE_BROWSER_TOKEN has Browser Run Edit permission for this account.",
      };
    }
    if (response.status === 429) {
      return {
        status: "error",
        message: "The browser reader is busy right now. Try again in a minute.",
      };
    }
    const reply = await parseReply(response);
    if (!response.ok || !reply?.success) {
      return {
        status: "error",
        message:
          response.status === 400
            ? "The browser service could not run the site scan. Check the saved login and grant list link."
            : "The portal browser service returned an error. Try again in a minute.",
      };
    }
    const parsed = parsePortalSiteScanResult(reply.result);
    if (!parsed) {
      return {
        status: "error",
        message: "The portal browser sent an unexpected reply. Try again.",
      };
    }
    return parsed;
  } finally {
    if (sessionId) {
      try {
        await fetch(
          `${CLOUDFLARE_API}/${accountId}/${base}/devtools/browser/${encodeURIComponent(sessionId)}`,
          {
            method: "DELETE",
            headers: { Authorization: `Bearer ${token}` },
            signal: AbortSignal.timeout(5_000),
          },
        );
      } catch {
        // The session also closes at its idle timeout; a failed close is not fatal.
      }
    }
  }
}
