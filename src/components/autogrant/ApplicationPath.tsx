import { ArrowRight, Check } from "lucide-react";
import type { ApplicationStep, ApplicationStepKey } from "@/lib/application-path";

/**
 * The persistent guide above every workspace page. It names the next action,
 * gives one button to start it, and shows the whole path with done marks.
 */
export function ApplicationPath({
  steps,
  onOpen,
  activeGrantTitle,
}: {
  steps: ApplicationStep[];
  onOpen: (key: ApplicationStepKey) => void;
  /** The grant already chosen, so the later steps say what they build. */
  activeGrantTitle?: string;
}) {
  const current = steps.find((step) => step.status === "current");
  const namesGrant =
    Boolean(activeGrantTitle) &&
    current !== undefined &&
    !["profile", "grant"].includes(current.key);

  return (
    <section
      aria-labelledby="application-path-title"
      className="ag-hero-glow rounded-2xl border border-brass/30 bg-forest p-4 text-paper shadow-[0_18px_40px_-30px_rgba(10,46,35,0.8)] sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-brass-pale">
            Your application path
          </p>
          <h2
            id="application-path-title"
            className="mt-1 font-headline text-lg font-bold tracking-tight text-paper"
          >
            {current ? `Next: ${current.label}` : "Application complete"}
          </h2>
          {namesGrant ? (
            <p className="mt-1 text-xs font-semibold text-brass-pale">Grant: {activeGrantTitle}</p>
          ) : null}
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-paper/75">
            {current
              ? current.description
              : "You recorded a result for this application. Keep it for your files."}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onOpen(current?.key ?? "track")}
          className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg bg-brass px-4 py-2 text-xs font-bold text-forest transition hover:bg-brass-pale"
        >
          {current ? "Continue" : "Open tracker"}
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>

      <ol className="mt-4 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Application steps">
        {steps.map((step, index) => (
          <li key={step.key} className="shrink-0">
            <button
              type="button"
              onClick={() => onOpen(step.key)}
              disabled={step.status === "next"}
              aria-current={step.status === "current" ? "step" : undefined}
              title={step.status === "next" ? "Finish the earlier steps first" : step.label}
              className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                step.status === "current"
                  ? "border-brass bg-brass text-forest"
                  : step.status === "done"
                    ? "border-brass/40 bg-white/10 text-brass-pale hover:bg-white/15"
                    : "cursor-not-allowed border-white/15 bg-white/5 text-paper/40"
              }`}
            >
              <span
                aria-hidden
                className={`flex h-4 w-4 items-center justify-center rounded-full text-[9px] ${
                  step.status === "done"
                    ? "bg-brass text-forest"
                    : step.status === "current"
                      ? "bg-forest text-brass-pale"
                      : "bg-white/10 text-paper/40"
                }`}
              >
                {step.status === "done" ? <Check className="h-2.5 w-2.5" /> : index + 1}
              </span>
              {step.shortLabel}
            </button>
          </li>
        ))}
      </ol>
      <p className="mt-2 hidden text-[11px] text-paper/65 sm:block">
        AutoGrant checks the funder history for you. Last of all, write the executive summary.
        AutoGrant builds the package; you submit in the funder&apos;s portal.
      </p>
    </section>
  );
}
