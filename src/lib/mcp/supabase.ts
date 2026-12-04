import { createClient } from "@supabase/supabase-js";
import { ToolError, type ToolContext } from "@lovable.dev/mcp-js";
import type { Database } from "@/integrations/supabase/types";

// Lazy: manifest capture has no request environment or caller credentials.
function configuredEnv(names: readonly string[]): string | undefined {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  return undefined;
}

function supabasePublishableKey(): string {
  const direct = configuredEnv(["SUPABASE_PUBLISHABLE_KEY", "VITE_SUPABASE_PUBLISHABLE_KEY"]);
  if (direct) return direct;
  const keyset = process.env["SUPABASE_PUBLISHABLE_KEYS"];
  if (keyset) {
    try {
      const parsed: unknown = JSON.parse(keyset);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const keys = parsed as Record<string, unknown>;
        const key = [keys["default"], ...Object.values(keys)].find(
          (value): value is string => typeof value === "string" && value.trim().startsWith("sb_publishable_"),
        );
        if (key) return key.trim();
      }
    } catch { /* Allow a configured legacy public key. */ }
  }
  const legacy = configuredEnv(["SUPABASE_ANON_KEY", "VITE_SUPABASE_ANON_KEY"]);
  if (legacy) return legacy;
  throw new ToolError("The account connection is not configured.");
}

export function callerId(ctx: ToolContext): string {
  const id = ctx.getUserId();
  if (!ctx.isAuthenticated() || !id || !ctx.getToken() || !ctx.getClientId()) {
    throw new ToolError("Sign in through the agent connection before accessing account data.");
  }
  return id;
}

export function supabaseForUser(ctx: ToolContext) {
  callerId(ctx);
  const token = ctx.getToken();
  if (!token) throw new ToolError("A verified agent authorization is required.");
  const url = configuredEnv(["SUPABASE_URL", "VITE_SUPABASE_URL"]);
  if (!url) throw new ToolError("The account connection is not configured.");
  return createClient<Database>(url, supabasePublishableKey(), {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}