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
      className="rounded-2xl border border-teal-200/80 bg-gradient-to-br from-teal-50/80 to-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-teal-700">
            Your application path
          </p>
          <h2
            id="application-path-title"
            className="mt-1 font-display text-lg font-bold tracking-tight text-slate-900"
          >
            {current ? `Next: ${current.label}` : "Application complete"}
          </h2>
          {namesGrant ? (
            <p className="mt-1 text-xs font-semibold text-teal-900">Grant: {activeGrantTitle}</p>
          ) : null}
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-600">
            {current
              ? current.description
              : "You recorded a result for this application. Keep it for your files."}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onOpen(current?.key ?? "track")}
          className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-bold text-white transition hover:bg-teal-600"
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
                  ? "border-amber-400 bg-amber-100 text-[#0b3d3a]"
                  : step.status === "done"
                    ? "border-teal-200 bg-white text-teal-800 hover:border-teal-300"
                    : "cursor-not-allowed border-slate-200 bg-white/70 text-slate-400"
              }`}
            >
              <span
                aria-hidden
                className={`flex h-4 w-4 items-center justify-center rounded-full text-[9px] ${
                  step.status === "done"
                    ? "bg-teal-700 text-white"
                    : step.status === "current"
                      ? "bg-amber-300 text-slate-900"
                      : "bg-slate-100 text-slate-500"
                }`}
              >
                {step.status === "done" ? <Check className="h-2.5 w-2.5" /> : index + 1}
              </span>
              {step.shortLabel}
            </button>
          </li>
        ))}
      </ol>
      <p className="mt-2 hidden text-[11px] text-slate-500 sm:block">
        AutoGrant checks the funder history for you. Last of all, write the executive summary.
        AutoGrant builds the package; you submit in the funder&apos;s portal.
      </p>
    </section>
  );
}
