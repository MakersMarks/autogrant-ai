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
      className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4"
    >
      <div>
        <h3 id="review-prompt-title" className="font-display text-sm font-bold text-slate-900">
          How is AutoGrant working for you?
        </h3>
        <p className="mt-1 text-xs text-slate-600">
          Rate how easy this workspace is to use. Then tell us what happened in 300 words or less.
          Sending opens a GitHub issue with your words already in it. You can edit it before you
          post.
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
                ? "border-teal-700 bg-teal-700 text-white"
                : "border-slate-300 bg-white text-slate-700 hover:border-teal-600"
            }`}
          >
            {value}
          </button>
        ))}
        <span className="text-[11px] text-slate-500">
          {rating ? `${rating} of 5 — ${RATING_LABELS[rating]}` : "1 = confusing · 5 = clear"}
        </span>
      </div>
      <div className="space-y-1">
        <label htmlFor="review-prompt-note" className="text-xs font-semibold text-slate-700">
          Tell us what&apos;s going on (300 words or less)
        </label>
        <textarea
          id="review-prompt-note"
          value={note}
          rows={4}
          placeholder="What worked. What got in the way. What you expected to happen instead."
          onChange={(event) => {
            setNote(limitReviewWords(event.target.value));
            setSent(false);
          }}
          className="w-full resize-y rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
        />
        <p
          role="status"
          aria-live="polite"
          className={`text-[11px] ${tooLong ? "text-amber-700" : "text-slate-500"}`}
        >
          {words} / {REVIEW_NOTE_MAX_WORDS} words
          {tooLong ? " — the limit; extra words were not kept." : ""}
        </p>
      </div>
      {sent ? (
        <p role="status" className="text-xs text-slate-600">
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
              ? "bg-amber-300 text-slate-900 hover:bg-amber-200"
              : "cursor-not-allowed border border-slate-300 text-slate-400"
          }`}
        >
          Send my review
        </a>
      )}
    </section>
  );
}
