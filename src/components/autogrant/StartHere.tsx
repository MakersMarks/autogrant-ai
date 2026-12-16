type StartHereProps = {
  signedIn: boolean;
  onStart: () => void;
  onBrowse: () => void;
};

/**
 * The first screen for an applicant without a saved profile. It replaces the
 * funding totals, deadlines and readiness checklist, which are all zeros and
 * warnings before there is anything to measure, with one next step.
 */
export function StartHere({ signedIn, onStart, onBrowse }: StartHereProps) {
  return (
    <section
      aria-labelledby="start-here-title"
      className="space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-5"
    >
      <div>
        <p className="text-[11px] font-mono uppercase tracking-widest text-teal-300">Start here</p>
        <h3 id="start-here-title" className="mt-1 text-lg font-bold">
          One profile, then you can start
        </h3>
        <p className="mt-1 text-xs text-slate-400">
          Each grant keeps its story, budget and files in one place. You never have to write the
          same answer twice.
        </p>
      </div>

      <ol className="space-y-2 text-xs text-slate-300">
        <li className="flex gap-2">
          <span aria-hidden="true" className="font-mono text-slate-500">
            1.
          </span>
          <span>
            <strong className="text-slate-100">Tell us about your business.</strong> Your location,
            stage and funding goal. It takes about five minutes.
          </span>
        </li>
        <li className="flex gap-2">
          <span aria-hidden="true" className="font-mono text-slate-500">
            2.
          </span>
          <span>
            <strong className="text-slate-100">See what you qualify for.</strong> We show only
            grants you do not pay back. We filter by your place and your trade.
          </span>
        </li>
        <li className="flex gap-2">
          <span aria-hidden="true" className="font-mono text-slate-500">
            3.
          </span>
          <span>
            <strong className="text-slate-100">Add your evidence.</strong> Put the documents that
            prove your costs and claims in the Vault.
          </span>
        </li>
        <li className="flex gap-2">
          <span aria-hidden="true" className="font-mono text-slate-500">
            4.
          </span>
          <span>
            <strong className="text-slate-100">Build the budget.</strong> Add your costs first. Then
            the summary can state the amount you ask for.
          </span>
        </li>
        <li className="flex gap-2">
          <span aria-hidden="true" className="font-mono text-slate-500">
            5.
          </span>
          <span>
            <strong className="text-slate-100">Draft, then summarize.</strong> Write the main text
            first. Then write the executive summary last. You submit through the funder&apos;s own
            portal.
          </span>
        </li>
      </ol>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onStart}
          className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold hover:bg-blue-500"
        >
          {signedIn ? "Add your business profile" : "Sign in and add your profile"}
        </button>
        <button
          type="button"
          onClick={onBrowse}
          className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-bold text-slate-200 hover:border-slate-500"
        >
          Browse grants first
        </button>
      </div>

      <p className="text-[11px] text-slate-500">
        You press Submit. The app never submits an application on its own. It does not sign anything
        or connect to your bank. You review every draft before you send it.
      </p>
    </section>
  );
}
