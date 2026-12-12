import { useEffect, useRef, useState } from "react";
import { useSmartYesNoQuiz } from "@/hooks/useSmartYesNoQuiz";
import { trackLovableEvent } from "@/lib/lovable-error-reporting";
import { trackEvent } from "@/lib/analytics/tracker";
import { JsonLd } from "@/components/marketing/JsonLd";
import { pageGraph } from "@/lib/seo";
import type { YesNoQuestion } from "@/data/yesNoQuestionBank";
import { US_STATE_OPTIONS } from "@/lib/intake-choices";
import {
  OTHER_BUSINESS_KEY,
  OTHER_BUSINESS_LABEL,
  sortedBusinessOptions,
} from "@/lib/grants/preview-fit";

/**
 * The grant match quiz.
 *
 * One question fills one screen, with the answers on the same card, so a phone
 * shows the question and every answer without scrolling. The palette is the
 * landing page's: deep teal, teal panels, amber for the one action that moves
 * forward. Ten questions cover the facts that decide a match, then at most six
 * deeper questions on the paths the visitor matched.
 */
export function SmartMatchQuiz() {
  const {
    answer,
    answeredCount,
    coreAnswered,
    coreTotal,
    currentQuestion,
    finish,
    goBack,
    loading,
    matchCount,
    matchCountError,
    guest,
    guestMatches = [],
    guestReady,
    guestSetup = { state: "", businessKey: "", businessDescription: "" },
    chooseGuestSetup,
    saving,
  } = useSmartYesNoQuiz();
  const trackedStart = useRef(false);

  useEffect(() => {
    if (loading || trackedStart.current) return;
    trackedStart.current = true;
    trackLovableEvent("smart_match_quiz_started");
    trackEvent("quiz_started");
  }, [loading]);

  if (loading) {
    // The server and the first client render show this block. It carries the
    // H1 and the page description, so a crawler reads a real page even before
    // the saved profile arrives from the browser.
    return (
      <main className="min-h-screen bg-[#062e2f] px-4 py-10 text-white">
        <JsonLd
          data={pageGraph({
            path: "/discover-profile",
            title: "Grant Match Quiz for Small Businesses",
            description: "Answer a few questions about your business and see grants that fit.",
          })}
        />
        <div className="mx-auto max-w-lg space-y-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-amber-300">
            Grant match quiz
          </p>
          <h1 className="font-display text-2xl font-bold">See which grants fit your business</h1>
          <p className="text-sm text-teal-50/75">
            Ten short questions. No account needed. Loading…
          </p>
        </div>
      </main>
    );
  }

  const matchesHref = `/?try=1&business=${encodeURIComponent(
    guestSetup.businessKey,
  )}&state=${encodeURIComponent(guestSetup.state)}${
    guestSetup.businessKey === OTHER_BUSINESS_KEY && guestSetup.businessDescription.trim()
      ? `&businessText=${encodeURIComponent(guestSetup.businessDescription.trim())}`
      : ""
  }`;
  const setupIncomplete = guest && !guestReady;
  const onCoreQuestion = currentQuestion && !currentQuestion.parentTag;
  const progress = Math.round(((onCoreQuestion ? coreAnswered : coreTotal) / coreTotal) * 100);

  return (
    <main className="min-h-screen bg-[#062e2f] text-white">
      <div className="mx-auto flex min-h-screen w-full max-w-lg flex-col px-4 pb-5 pt-4 sm:pt-8">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-amber-300">
              Grant match quiz
            </p>
            {!setupIncomplete && (
              <p className="mt-1 text-xs text-teal-100/70">
                <span className="font-bold text-white">{matchCount}</span> checked programs match so
                far
              </p>
            )}
          </div>
          {/* Answering is optional. The exit stays on one short link. */}
          <a
            href="/"
            className="shrink-0 rounded-full border border-teal-700 px-3 py-1.5 text-xs font-semibold text-teal-50"
          >
            Leave
          </a>
        </header>

        {matchCountError && (
          <p role="status" className="mt-2 text-xs text-amber-300">
            {matchCountError}
          </p>
        )}

        {setupIncomplete ? (
          <section
            aria-labelledby="guest-setup-heading"
            className="mt-4 space-y-3 rounded-2xl border border-teal-800 bg-[#0b3d3a] p-4 sm:p-5"
          >
            <div>
              <h1 id="guest-setup-heading" className="font-display text-xl font-bold">
                Two things first
              </h1>
              <p className="mt-1 text-sm leading-6 text-teal-50/75">
                Pick your state and the kind of business you run. Then ten short questions, about
                two minutes.
              </p>
            </div>
            <label className="block space-y-1 text-xs">
              <span className="block font-semibold text-teal-100">Your state</span>
              <select
                aria-label="Your state"
                value={guestSetup.state}
                onChange={(event) => chooseGuestSetup({ state: event.target.value })}
                className="w-full rounded-lg border border-teal-700 bg-[#062e2f] px-3 py-2.5 text-base text-white"
              >
                <option value="">Choose your state</option>
                {US_STATE_OPTIONS.map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1 text-xs">
              <span className="block font-semibold text-teal-100">Kind of business</span>
              <select
                aria-label="Kind of business"
                value={guestSetup.businessKey}
                onChange={(event) => chooseGuestSetup({ businessKey: event.target.value })}
                className="w-full rounded-lg border border-teal-700 bg-[#062e2f] px-3 py-2.5 text-base text-white"
              >
                <option value="">Choose a business type</option>
                {sortedBusinessOptions().map((type) => (
                  <option key={type.key} value={type.key}>
                    {type.label}
                  </option>
                ))}
                <option value={OTHER_BUSINESS_KEY}>{OTHER_BUSINESS_LABEL}</option>
              </select>
            </label>
            {guestSetup.businessKey === OTHER_BUSINESS_KEY && (
              <label className="block space-y-1 text-xs">
                <span className="block font-semibold text-teal-100">
                  Your business, in your own words
                </span>
                <input
                  type="text"
                  aria-label="Your business, in your own words"
                  value={guestSetup.businessDescription}
                  maxLength={80}
                  onChange={(event) =>
                    chooseGuestSetup({ businessDescription: event.target.value })
                  }
                  placeholder="e.g. mobile dog grooming or HVAC repair"
                  className="w-full rounded-lg border border-teal-700 bg-[#062e2f] px-3 py-2.5 text-base text-white"
                />
                <span className="block text-[11px] text-teal-100/60">
                  We match your words to the closest trade, then use that trade&apos;s rules.
                </span>
              </label>
            )}
            <p className="text-[11px] text-teal-100/60">
              {guestSetup.businessKey === OTHER_BUSINESS_KEY &&
              guestSetup.businessDescription.trim().length < 2
                ? "Type your business to start."
                : "The questions start when you pick both."}
            </p>
          </section>
        ) : currentQuestion ? (
          <>
            <div className="mt-4">
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.14em] text-teal-200/70">
                <span className="truncate">{currentQuestion.category}</span>
                <span className="shrink-0 pl-2">
                  {onCoreQuestion
                    ? `${Math.min(coreAnswered + 1, coreTotal)} of ${coreTotal}`
                    : "Extra"}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-teal-950">
                <div
                  className="h-full rounded-full bg-amber-300 transition-all"
                  style={{ width: `${Math.max(6, Math.min(100, progress))}%` }}
                />
              </div>
            </div>

            <section
              aria-labelledby="smart-match-question"
              className="mt-3 rounded-2xl border border-teal-800 bg-[#0b3d3a] p-4 sm:p-5"
            >
              <h1
                id="smart-match-question"
                className="font-display text-xl font-bold leading-snug sm:text-2xl"
              >
                {currentQuestion.question}
              </h1>
              <p className="mt-1.5 text-sm leading-6 text-teal-50/75">{currentQuestion.helper}</p>

              <div className="mt-4">
                {currentQuestion.options ? (
                  <ChoiceAnswer
                    key={currentQuestion.id}
                    disabled={saving}
                    question={currentQuestion}
                    onAnswer={(values) => void answer(values)}
                  />
                ) : (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void answer("no")}
                        className="rounded-xl border border-teal-700 bg-transparent px-4 py-3 text-sm font-semibold text-teal-50 disabled:opacity-50"
                      >
                        No
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void answer("yes")}
                        className="rounded-xl bg-amber-300 px-4 py-3 text-sm font-bold text-slate-900 disabled:opacity-50"
                      >
                        {saving ? "Saving…" : "Yes"}
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void answer("skip")}
                      className="w-full py-1 text-xs font-medium text-teal-100/60 underline underline-offset-4"
                    >
                      Prefer not to say
                    </button>
                  </div>
                )}
              </div>
            </section>

            <footer className="mt-3 flex items-center justify-between gap-3 text-sm">
              <button
                type="button"
                disabled={answeredCount === 0 || saving}
                onClick={goBack}
                className="text-teal-100/80 underline underline-offset-4 disabled:opacity-40"
              >
                Back
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={finish}
                className="font-semibold text-amber-300 underline underline-offset-4 disabled:opacity-40"
              >
                See my matches
              </button>
            </footer>
            {guest && (
              <button
                type="button"
                onClick={() =>
                  chooseGuestSetup({ state: "", businessKey: "", businessDescription: "" })
                }
                className="mt-3 self-start text-[11px] font-semibold text-teal-100/60 underline underline-offset-4"
              >
                Change my state or business type
              </button>
            )}
          </>
        ) : (
          <section className="mt-4 rounded-2xl border border-teal-800 bg-[#0b3d3a] p-5 text-center">
            <h1 className="font-display text-2xl font-bold">Your matches</h1>
            <p className="mt-1.5 text-sm text-teal-50/80">
              {matchCount} checked programs fit your answers. A match is not a funding decision; the
              funder decides.
            </p>
            {guest && guestMatches.length > 0 && (
              <ul className="mt-3 space-y-2 text-left">
                {guestMatches.map((match) => (
                  <li key={match.id} className="rounded-xl border border-teal-800 bg-[#062e2f] p-3">
                    <p className="text-sm font-semibold text-white">{match.title}</p>
                    <p className="mt-0.5 text-xs text-teal-100/70">
                      {[match.funder, match.region].filter(Boolean).join(" · ")}
                    </p>
                    <p className="mt-1 text-xs font-semibold text-amber-200">{match.deadline}</p>
                    {match.reason && (
                      <p className="mt-1 text-xs leading-relaxed text-teal-100/70">
                        {match.reason}
                      </p>
                    )}
                    {match.url && (
                      <a
                        href={match.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1.5 inline-block text-xs font-semibold text-teal-200 underline underline-offset-4"
                      >
                        Open the funder page
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {guest && guestMatches.length === 0 && (
              <p className="mt-3 text-sm text-teal-50/80">
                No checked program fits those answers yet. Try another state or business type.
              </p>
            )}
            {guest ? (
              <>
                <a
                  href={matchesHref}
                  className="mt-4 inline-flex w-full items-center justify-center rounded-xl bg-amber-300 px-5 py-3 font-bold text-slate-900"
                >
                  See these programs
                </a>
                <p className="mt-3 text-xs text-teal-100/70">
                  The directory is free to look at.{" "}
                  <a
                    href="/?signin=1"
                    className="font-semibold text-white underline underline-offset-4"
                  >
                    Make an account
                  </a>{" "}
                  to save these answers and draft an application.
                </p>
              </>
            ) : (
              <a
                href="/"
                className="mt-4 inline-flex w-full items-center justify-center rounded-xl bg-amber-300 px-5 py-3 font-bold text-slate-900"
              >
                View my matches
              </a>
            )}
          </section>
        )}
      </div>
    </main>
  );
}

/**
 * A choice question, for facts that are not a Yes or a No. One answer, or
 * several when the question allows it: a Black woman is both, and the quiz must
 * let her say so once instead of asking a second 51% question.
 */
function ChoiceAnswer({
  question,
  disabled,
  onAnswer,
}: {
  question: YesNoQuestion;
  disabled: boolean;
  onAnswer: (values: string[]) => void;
}) {
  const options = question.options ?? [];
  const limit = question.maxSelections ?? 1;
  const [picked, setPicked] = useState<string[]>([]);

  if (limit <= 1) {
    return (
      <div className="grid gap-1">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            disabled={disabled}
            onClick={() => onAnswer([option.value])}
            className="w-full rounded-lg border border-teal-700 px-3 py-2 text-left text-sm font-semibold text-teal-50 transition hover:border-amber-300 disabled:opacity-50"
          >
            {option.label}
          </button>
        ))}
      </div>
    );
  }

  const toggle = (value: string) => {
    setPicked((current) => {
      if (value === "none") return current.includes("none") ? [] : ["none"];
      const rest = current.filter((item) => item !== "none");
      if (rest.includes(value)) return rest.filter((item) => item !== value);
      if (rest.length >= limit) return rest;
      return [...rest, value];
    });
  };

  return (
    <div className="grid gap-1">
      {options.map((option) => {
        const active = picked.includes(option.value);
        return (
          <button
            key={option.value}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            onClick={() => toggle(option.value)}
            className={`w-full rounded-lg border px-3 py-2 text-left text-sm font-semibold transition disabled:opacity-50 ${
              active
                ? "border-amber-300 bg-amber-300/10 text-amber-100"
                : "border-teal-700 text-teal-50 hover:border-amber-300"
            }`}
          >
            {option.label}
            {active ? <span aria-hidden="true"> ✓</span> : null}
          </button>
        );
      })}
      <button
        type="button"
        disabled={disabled || picked.length === 0}
        onClick={() => onAnswer(picked)}
        className="mt-1 w-full rounded-lg bg-amber-300 px-4 py-3 text-sm font-bold text-slate-900 disabled:opacity-40"
      >
        Continue
      </button>
    </div>
  );
}
