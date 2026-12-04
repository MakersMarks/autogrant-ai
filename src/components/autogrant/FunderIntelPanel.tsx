import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { lookupFunderIntel, type FunderIntelResult } from "@/lib/grants/funder-intel.functions";
import { fetchFunderIntelInBrowser } from "@/lib/grants/funder-intel.browser";

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

/**
 * On-demand view of a funder's public IRS record. Nothing loads until the
 * applicant asks, because most funder names are businesses or agencies that file
 * no such return, and a lookup costs a round trip to ProPublica.
 */
export function FunderIntelPanel({ funderName }: { funderName: string }) {
  const lookup = useServerFn(lookupFunderIntel);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<FunderIntelResult | null>(null);

  async function load() {
    setLoading(true);
    try {
      // The server path is tried first; when it cannot reach the filing source
      // the browser asks a reader relay for the same public record.
      try {
        const server = await lookup({ data: { name: funderName } });
        if (server.status !== "unavailable") {
          setResult(server);
          return;
        }
      } catch {
        // fall through to the browser path
      }
      setResult(await fetchFunderIntelInBrowser(funderName));
    } catch {
      setResult({
        status: "unavailable",
        reason: "Public filing data is unavailable right now. Try again in a moment.",
      });
    } finally {
      setLoading(false);
    }
  }

  const intel = result?.status === "ok" ? result.intel : null;

  return (
    <div className="space-y-1.5 rounded border border-slate-800 bg-slate-900/60 p-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold text-slate-200">Foundation finances (IRS 990)</p>
        {!intel && (
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="rounded border border-slate-700 px-2 py-0.5 text-[10px] text-slate-300 hover:border-slate-500 disabled:opacity-50"
          >
            {loading ? "Looking up…" : "Look up"}
          </button>
        )}
      </div>

      {result?.status !== "ok" && result !== null && (
        <p className="text-[10px] leading-snug text-slate-500">{result.reason}</p>
      )}

      {intel && (
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px]">
          <div className="col-span-2">
            <dt className="text-slate-500">Filing organization</dt>
            <dd className="text-slate-300">
              {intel.name} · EIN {intel.ein}
            </dd>
          </div>
          <div className="col-span-2">
            <dt className="text-slate-500">Type</dt>
            <dd className="text-slate-300">{intel.organizationType}</dd>
          </div>
          {intel.location && (
            <div className="col-span-2">
              <dt className="text-slate-500">Location on file</dt>
              <dd className="text-slate-300">{intel.location}</dd>
            </div>
          )}
          {intel.latest?.assets !== null && intel.latest?.assets !== undefined && (
            <div>
              <dt className="text-slate-500">Total assets, {intel.latest.year}</dt>
              <dd className="text-slate-300">{money.format(intel.latest.assets)}</dd>
            </div>
          )}
          {intel.latest?.expenses !== null && intel.latest?.expenses !== undefined && (
            <div>
              <dt className="text-slate-500">Total expenses, {intel.latest.year}</dt>
              <dd className="text-slate-300">{money.format(intel.latest.expenses)}</dd>
            </div>
          )}
          <div className="col-span-2 flex flex-wrap gap-2 pt-0.5">
            {intel.latest?.pdfUrl && (
              <a
                href={intel.latest.pdfUrl}
                target="_blank"
                rel="noreferrer"
                className="text-[10px] text-emerald-300 underline underline-offset-2"
              >
                Open the {intel.latest.formType} ({intel.latest.year})
              </a>
            )}
            <a
              href={intel.propublicaUrl}
              target="_blank"
              rel="noreferrer"
              className="text-[10px] text-emerald-300 underline underline-offset-2"
            >
              All {intel.filingsCount} filings
            </a>
          </div>
          <p className="col-span-2 text-[10px] leading-snug text-slate-500">{intel.note}</p>
        </dl>
      )}
    </div>
  );
}
