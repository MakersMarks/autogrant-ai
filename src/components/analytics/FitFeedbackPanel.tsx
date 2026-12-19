import type { FitFeedbackReport } from "@/lib/grants/fit-feedback";

const card =
  "rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5";

/**
 * What founders said when they marked a grant "Not a fit".
 *
 * Counts use one vote per person per grant. Location feedback stays personal.
 * Repeated work, interest, amount, deadline or rule feedback lowers the rank
 * of that grant for the same sector, but never hides it from everyone.
 */
export function FitFeedbackPanel({ report }: { report: FitFeedbackReport | null }) {
  return (
    <section className={card} aria-label="Why grants do not fit">
      <h2 className="text-sm font-bold text-slate-900">Why grants do not fit</h2>
      <p className="mt-0.5 text-[11px] text-slate-500">
        Reasons people pick after “Not a fit”. One person counts once per grant and reason. Location
        feedback stays personal. Repeated work, interest, amount, deadline or rule feedback lowers a
        grant’s rank for the same sector. It never hides a grant from everyone.
      </p>
      {report && report.responses > 0 ? (
        <>
          {report.headline ? (
            <p className="mt-2 text-xs text-slate-700">{report.headline}</p>
          ) : null}
          <ul className="mt-2 space-y-1">
            {report.reasons.map((reason) => (
              <li key={reason.code} className="flex items-baseline justify-between gap-3 text-xs">
                <span className="min-w-0 text-slate-700">{reason.label}</span>
                <span className="shrink-0 tabular-nums text-slate-500">{reason.people}</span>
              </li>
            ))}
          </ul>
          {report.grants.length > 0 ? (
            <div className="mt-3 border-t border-slate-100 pt-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Most common programs
              </p>
              <ul className="mt-1.5 space-y-2">
                {report.grants.slice(0, 5).map((grant) => (
                  <li key={grant.grantId} className="text-xs">
                    <p className="font-semibold text-slate-800">{grant.grantName}</p>
                    <p className="text-slate-600">
                      {grant.reasons
                        .map((reason) => `${reason.label}: ${reason.people}`)
                        .join(" · ")}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      ) : (
        <p className="mt-2 text-xs text-slate-500">
          No “Not a fit” reason recorded in this window yet. Pick a reason after hiding a grant, and
          patterns will appear here.
        </p>
      )}
    </section>
  );
}
