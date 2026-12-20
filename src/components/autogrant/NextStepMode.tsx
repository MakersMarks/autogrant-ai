import { AUTOPILOT_REQUIREMENTS_SENTENCE } from "@/lib/autopilot-readiness";

type NextStepModeProps = {
  autopilot: boolean;
  signedIn: boolean;
  onEnable: () => void;
  onDisable: () => void;
};

/**
 * The Manual/Autopilot preference, which lives in Settings rather than the global
 * header: it only saves a preference and never acts on the applicant's behalf.
 */
export function NextStepMode({ autopilot, signedIn, onEnable, onDisable }: NextStepModeProps) {
  return (
    <section className="max-w-2xl space-y-3 rounded-lg border border-teal-800 bg-[#0b3d3a] p-4">
      <div>
        <h3 className="text-sm font-bold">Next-step mode</h3>
        <p className="text-xs text-teal-200/70">
          Manual is the default. It leaves every next step to you. To turn on Autopilot, you need{" "}
          {AUTOPILOT_REQUIREMENTS_SENTENCE}. Autopilot then highlights the next steps it suggests.
          It never submits an application for you. It never signs anything or contacts a funder.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-pressed={!autopilot}
          onClick={onDisable}
          className={`min-h-9 rounded px-3 py-1.5 text-xs font-bold ${!autopilot ? "bg-teal-900 text-white" : "text-teal-200/70"}`}
        >
          Manual
        </button>
        <button
          type="button"
          aria-pressed={autopilot}
          onClick={onEnable}
          className={`min-h-9 rounded px-3 py-1.5 text-xs font-bold ${autopilot ? "bg-teal-600 text-white" : "text-teal-200/70"}`}
        >
          Autopilot
        </button>
        <span className="text-[11px] text-teal-200/70">
          {autopilot ? "Autopilot preference is on." : "Manual mode is on."}
        </span>
      </div>
      {signedIn ? null : (
        <p className="text-[11px] text-amber-300">
          Sign in to turn Autopilot on. We save this choice to your profile, so it follows you to
          another device.
        </p>
      )}
    </section>
  );
}
