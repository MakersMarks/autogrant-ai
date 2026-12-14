import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export type JourneyStep = {
  label: string;
  done?: boolean;
  onClick?: () => void;
};

/** A compact stepper: numbered dots with one short label under each dot. */
export function JourneyStepper({
  steps,
  active,
  label,
  tone = "light",
  className,
}: {
  steps: JourneyStep[];
  active: number;
  label: string;
  tone?: "light" | "dark";
  className?: string;
}) {
  const dark = tone === "dark";
  return (
    <ol
      aria-label={label}
      className={cn("grid w-full gap-1", className)}
      style={{ gridTemplateColumns: `repeat(${Math.max(steps.length, 1)}, minmax(0, 1fr))` }}
    >
      {steps.map((step, index) => {
        const complete = step.done === true || index < active;
        const current = index === active;
        const content = (
          <>
            <span
              className={cn(
                "grid h-6 w-6 place-items-center rounded-full border text-[11px] font-bold",
                complete
                  ? dark
                    ? "border-teal-400 bg-teal-400 text-[#062e2f]"
                    : "border-teal-700 bg-teal-700 text-white"
                  : current
                    ? dark
                      ? "border-amber-300 bg-amber-300 text-[#062e2f]"
                      : "border-teal-700 bg-teal-50 text-teal-800"
                    : dark
                      ? "border-teal-800 text-teal-200/60"
                      : "border-slate-300 text-slate-400",
              )}
              aria-hidden
            >
              {complete ? <Check className="h-3.5 w-3.5" /> : index + 1}
            </span>
            <span
              className={cn(
                "max-w-full text-[10px] font-semibold leading-tight",
                current
                  ? dark
                    ? "text-amber-200"
                    : "text-teal-900"
                  : dark
                    ? "text-teal-200/70"
                    : "text-slate-500",
              )}
            >
              {step.label}
            </span>
          </>
        );
        const shell = "flex min-w-0 flex-col items-center gap-1 rounded-lg px-0.5 py-1 text-center";
        return (
          <li key={step.label} className="min-w-0">
            {step.onClick ? (
              <button
                type="button"
                onClick={step.onClick}
                aria-current={current ? "step" : undefined}
                className={cn(shell, "w-full cursor-pointer")}
              >
                {content}
              </button>
            ) : (
              <div aria-current={current ? "step" : undefined} className={cn(shell, "w-full")}>
                {content}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
