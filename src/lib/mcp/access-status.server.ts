/**
 * Whether this project can complete an agent (MCP) OAuth connection.
 *
 * Supabase publishes the OAuth authorization-server metadata only when the
 * project's OAuth 2.1 server is switched on. Without it an MCP client can reach
 * /mcp but never finish the sign-in it needs, so the app has to say that plainly
 * instead of showing a connection that cannot work.
 */
export type AgentConnectionStatus = {
  available: boolean;
  /** Plain-language reason, safe to show the applicant. */
  detail: string;
};

const OAUTH_SERVER_METADATA = "/auth/v1/.well-known/oauth-authorization-server";

export async function probeAgentConnectionStatus(): Promise<AgentConnectionStatus> {
  const supabaseUrl = process.env["SUPABASE_URL"]?.replace(/\/+$/u, "");
  if (!supabaseUrl) {
    return { available: false, detail: "The account connection is not configured yet." };
  }

  try {
    const response = await fetch(`${supabaseUrl}${OAUTH_SERVER_METADATA}`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(6_000),
    });
    if (response.ok) {
      return { available: true, detail: "Agent connections are ready to authorize." };
    }

    let providerMessage = "";
    try {
      const body: unknown = await response.json();
      if (body && typeof body === "object" && typeof (body as { msg?: unknown }).msg === "string") {
        providerMessage = (body as { msg: string }).msg;
      }
    } catch {
      // A non-JSON body still means the OAuth server did not answer.
    }

    if (/oauth server is disabled/iu.test(providerMessage)) {
      return {
        available: false,
        detail:
          "Agent connections are not switched on yet: the project's OAuth server is disabled. An administrator has to enable the OAuth 2.1 server in Supabase Auth before an assistant can connect.",
      };
    }
    return {
      available: false,
      detail:
        "The account's OAuth service did not answer, so an assistant cannot finish connecting right now. Try again in a few minutes.",
    };
  } catch {
    return {
      available: false,
      detail:
        "The account's OAuth service could not be reached, so an assistant cannot finish connecting right now. Check the connection and try again.",
    };
  }
}
