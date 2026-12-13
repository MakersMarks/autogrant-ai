import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

/**
 * A collapsed bubble for a long explanation. A visitor sees one short line and
 * a "Learn more" bar; the detail opens on click. Built on <details>, so it works
 * without JavaScript and the keyboard reaches it.
 */
export function LearnMore({
  summary = "Learn more",
  children,
  tone = "light",
}: {
  summary?: string;
  children: ReactNode;
  tone?: "light" | "dark";
}) {
  const dark = tone === "dark";
  return (
    <details
      className={`group mt-3 rounded-xl border ${
        dark ? "border-teal-400/25 bg-teal-400/5" : "border-slate-200 bg-white"
      }`}
    >
      <summary
        className={`flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm font-semibold [&::-webkit-details-marker]:hidden ${
          dark ? "text-teal-100" : "text-slate-800"
        }`}
      >
        <span>{summary}</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 transition group-open:rotate-180 ${
            dark ? "text-teal-200" : "text-slate-500"
          }`}
          aria-hidden
        />
      </summary>
      <div
        className={`space-y-2 border-t px-4 py-3 text-sm leading-relaxed ${
          dark ? "border-teal-400/20 text-teal-50/80" : "border-slate-100 text-slate-600"
        }`}
      >
        {children}
      </div>
    </details>
  );
}
