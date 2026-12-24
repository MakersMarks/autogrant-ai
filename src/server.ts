import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { httpsRedirectUrl } from "./lib/https-redirect";
import { legacyRedirectTarget } from "./lib/legacy-redirects";
import {
  cachePublicPage,
  getCachedPublicPage,
  publicPageCacheKey,
} from "./lib/public-page-cache";
import { withSecurityHeaders } from "./lib/security-headers";
import { installSupabaseBuildEnvFallback } from "./lib/supabase-build-env.server";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  const captured = consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`);
  console.error(captured);
  return new Response(renderErrorPage(captured), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

let supabaseBuildEnvInstalled = false;

// Runs before the first request is handled: the build carries the public
// Supabase pair, so a host that never set runtime values still gets working
// server functions instead of "Missing Supabase environment variable(s)".
function installBuildTimeSupabaseEnvOnce(): void {
  if (supabaseBuildEnvInstalled) return;

  const applied = installSupabaseBuildEnvFallback();
  // A read-only env rejected the write; try again on the next request rather
  // than spending the one attempt on a runtime that may become writable.
  if (applied === null) return;
  supabaseBuildEnvInstalled = true;

  if (applied.length > 0) {
    console.log(`[Supabase] Using build-time values for ${applied.join(", ")}.`);
  }
}

async function handleRequest(request: Request, env: unknown, ctx: unknown): Promise<Response> {
  installBuildTimeSupabaseEnvOnce();
  const httpsTarget = httpsRedirectUrl(request.url);
  if (httpsTarget) return Response.redirect(httpsTarget, 301);
  const redirectTarget = legacyRedirectTarget(new URL(request.url).pathname);
  // A removed page answers with a permanent redirect at the edge, before the
  // router runs, so an old link never reaches the 404 handler.
  if (redirectTarget) return Response.redirect(new URL(redirectTarget, request.url), 301);
  // Public grant pages are the same for every visitor; a short isolate cache
  // keeps repeat views well inside the free-plan CPU limit.
  const cacheKey = publicPageCacheKey(request);
  if (cacheKey) {
    const cached = getCachedPublicPage(cacheKey);
    if (cached) return cached;
  }
  try {
    const handler = await getServerEntry();
    const response = await handler.fetch(request, env, ctx);
    if (cacheKey) await cachePublicPage(cacheKey, response);
    return await normalizeCatastrophicSsrResponse(response);
  } catch (error) {
    console.error(error);
    return new Response(renderErrorPage(error), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
}

// One exit point: every response this Worker can produce gets the headers, so a
// new branch cannot quietly ship without them.
export default {
  fetch: async (request: Request, env: unknown, ctx: unknown) =>
    withSecurityHeaders(await handleRequest(request, env, ctx)),
};
