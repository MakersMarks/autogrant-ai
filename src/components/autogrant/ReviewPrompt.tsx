import { useState } from "react";

import {
  countReviewWords,
  createReviewIssueUrl,
  limitReviewWords,
  REVIEW_NOTE_MAX_WORDS,
} from "@/lib/grant-feedback";

const RATING_LABELS: Record<number, string> = {
  1: "Confusing",
  2: "Hard to follow",
  3: "Workable",
  4: "Easy",
  5: "Clear",
};

type ReviewPromptProps = {
  page: string;
};

/**
 * Asks for an ease-of-use rating and up to 300 words of written feedback, then
 * turns it into a prefilled GitHub issue. Nothing is sent from the page: the
 * applicant reads and edits the issue before posting, so a review never leaves
 * the browser on its own.
 */
export function ReviewPrompt({ page }: ReviewPromptProps) {
  const [rating, setRating] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [sent, setSent] = useState(false);
  const words = countReviewWords(note);
  const tooLong = words >= REVIEW_NOTE_MAX_WORDS;
  const canSend = rating !== null || note.trim().length > 0;
  const href = canSend ? createReviewIssueUrl({ rating, note, page }) : undefined;

  return (
    <section
      aria-labelledby="review-prompt-title"
      className="space-y-3 rounded-xl border border-slate-800 bg-slate-900 p-4"
    >
      <div>
        <h3 id="review-prompt-title" className="text-sm font-bold">
          How is AutoGrant working for you?
        </h3>
        <p className="mt-1 text-xs text-slate-400">
          Rate how easy this workspace is to use, and tell us what is going on in 300 words or less.
          Sending one opens a prefilled GitHub issue you can edit before posting.
        </p>
      </div>
      <div
        role="group"
        aria-label="Rate this workspace from 1 (confusing) to 5 (clear)"
        className="flex flex-wrap items-center gap-2"
      >
        {[1, 2, 3, 4, 5].map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={rating === value}
            onClick={() => {
              setRating(value);
              setSent(false);
            }}
            className={`h-8 w-8 rounded-lg border text-xs font-bold ${
              rating === value
                ? "border-emerald-600 bg-emerald-600 text-white"
                : "border-slate-700 text-slate-300 hover:border-slate-500"
            }`}
          >
            {value}
          </button>
        ))}
        <span className="text-[11px] text-slate-400">
          {rating ? `${rating} of 5 — ${RATING_LABELS[rating]}` : "1 = confusing · 5 = clear"}
        </span>
      </div>
      <div className="space-y-1">
        <label htmlFor="review-prompt-note" className="text-xs font-semibold text-slate-200">
          Tell us what&apos;s going on (300 words or less)
        </label>
        <textarea
          id="review-prompt-note"
          value={note}
          rows={4}
          placeholder="What worked, what got in the way, and what you expected to happen instead."
          onChange={(event) => {
            setNote(limitReviewWords(event.target.value));
            setSent(false);
          }}
          className="w-full resize-y rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
        />
        <p
          role="status"
          aria-live="polite"
          className={`text-[11px] ${tooLong ? "text-amber-300" : "text-slate-400"}`}
        >
          {words} / {REVIEW_NOTE_MAX_WORDS} words
          {tooLong ? " — the limit; extra words were not kept." : ""}
        </p>
      </div>
      {sent ? (
        <p role="status" className="text-xs text-emerald-300">
          Thanks — finish posting the issue in the tab that just opened.
        </p>
      ) : (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          aria-disabled={!canSend}
          onClick={(event) => {
            if (!canSend) {
              event.preventDefault();
              return;
            }
            setSent(true);
          }}
          className={`inline-flex rounded-lg px-3 py-2 text-xs font-bold ${
            canSend
              ? "bg-blue-600 text-white hover:bg-blue-500"
              : "cursor-not-allowed border border-slate-700 text-slate-500"
          }`}
        >
          Send my review
        </a>
      )}
    </section>
  );
}
