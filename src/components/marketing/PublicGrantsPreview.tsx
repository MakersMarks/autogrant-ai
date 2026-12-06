import { useEffect, useState } from "react";
import { ArrowRight, X } from "lucide-react";
import { supabase } from "../../integrations/supabase/client";

/**
 * A visitor who will never make an account still needs to see that the
 * directory is real. This panel reads the same public `site_grants` table the
 * signed-in feed reads and shows a fixed preview of open programs. It carries no
 * matching, saving or drafting: those need a profile and an account, which is the
 * whole point of the sign-in button at the bottom.
 */
type PreviewGrant = {
  id: string;
  title: string;
  funder_name: string | null;
  funder: string | null;
  amount_max: number | null;
  close_date: string | null;
  is_rolling: boolean | null;
  states: readonly string[] | null;
};

const PREVIEW_ROWS = 9;

function closeLabel(grant: PreviewGrant): string {
  if (grant.is_rolling) return "Rolling applications";
  if (!grant.close_date) return "No deadline listed";
  const close = new Date(`${grant.close_date}T00:00:00Z`);
  if (Number.isNaN(close.getTime())) return "No deadline listed";
  const today = new Date();
  const days = Math.round(
    (Date.UTC(close.getUTCFullYear(), close.getUTCMonth(), close.getUTCDate()) -
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())) /
      86_400_000,
  );
  if (days < 0) return "Check current cycle";
  if (days === 0) return "Closes today";
  return `Closes in ${days} day${days === 1 ? "" : "s"}`;
}

function amountLabel(amount: number | null): string {
  return amount && amount > 0 ? `Up to $${amount.toLocaleString("en-US")}` : "Amount not listed";
}

function scopeLabel(states: readonly string[] | null): string {
  return states && states.length > 0 ? states.slice(0, 3).join(", ") : "National";
}

export function PublicGrantsPreview({
  onClose,
  onSignIn,
}: {
  onClose: () => void;
  onSignIn: () => void;
}) {
  const [grants, setGrants] = useState<PreviewGrant[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    supabase
      .from("site_grants")
      .select("id,title,funder_name,funder,amount_max,close_date,is_rolling,states")
      .order("close_date", { ascending: true, nullsFirst: false })
      .limit(PREVIEW_ROWS)
      .then(({ data, error: readError }) => {
        if (!active) return;
        if (readError) {
          setError(readError.message);
          setGrants([]);
          return;
        }
        setGrants((data ?? []) as PreviewGrant[]);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Live grant directory preview"
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/60 p-4 sm:p-8"
    >
      <div className="w-full max-w-3xl rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 p-6">
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-900">Live grant directory</h2>
            <p className="mt-1 text-sm text-slate-600">
              Open opportunities from federal, state and city sources. Browsing is free — an
              account matches them to your business, saves them and drafts the application.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="rounded-full p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="max-h-[60vh] divide-y divide-slate-100 overflow-y-auto">
          {grants === null && (
            <p className="p-6 text-sm text-slate-500">Loading live opportunities…</p>
          )}
          {grants !== null && grants.length === 0 && (
            <p className="p-6 text-sm text-slate-500">
              {error
                ? `The directory could not be read just now (${error}).`
                : "No open opportunities right now. Sign in and we will keep watching."}
            </p>
          )}
          {(grants ?? []).map((grant) => (
            <article key={grant.id} className="flex flex-col gap-1 px-6 py-4 sm:flex-row sm:justify-between">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold leading-snug text-slate-900">{grant.title}</h3>
                <p className="mt-1 text-xs text-slate-500">
                  {grant.funder_name || grant.funder || "Funder listed on the record"} ·{" "}
                  {scopeLabel(grant.states)}
                </p>
              </div>
              <div className="shrink-0 text-left sm:text-right">
                <p className="text-xs font-semibold text-teal-700">{amountLabel(grant.amount_max)}</p>
                <p className="text-xs text-slate-500">{closeLabel(grant)}</p>
              </div>
            </article>
          ))}
        </div>

        <div className="flex flex-col gap-3 border-t border-slate-200 bg-slate-50 p-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-slate-600">
            Preview only. Matching, saving and proposal drafting need an account.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-[#062e2f] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-teal-800"
          >
            Sign in to match and draft
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
