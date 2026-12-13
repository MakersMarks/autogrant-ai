import { stallHeadline, type StallReport } from "@/lib/analytics/stall-report";

const card =
  "rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5";

/**
 * Where founders stop, and the reason the app recorded.
 *
 * Every row is a count of stored events with a short cause code. The panel
 * never reads founder text, so the owner can see a stall without reading a
 * profile or a draft.
 */
export function StallPanel({ report }: { report: StallReport | null }) {
  const headline = report ? stallHeadline(report) : null;
  return (
    <section className={card} aria-label="Why founders stop">
      <h2 className="text-sm font-bold text-slate-900">Why founders stop</h2>
      <p className="mt-0.5 text-[11px] text-slate-500">
        Causes the app recorded when a draft or an export stopped. One session counts once for each
        cause. No founder words are read.
      </p>
      {report && (report.blockedDraftStarts > 0 || report.refusedExports > 0) ? (
        <>
          <dl className="mt-2 grid grid-cols-2 gap-3 text-xs text-slate-700">
            <div>
              <dt className="text-[10px] uppercase tracking-wide text-slate-500">
                Blocked draft starts
              </dt>
              <dd className="text-lg font-bold text-slate-900">{report.blockedDraftStarts}</dd>
            </div>
            <div>
              <dt className="text-[10px] uppercase tracking-wide text-slate-500">
                Refused exports
              </dt>
              <dd className="text-lg font-bold text-slate-900">{report.refusedExports}</dd>
            </div>
          </dl>
          {headline ? <p className="mt-2 text-xs text-slate-700">{headline}</p> : null}
          <ul className="mt-2 space-y-1">
            {report.reasons.map((reason) => (
              <li
                key={`${reason.step}:${reason.code}`}
                className="flex items-baseline justify-between gap-3 text-xs"
              >
                <span className="min-w-0 text-slate-700">{reason.label}</span>
                <span className="shrink-0 tabular-nums text-slate-500">{reason.sessions}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-2 text-xs text-slate-500">
          No stop recorded in this window. A blocked draft start or a refused export appears here
          with its cause.
        </p>
      )}
    </section>
  );
}
