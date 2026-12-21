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
      className="ag-hero-glow space-y-4 rounded-2xl border border-brass/30 bg-forest p-5 text-paper shadow-[0_18px_40px_-30px_rgba(10,46,35,0.8)]"
    >
      <div>
        <p className="text-[11px] font-mono uppercase tracking-widest text-brass-pale">Start here</p>
        <h3 id="start-here-title" className="mt-1 text-lg font-bold text-paper">
          One profile, then you can start
        </h3>
        <p className="mt-1 text-xs text-paper/75">
          Each grant keeps its story, budget and files in one place. You never have to write the
          same answer twice.
        </p>
      </div>

      <ol className="space-y-2 text-xs text-paper/80">
        <li className="flex gap-2">
          <span aria-hidden="true" className="font-mono text-brass-pale">
            1.
          </span>
          <span>
            <strong className="text-paper">Tell us about your business.</strong> Your location,
            stage and funding goal. It takes about five minutes.
          </span>
        </li>
        <li className="flex gap-2">
          <span aria-hidden="true" className="font-mono text-brass-pale">
            2.
          </span>
          <span>
            <strong className="text-paper">See what you qualify for.</strong> We show only
            grants you do not pay back. We filter by your place and your trade.
          </span>
        </li>
        <li className="flex gap-2">
          <span aria-hidden="true" className="font-mono text-brass-pale">
            3.
          </span>
          <span>
            <strong className="text-paper">Add your evidence.</strong> Put the documents that
            prove your costs and claims in the Vault.
          </span>
        </li>
        <li className="flex gap-2">
          <span aria-hidden="true" className="font-mono text-brass-pale">
            4.
          </span>
          <span>
            <strong className="text-paper">Build the budget.</strong> Add your costs first. Then
            the summary can state the amount you ask for.
          </span>
        </li>
        <li className="flex gap-2">
          <span aria-hidden="true" className="font-mono text-brass-pale">
            5.
          </span>
          <span>
            <strong className="text-paper">Draft, then summarize.</strong> Write the main text
            first. Then write the executive summary last. You submit through the funder&apos;s own
            portal.
          </span>
        </li>
      </ol>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onStart}
          className="rounded-lg bg-brass px-4 py-2 text-xs font-bold text-forest transition hover:bg-brass-pale"
        >
          {signedIn ? "Add your business profile" : "Sign in and add your profile"}
        </button>
        <button
          type="button"
          onClick={onBrowse}
          className="rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-xs font-bold text-paper transition hover:border-brass hover:bg-brass-soft hover:text-forest"
        >
          Browse grants first
        </button>
      </div>

      <p className="text-[11px] text-paper/60">
        You press Submit. The app never submits an application on its own. It does not sign anything
        or connect to your bank. You review every draft before you send it.
      </p>
    </section>
  );
}
