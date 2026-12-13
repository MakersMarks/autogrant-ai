import type { DraftQualityReport } from "@/lib/analytics/draft-quality";
import type { RuleProposal } from "@/lib/analytics/rule-proposals";

const card =
  "rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5";

/**
 * What the exported packages looked like, read from stored counts only.
 *
 * A proposal is a suggestion for a person to apply. Nothing inside this panel
 * changes a rule or a prompt.
 */
export function DraftQualityPanel({
  quality,
  proposals,
}: {
  quality: DraftQualityReport | null;
  proposals: readonly RuleProposal[];
}) {
  const withoutCounts = quality ? quality.exports - quality.clean - quality.withAuditProblems : 0;
  return (
    <section className={card} aria-label="Draft quality at export">
      <h2 className="text-sm font-bold text-slate-900">Draft quality at export</h2>
      <p className="mt-0.5 text-[11px] text-slate-500">
        Counts from each exported package. The draft text is not stored.
      </p>
      {quality && quality.exports ? (
        <dl className="mt-2 grid grid-cols-2 gap-3 text-xs text-slate-700">
          <div>
            <dt className="text-[10px] uppercase tracking-wide text-slate-500">
              Packages exported
            </dt>
            <dd className="text-lg font-bold text-slate-900">{quality.exports}</dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wide text-slate-500">
              Exported with no problem
            </dt>
            <dd className="text-lg font-bold text-slate-900">{quality.clean}</dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wide text-slate-500">
              Had an audit problem
            </dt>
            <dd className="text-lg font-bold text-slate-900">{quality.withAuditProblems}</dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wide text-slate-500">
              Had a weak criterion
            </dt>
            <dd className="text-lg font-bold text-slate-900">{quality.withWeakCriteria}</dd>
          </div>
        </dl>
      ) : (
        <p className="mt-2 text-xs text-slate-500">
          No package has been exported in this window, so there is nothing to count yet.
        </p>
      )}
      {quality && quality.averageAuditProblems !== null ? (
        <p className="mt-1 text-[11px] text-slate-500">
          Average audit problems per package: {quality.averageAuditProblems}.
        </p>
      ) : null}
      {withoutCounts > 0 ? (
        <p className="mt-1 text-[11px] text-slate-500">
          {withoutCounts} older export{withoutCounts === 1 ? "" : "s"} carry no counts and are left
          out of these totals.
        </p>
      ) : null}
      {proposals.length ? (
        <div className="mt-3 border-t border-slate-200 pt-2">
          <p className="text-[10px] uppercase tracking-wide text-slate-500">
            What these exports suggest
          </p>
          <ul className="mt-1 space-y-1 text-xs text-slate-700">
            {proposals.map((proposal) => (
              <li key={proposal.code}>
                <span className="font-semibold">{proposal.label}</span> in {proposal.exports} export
                {proposal.exports === 1 ? "" : "s"} — {proposal.suggestion}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[11px] text-slate-500">
            Nothing changes by itself. Apply one rule, then run the draft baseline test.
          </p>
        </div>
      ) : null}
    </section>
  );
}
