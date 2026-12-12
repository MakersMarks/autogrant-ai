import { useEffect, useMemo, useRef, useState } from "react";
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

export function SmartMatchQuiz() {
  const {
    answer,
    answeredCount,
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
    questionCount,
    saving,
  } = useSmartYesNoQuiz();
  const [dragX, setDragX] = useState(0);
  const pointerStart = useRef<number | null>(null);
  const trackedStart = useRef(false);

  useEffect(() => {
    if (loading || trackedStart.current) return;
    trackedStart.current = true;
    trackLovableEvent("smart_match_quiz_started");
    trackEvent("quiz_started");
  }, [loading]);

  const stamp = useMemo(() => {
    if (dragX > 20) return "YES";
    if (dragX < -20) return "NO";
    return "";
  }, [dragX]);

  const finishSwipe = (clientX: number) => {
    if (pointerStart.current === null) return;
    const distance = clientX - pointerStart.current;
    pointerStart.current = null;
    setDragX(0);
    if (distance > 80) void answer("yes");
    else if (distance < -80) void answer("no");
  };

  if (loading) {
    // The server and the first client render show this block. It carries the
    // H1 and the page description, so a crawler reads a real page even before
    // the saved profile arrives from the browser.
    return (
      <main className="min-h-screen bg-slate-950 px-4 py-8 text-white">
        <JsonLd
          data={pageGraph({
            path: "/discover-profile",
            title: "Grant Match Quiz for Small Businesses",
            description: "Answer a few questions about your business and see grants that fit.",
          })}
        />
        <div className="mx-auto max-w-xl space-y-4">
          <p className="text-xs uppercase tracking-[0.2em] text-emerald-300">Smart match quiz</p>
          <h1 className="text-2xl font-bold">Discover grants that fit you</h1>
          <p className="text-sm text-slate-300">
            Answer a few questions about your business and see non-dilutive grants that fit.
            Loading…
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

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-8 text-white">
      <div className="mx-auto max-w-xl space-y-5">
        <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-[0.2em] text-emerald-300">Smart match quiz</p>
            <h1 className="mt-1 text-2xl font-bold">Discover grants that fit you</h1>
            <p className="mt-1 text-xs text-slate-400">
              This count covers current non-federal listings. Live Grants.gov opportunities are
              searched separately in your main feed.
            </p>
          </div>
          <div className="flex shrink-0 flex-row items-center gap-3 sm:flex-col sm:items-end sm:gap-2">
            {!setupIncomplete && (
              <span className="rounded-full border border-emerald-700 bg-emerald-950 px-3 py-1 text-xs font-bold text-emerald-200">
                {matchCount} non-federal matches
              </span>
            )}
            {/* Answering is optional. Without this the page had no way out until
                the last question, on a route with no workspace navigation. */}
            <a
              href="/"
              className="text-xs font-semibold text-slate-400 underline underline-offset-4 hover:text-slate-100"
            >
              Leave quiz
            </a>
          </div>
        </header>

        <p className="text-[11px] leading-relaxed text-slate-500">
          {guest
            ? "Your answers stay in this browser. An account is needed to save them, search the live federal feed and draft an application."
            : "Every answer saves to your profile as you go, so you can leave and come back. Nothing here is required to use the workspace."}
        </p>

        {matchCountError && (
          <p role="status" className="text-xs text-amber-300">
            {matchCountError}
          </p>
        )}

        {setupIncomplete ? (
          <section
            aria-labelledby="guest-setup-heading"
            className="space-y-4 rounded-3xl border border-slate-700 bg-slate-900 p-5 shadow-2xl sm:p-7"
          >
            <div>
              <h2 id="guest-setup-heading" className="text-lg font-bold">
                Start here: two questions
              </h2>
              <p className="mt-1 text-sm leading-6 text-slate-300">
                Pick your state and the kind of business you run. We count the checked programs that
                fit you, then you can answer more questions.
              </p>
            </div>
            <label className="block space-y-1 text-xs">
              <span className="block font-semibold text-slate-200">Your state</span>
              <select
                aria-label="Your state"
                value={guestSetup.state}
                onChange={(event) => chooseGuestSetup({ state: event.target.value })}
                className="w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-3 text-base text-white"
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
              <span className="block font-semibold text-slate-200">Kind of business</span>
              <select
                aria-label="Kind of business"
                value={guestSetup.businessKey}
                onChange={(event) => chooseGuestSetup({ businessKey: event.target.value })}
                className="w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-3 text-base text-white"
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
                <span className="block font-semibold text-slate-200">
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
                  className="w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-3 text-base text-white"
                />
                <span className="block text-[11px] text-slate-500">
                  We match your words to the closest trade, then use that trade&apos;s rules.
                </span>
              </label>
            )}
            <p className="text-[11px] text-slate-500">
              {setupIncomplete
                ? guestSetup.businessKey === OTHER_BUSINESS_KEY &&
                  guestSetup.businessDescription.trim().length < 2
                  ? "Type your business to start the questions."
                  : "The questions start when you pick both."
                : "Loading the checked programs that fit…"}
            </p>
          </section>
        ) : currentQuestion ? (
          <>
            <section
              aria-labelledby="smart-match-question"
              className="relative min-h-72 touch-pan-y select-none rounded-3xl border border-slate-700 bg-slate-900 p-7 shadow-2xl"
              style={{ transform: `translateX(${dragX}px) rotate(${dragX / 25}deg)` }}
              onPointerDown={(event) => {
                if (saving || currentQuestion.options) return;
                pointerStart.current = event.clientX;
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerMove={(event) => {
                if (pointerStart.current !== null) setDragX(event.clientX - pointerStart.current);
              }}
              onPointerUp={(event) => finishSwipe(event.clientX)}
              onPointerCancel={(event) => finishSwipe(event.clientX)}
            >
              {stamp && (
                <span
                  className={`absolute right-5 top-5 rounded border px-3 py-1 text-lg font-black ${
                    stamp === "YES"
                      ? "border-emerald-400 text-emerald-300"
                      : "border-slate-400 text-slate-300"
                  }`}
                >
                  {stamp}
                </span>
              )}
              <span className="text-xs font-bold uppercase text-slate-400">
                {currentQuestion.category}
              </span>
              <h2 id="smart-match-question" className="mt-6 text-2xl font-bold leading-tight">
                {currentQuestion.question}
              </h2>
              <p className="mt-5 text-sm leading-6 text-slate-300">{currentQuestion.helper}</p>
              <p className="absolute bottom-5 text-xs text-slate-500">
                Question {answeredCount + 1} · {questionCount} left
              </p>
            </section>

            {currentQuestion.options ? (
              <ChoiceAnswer
                key={currentQuestion.id}
                disabled={saving}
                question={currentQuestion}
                onAnswer={(values) => void answer(values)}
              />
            ) : (
              <div className="grid grid-cols-3 gap-3">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void answer("no")}
                  className="rounded-xl border border-red-900 bg-red-950 px-3 py-4 font-bold text-red-200 disabled:opacity-50"
                >
                  No
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void answer("skip")}
                  className="rounded-xl border border-slate-700 bg-slate-900 px-2 py-4 text-sm text-slate-300 disabled:opacity-50"
                >
                  Skip / Prefer not to say
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void answer("yes")}
                  className="rounded-xl border border-emerald-700 bg-emerald-700 px-3 py-4 font-bold text-white disabled:opacity-50"
                >
                  {saving ? "Saving…" : "Yes"}
                </button>
              </div>
            )}
            <button
              type="button"
              disabled={answeredCount === 0 || saving}
              onClick={goBack}
              className="w-full rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-300 disabled:opacity-40"
            >
              Back
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={finish}
              className="w-full rounded-lg border border-emerald-800 bg-emerald-950/40 px-3 py-2 text-sm font-semibold text-emerald-200 disabled:opacity-40"
            >
              Finish now and see my matches
            </button>
            {guest && (
              <button
                type="button"
                onClick={() =>
                  chooseGuestSetup({ state: "", businessKey: "", businessDescription: "" })
                }
                className="w-full text-xs font-semibold text-slate-400 underline underline-offset-4 hover:text-slate-100"
              >
                Change my state or business type
              </button>
            )}
          </>
        ) : (
          <section className="rounded-3xl border border-emerald-800 bg-slate-900 p-6 text-center sm:p-8">
            <h2 className="text-2xl font-bold">Your matches are ready</h2>
            <p className="mt-2 text-sm text-slate-300">
              {matchCount} checked non-federal programs match your answers. Federal results appear
              separately in your main feed.
            </p>
            {guest && guestMatches.length > 0 && (
              <>
                <p className="mt-4 text-xs text-slate-400">
                  Every checked program that fits, with its own deadline and the funder&apos;s page:
                </p>
                <ul className="mt-2 space-y-2 text-left">
                  {guestMatches.map((match) => (
                    <li
                      key={match.id}
                      className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-3"
                    >
                      <p className="text-sm font-semibold text-white">{match.title}</p>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {[match.funder, match.region].filter(Boolean).join(" · ")}
                      </p>
                      <p className="mt-1 text-xs font-semibold text-emerald-200">
                        {match.deadline}
                      </p>
                      {match.reason && (
                        <p className="mt-1 text-xs leading-relaxed text-slate-400">
                          {match.reason}
                        </p>
                      )}
                      {match.url && (
                        <a
                          href={match.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-2 inline-block text-xs font-semibold text-emerald-300 underline underline-offset-4"
                        >
                          Open the funder page
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {guest && guestMatches.length === 0 && (
              <p className="mt-4 text-sm text-slate-300">
                No checked program fits those answers yet. Try another state or business type.
              </p>
            )}
            {guest ? (
              <>
                <a
                  href={matchesHref}
                  className="mt-6 inline-flex w-full items-center justify-center rounded-xl bg-emerald-600 px-5 py-3 font-bold text-white sm:w-auto"
                >
                  See these programs
                </a>
                <p className="mt-4 text-xs text-slate-400">
                  The directory is open to look at.{" "}
                  <a
                    href="/?signin=1"
                    className="font-semibold text-slate-200 underline underline-offset-4"
                  >
                    Make an account
                  </a>{" "}
                  to save these answers and draft an application.
                </p>
              </>
            ) : (
              <a
                href="/"
                className="mt-6 inline-flex rounded-xl bg-emerald-600 px-5 py-3 font-bold text-white"
              >
                View My Matches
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
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Choose one</p>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            disabled={disabled}
            onClick={() => onAnswer([option.value])}
            className="w-full rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-left text-sm font-semibold text-slate-100 transition hover:border-emerald-600 disabled:opacity-50"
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
    <div className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
        Choose all that apply
      </p>
      {options.map((option) => {
        const active = picked.includes(option.value);
        return (
          <button
            key={option.value}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            onClick={() => toggle(option.value)}
            className={`w-full rounded-xl border px-4 py-3 text-left text-sm font-semibold transition disabled:opacity-50 ${
              active
                ? "border-emerald-500 bg-emerald-950 text-emerald-100"
                : "border-slate-700 bg-slate-900 text-slate-100 hover:border-emerald-600"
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
        className="w-full rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white disabled:opacity-40"
      >
        Continue
      </button>
    </div>
  );
}
