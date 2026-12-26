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
        <p className="text-[11px] font-mono uppercase tracking-widest text-brass-pale">
          Start here
        </p>
        <h3 id="start-here-title" className="mt-1 text-lg font-bold text-paper">
          One profile, then you can start
        </h3>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onStart}
          className="min-h-11 rounded-lg bg-brass px-4 py-2 text-xs font-bold text-forest transition hover:bg-brass-pale"
        >
          {signedIn ? "Add your business profile" : "Sign in and add your profile"}
        </button>
        <button
          type="button"
          onClick={onBrowse}
          className="min-h-11 rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-xs font-bold text-paper transition hover:border-brass hover:bg-brass-soft hover:text-forest"
        >
          Browse grants first
        </button>
      </div>
    </section>
  );
}
