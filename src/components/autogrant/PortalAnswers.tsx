import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { findBracketPlaceholders } from "@/lib/drafting/submission-checklist";

type AnswerSection = { title: string; body: string };

export type PortalAnswerLimit = {
  maxWords?: number;
  maxCharacters?: number;
  maxPages?: number;
};

/**
 * The portal copy-paste station.
 *
 * A funder's portal asks for answers in separate boxes, often with a word or
 * character limit. This panel shows each draft section as one answer box with a
 * live count and the funder's own question, so the founder can paste it into the
 * form without cutting it by hand. Edits here change the draft, so the two never
 * disagree.
 *
 * A bracket is a fact only the founder can supply. The copy button stays locked
 * on that answer until the bracket is gone, the same rule the export uses.
 */
export function PortalAnswers({
  sections,
  limits,
  prompts,
  onChange,
}: {
  sections: readonly AnswerSection[];
  /** A published limit for a section title, when the notice states one. */
  limits?: Readonly<Record<string, PortalAnswerLimit>> | undefined;
  /** The funder's own wording for a section title, quoted from the notice. */
  prompts?: Readonly<Record<string, string>> | undefined;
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
    if (findBracketPlaceholders(body).length > 0) return;
    const limit = limits?.[title] ?? {};
    const bodyText = body.trim();
    const words = bodyText ? bodyText.split(/\s+/u).length : 0;
    const overWords = limit.maxWords !== undefined && words > limit.maxWords;
    const overCharacters =
      limit.maxCharacters !== undefined && bodyText.length > limit.maxCharacters;
    if (overWords || overCharacters) {
      toast.error("Shorten this answer before you copy.");
      return;
    }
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
        Open the funder's form next to this page. Copy each answer into the matching box. A limit
        shows only when the notice states one.
      </p>
      <div className="mt-3 space-y-3">
        {sections.map((section, index) => {
          const limit = limits?.[section.title] ?? {};
          const wordLimit = limit.maxWords;
          const characterLimit = limit.maxCharacters;
          const pageLimit = limit.maxPages;
          const question = prompts?.[section.title];
          const bodyText = section.body.trim();
          const words = bodyText ? bodyText.split(/\s+/u).length : 0;
          const characters = bodyText.length;
          const overWords = wordLimit !== undefined && words > wordLimit;
          const overCharacters = characterLimit !== undefined && characters > characterLimit;
          const brackets = findBracketPlaceholders(section.body);
          return (
            <div key={`${section.title}-${index}`} className="rounded-lg border border-border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold">{section.title}</p>
                <button
                  type="button"
                  onClick={() => void copy(section.title, section.body)}
                  disabled={brackets.length > 0 || overWords || overCharacters}
                  className="min-h-8 rounded-lg border border-border px-2.5 text-[11px] font-semibold hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {copied === section.title ? "Copied" : "Copy answer"}
                </button>
              </div>
              {question && question !== section.title.trim() ? (
                <p className="mt-1 text-xs text-foreground/80">The notice asks: “{question}”</p>
              ) : null}
              {brackets.length > 0 ? (
                <p className="mt-1 text-[11px] font-semibold text-destructive">
                  Fill {brackets.slice(0, 3).join(", ")} before you copy.
                </p>
              ) : null}
              {overWords || overCharacters ? (
                <p className="mt-1 text-[11px] font-semibold text-destructive">
                  Shorten this answer before you copy.
                </p>
              ) : null}
              <textarea
                aria-label={`Answer for ${section.title}`}
                value={section.body}
                onChange={(event) => onChange(index, event.target.value)}
                rows={6}
                className="mt-2 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm leading-relaxed focus:outline-none"
              />
              <p
                className={`mt-1 text-[11px] ${
                  overWords || overCharacters
                    ? "font-semibold text-destructive"
                    : "text-muted-foreground"
                }`}
              >
                {words}
                {wordLimit !== undefined ? ` / ${wordLimit}` : ""} words · {characters}
                {characterLimit !== undefined ? ` / ${characterLimit}` : ""} characters
                {overWords
                  ? ` · ${words - wordLimit!} words over the published limit`
                  : wordLimit !== undefined
                    ? ` · ${wordLimit - words} words left`
                    : ""}
                {overCharacters
                  ? ` · ${characters - characterLimit!} characters over the published limit`
                  : ""}
                {pageLimit !== undefined
                  ? ` · limit: ${pageLimit} ${pageLimit === 1 ? "page" : "pages"}`
                  : ""}
              </p>
            </div>
          );
        })}
      </div>
    </section>
  );
}
