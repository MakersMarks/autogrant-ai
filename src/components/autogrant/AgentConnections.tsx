import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import type { OAuthGrant } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { agentConnectionStatus } from "@/lib/mcp/access-status.functions";

type Status = { available: boolean; detail: string };

/**
 * Settings surface for agent (MCP) access. It states what an assistant may
 * read, shows the endpoint to add to an assistant, and lets the applicant
 * revoke a connection they no longer want.
 */
export function AgentConnections({ signedIn }: { signedIn: boolean }) {
  const checkStatus = useServerFn(agentConnectionStatus);
  const checkStatusRef = useRef(checkStatus);
  checkStatusRef.current = checkStatus;

  const [status, setStatus] = useState<Status | null>(null);
  const [grants, setGrants] = useState<OAuthGrant[]>([]);
  const [loading, setLoading] = useState(true);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const endpoint = typeof window === "undefined" ? "/mcp" : `${window.location.origin}/mcp`;

  const loadGrants = useCallback(async () => {
    const { data, error: grantError } = await supabase.auth.oauth.listGrants();
    if (grantError) {
      setGrants([]);
      return;
    }
    setGrants(data ?? []);
  }, []);

  useEffect(() => {
    if (!signedIn) {
      setLoading(false);
      return;
    }
    let active = true;
    void (async () => {
      try {
        const result = await checkStatusRef.current();
        if (!active) return;
        setStatus(result);
        if (result.available) await loadGrants();
      } catch {
        if (active) {
          setStatus({
            available: false,
            detail:
              "Connection status could not be checked. The account service may be busy; try again in a moment.",
          });
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadGrants, signedIn]);

  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    [],
  );

  async function copyEndpoint() {
    try {
      await navigator.clipboard.writeText(endpoint);
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("The address could not be copied. Select it and copy it manually.");
    }
  }

  async function revoke(clientId: string) {
    if (revoking) return;
    setRevoking(clientId);
    setError("");
    const { error: revokeError } = await supabase.auth.oauth.revokeGrant({ clientId });
    if (revokeError) {
      setError("That connection could not be revoked. Try again, or reconnect and deny it.");
      setRevoking(null);
      return;
    }
    setGrants((current) => current.filter((grant) => grant.client.id !== clientId));
    setRevoking(null);
  }

  return (
    <section className="max-w-2xl space-y-4 rounded-lg border border-slate-800 bg-slate-900 p-4">
      <div>
        <h3 className="text-sm font-bold">Agent connections (MCP)</h3>
        <p className="mt-1 text-xs text-slate-400">
          Connect an assistant you trust to read your saved business profile, your grant
          applications and their statuses, and your Vault document names and categories. It cannot
          read Vault file contents or download links, change or delete anything, submit an
          application, or see another applicant&apos;s information. Every connection needs your
          approval, and you can revoke one here.
        </p>
      </div>

      <div className="space-y-2 rounded border border-slate-800 bg-slate-950/60 p-3">
        <p className="text-xs font-semibold text-slate-200">Server address</p>
        <div className="flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 break-all rounded bg-slate-900 px-2 py-1.5 font-mono text-[11px] text-slate-200">
            {endpoint}
          </code>
          <button
            type="button"
            onClick={() => void copyEndpoint()}
            className="rounded border border-slate-600 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          >
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <p className="text-[11px] leading-relaxed text-slate-400">
          Add this address as a custom connector in your assistant. It will send you here to sign in
          and approve the connection before it can read anything.
        </p>
      </div>

      {!signedIn ? (
        <p className="text-xs text-amber-300">Sign in to manage agent connections.</p>
      ) : loading ? (
        <p role="status" className="text-xs text-slate-400">
          Checking whether assistant connections can be authorized…
        </p>
      ) : status && !status.available ? (
        <p className="rounded border border-amber-800 bg-amber-950/20 px-3 py-2 text-xs text-amber-200">
          {status.detail}
        </p>
      ) : (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-emerald-300">
            {status?.detail ?? "Agent connections are ready to authorize."}
          </p>
          {grants.length === 0 ? (
            <p className="text-xs text-slate-400">No assistant is connected to this account.</p>
          ) : (
            <ul className="space-y-2">
              {grants.map((grant) => (
                <li
                  key={`${grant.client.id}-${grant.granted_at}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950/60 px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-slate-100">
                      {grant.client.name || "Unnamed assistant"}
                    </p>
                    <p className="truncate text-[11px] text-slate-400">
                      {grant.client.uri || "No client address recorded"}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Approved {new Date(grant.granted_at).toLocaleString()} ·{" "}
                      {grant.scopes.length ? grant.scopes.join(", ") : "no scopes listed"}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={revoking !== null}
                    onClick={() => void revoke(grant.client.id)}
                    className="rounded border border-slate-600 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                  >
                    {revoking === grant.client.id ? "Revoking…" : "Revoke access"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
