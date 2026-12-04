import { AUTOPILOT_REQUIREMENTS_SENTENCE } from "@/lib/autopilot-readiness";

type NextStepModeProps = {
  autopilot: boolean;
  signedIn?: boolean;
  onEnable: () => void;
  onDisable: () => void;
};

/**
 * The Manual/Autopilot preference, which lives in Settings rather than the global
 * header: it only saves a preference and never acts on the applicant's behalf.
 */
export function NextStepMode({
  autopilot,
  signedIn = true,
  onEnable,
  onDisable,
}: NextStepModeProps) {
  return (
    <section className="max-w-2xl space-y-3 rounded-lg border border-slate-800 bg-slate-900 p-4">
      <div>
        <h3 className="text-sm font-bold">Next-step mode</h3>
        <p className="text-xs text-slate-400">
          Manual is the default and leaves every next step to you. Turning Autopilot on needs{" "}
          {AUTOPILOT_REQUIREMENTS_SENTENCE}; it then highlights suggested next steps. It never
          submits an application, signs anything, or contacts a funder.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-pressed={!autopilot}
          onClick={onDisable}
          className={`px-2.5 py-1.5 rounded text-xs font-bold ${!autopilot ? "bg-slate-700 text-white" : "text-slate-400"}`}
        >
          Manual
        </button>
        <button
          type="button"
          aria-pressed={autopilot}
          onClick={onEnable}
          className={`px-2.5 py-1.5 rounded text-xs font-bold ${autopilot ? "bg-emerald-600 text-white" : "text-slate-400"}`}
        >
          Autopilot
        </button>
        <span className="text-[11px] text-slate-400">
          {autopilot ? "Autopilot preference is on." : "Manual mode is on."}
        </span>
      </div>
      {signedIn ? null : (
        <p className="text-[11px] text-amber-300">
          Sign in to turn Autopilot on. The preference is saved to your profile, so it follows you
          to another device.
        </p>
      )}
    </section>
  );
}
