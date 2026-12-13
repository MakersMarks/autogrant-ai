import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

type AnswerSection = { title: string; body: string };

/**
 * The portal copy-paste station.
 *
 * A funder's portal asks for answers in separate boxes, often with a word limit.
 * This panel shows each draft section as one answer box with a live word and
 * character count, so the founder can paste it into the form without cutting it
 * by hand. Edits here change the draft, so the two never disagree.
 */
export function PortalAnswers({
  sections,
  wordLimits,
  onChange,
}: {
  sections: readonly AnswerSection[];
  /** A published word limit for a section title, when the notice states one. */
  wordLimits?: Readonly<Record<string, number>> | undefined;
  onChange: (index: number, body: string) => void;
}) {
  const [copied, setCopied] = useState<string>("");
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  const copy = async (title: string, body: string) => {
    try {
      await navigator.clipboard.writeText(body.trim());
      setCopied(title);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(""), 2000);
    } catch {
      toast.error(`Could not copy ${title}`);
    }
  };

  if (sections.length === 0) return null;

  return (
    <section
      aria-labelledby="portal-answers-heading"
      className="rounded-xl border border-primary/30 bg-background p-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 id="portal-answers-heading" className="text-sm font-bold">
          Portal answers — copy one box at a time
        </h4>
        <span className="text-[11px] text-muted-foreground">
          {sections.length} {sections.length === 1 ? "answer" : "answers"}
        </span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Open the funder's form next to this page. Copy each answer into the matching box. A word
        limit appears only when the notice states one.
      </p>
      <div className="mt-3 space-y-3">
        {sections.map((section, index) => {
          const limit = wordLimits?.[section.title];
          const words = section.body.trim() ? section.body.trim().split(/\s+/u).length : 0;
          const over = typeof limit === "number" && words > limit;
          return (
            <div key={`${section.title}-${index}`} className="rounded-lg border border-border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold">{section.title}</p>
                <button
                  type="button"
                  onClick={() => void copy(section.title, section.body)}
                  className="min-h-8 rounded-lg border border-border px-2.5 text-[11px] font-semibold hover:bg-muted"
                >
                  {copied === section.title ? "Copied" : "Copy answer"}
                </button>
              </div>
              <textarea
                aria-label={`Answer for ${section.title}`}
                value={section.body}
                onChange={(event) => onChange(index, event.target.value)}
                rows={6}
                className="mt-2 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm leading-relaxed focus:outline-none"
              />
              <p
                className={`mt-1 text-[11px] ${over ? "font-semibold text-destructive" : "text-muted-foreground"}`}
              >
                {words}
                {typeof limit === "number" ? ` / ${limit}` : ""} words · {section.body.length}{" "}
                characters
                {over
                  ? ` · ${words - limit} words over the published limit`
                  : typeof limit === "number"
                    ? ` · ${limit - words} words left`
                    : ""}
              </p>
            </div>
          );
        })}
      </div>
    </section>
  );
}
