import { useCallback, useEffect, useState } from "react";

import {
  decideFoundationCandidate,
  loadFoundationCandidates,
  type FoundationReview,
} from "@/lib/grants/foundation-review.functions";
import type { FoundationCandidate } from "@/lib/grants/foundation-candidates";

/**
 * The owner's review of IRS 990 grant candidates.
 *
 * A row here passed two gates: the filing showed real grants, and the funder's
 * own page said the programme is open to a for-profit business. Nothing is
 * added until the owner clicks Add. Skip hides the row for good.
 */

const card =
  "rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5";

function amount(row: FoundationCandidate): string {
  const max = row.amountMax ? `$${row.amountMax.toLocaleString("en-US")}` : "Amount not stated";
  return row.amountMin ? `$${row.amountMin.toLocaleString("en-US")} to ${max}` : `Up to ${max}`;
}

export function FoundationReviewPanel() {
  const [result, setResult] = useState<FoundationReview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  const read = useCallback(async () => {
    setLoading(true);
    try {
      const next = (await loadFoundationCandidates()) as FoundationReview;
      setResult(next);
      setError(next.ok ? "" : next.reason);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The candidates could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void read();
  }, [read]);

  const decide = async (id: string, decision: "approve" | "skip") => {
    setBusy(id);
    setError("");
    try {
      const next = await decideFoundationCandidate({ data: { id, decision } });
      if (!next.ok) setError(next.reason);
      await read();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The decision could not be saved.");
    } finally {
      setBusy("");
    }
  };

  const rows = result?.rows ?? [];

  return (
    <section
      className={card}
      aria-label="Foundation grant candidates"
      data-testid="foundation-review"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-sm font-bold text-slate-900">Foundation candidates</h2>
        <p className="text-[10px] uppercase tracking-[0.14em] text-slate-500">
          IRS 990 · owner decides
        </p>
      </div>
      <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
        Each row passed two checks: the 990 filing shows real grants, and the funder&apos;s own page
        says the programme is open to a for-profit business. Nothing is added until you click Add.
      </p>

      {loading ? <p className="mt-3 text-xs text-slate-500">Reading the review list…</p> : null}
      {error ? (
        <p className="mt-2 text-xs font-semibold text-rose-700" role="alert">
          {error}
        </p>
      ) : null}

      {!loading && !rows.length ? (
        <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
          No verified foundation candidates yet. A funder appears here only when its own page says
          the programme is open to a business and states an amount and a deadline or rolling intake.
          Scholarship funds and nonprofit-only programmes stay out.
        </p>
      ) : null}

      <ul className="mt-3 space-y-3">
        {rows.map((row) => (
          <li
            key={row.id}
            className="rounded-xl border border-slate-200 bg-slate-50/60 p-3"
            data-testid={`foundation-candidate-${row.id}`}
          >
            <p className="text-xs font-bold text-slate-900">{row.funder}</p>
            <p className="mt-0.5 text-xs text-slate-700">{row.title}</p>
            <p className="mt-1 text-[11px] text-slate-500">
              {amount(row)} · {row.isRolling ? "Rolling" : `Deadline ${row.deadline}`} · {row.state}{" "}
              · checked {row.checkedOn}
            </p>
            {row.summary ? <p className="mt-1 text-[11px] text-slate-600">{row.summary}</p> : null}
            <blockquote className="mt-1.5 border-l-2 border-teal-500 pl-2 text-[11px] italic text-slate-600">
              “{row.quote}”
            </blockquote>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px]">
              <a
                href={row.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-teal-800 underline"
              >
                Read the page
              </a>
              <a
                href={row.applyUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-teal-800 underline"
              >
                Apply page
              </a>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy === row.id}
                onClick={() => void decide(row.id, "approve")}
                className="rounded-lg bg-teal-700 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
              >
                Add to directory
              </button>
              <button
                type="button"
                disabled={busy === row.id}
                onClick={() => void decide(row.id, "skip")}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 disabled:opacity-50"
              >
                Skip
              </button>
            </div>
          </li>
        ))}
      </ul>

      {result?.decided ? (
        <p className="mt-2 text-[10px] text-slate-400">
          {result.decided} candidate{result.decided === 1 ? "" : "s"} already decided.
        </p>
      ) : null}
    </section>
  );
}
