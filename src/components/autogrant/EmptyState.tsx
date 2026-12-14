import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * One clear next step when a list is empty. The title is a paragraph, not a
 * heading, so a page keeps its own heading structure.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  tone = "light",
  className,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
  tone?: "light" | "dark";
  className?: string;
}) {
  const dark = tone === "dark";
  return (
    <section
      className={cn(
        "rounded-xl border border-dashed p-6 text-center",
        dark
          ? "border-teal-700 bg-[#062e2f] text-teal-100"
          : "border-slate-300 bg-white text-slate-900",
        className,
      )}
    >
      <span
        className={cn(
          "mx-auto grid h-11 w-11 place-items-center rounded-full",
          dark ? "bg-teal-950 text-teal-200" : "bg-teal-50 text-teal-700",
        )}
        aria-hidden
      >
        <Icon className="h-5 w-5" />
      </span>
      <p className="mt-3 text-sm font-bold">{title}</p>
      <p
        className={cn(
          "mx-auto mt-1 max-w-md text-xs leading-relaxed",
          dark ? "text-teal-200/70" : "text-slate-600",
        )}
      >
        {description}
      </p>
      {action ? <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </section>
  );
}
