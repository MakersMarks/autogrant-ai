import { useState } from "react";

import { createReviewIssueUrl } from "@/lib/grant-feedback";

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
 * Asks for an ease-of-use rating and turns it into a prefilled GitHub issue.
 * Nothing is sent from the page: the applicant reads and edits the issue before
 * posting it, so a review never leaves the browser on its own.
 */
export function ReviewPrompt({ page }: ReviewPromptProps) {
  const [rating, setRating] = useState<number | null>(null);
  const [sent, setSent] = useState(false);
  const href = rating ? createReviewIssueUrl({ rating, page }) : undefined;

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
          Rate how easy this workspace is to use. Reviews decide what we simplify next; sending one
          opens a prefilled GitHub issue you can edit before posting.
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
      {sent ? (
        <p role="status" className="text-xs text-emerald-300">
          Thanks — finish posting the issue in the tab that just opened.
        </p>
      ) : (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          aria-disabled={!rating}
          onClick={(event) => {
            if (!rating) {
              event.preventDefault();
              return;
            }
            setSent(true);
          }}
          className={`inline-flex rounded-lg px-3 py-2 text-xs font-bold ${
            rating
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
