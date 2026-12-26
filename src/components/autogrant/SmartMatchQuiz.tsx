import { useEffect, useRef, useState } from "react";
import { CheckCircle2, X } from "lucide-react";
import { useSmartYesNoQuiz, type GuestMatch } from "@/hooks/useSmartYesNoQuiz";
import { trackLovableEvent } from "@/lib/lovable-error-reporting";
import { trackEvent } from "@/lib/analytics/tracker";
import { JsonLd } from "@/components/marketing/JsonLd";
import { JourneyStepper } from "./JourneyStepper";
import { pageGraph } from "@/lib/seo";
import type { YesNoQuestion } from "@/data/yesNoQuestionBank";
import { US_STATE_OPTIONS } from "@/lib/intake-choices";
import { quizBusiness } from "@/lib/quiz/business-choice";
import {
  OTHER_BUSINESS_KEY,
  OTHER_BUSINESS_LABEL,
  sortedBusinessOptions,
} from "@/lib/grants/preview-fit";

/**
 * The grant match quiz.
 *
 * It follows the landing page: a deep teal band at the top with the count and
 * the progress, then a white page with one question on a white card. The band
 * carries the brand; the question stays calm and readable, not a dark screen.
 *
 * A guest picks a state and a trade as the first two quiz steps, on the same
 * card as every other question. Ten shared questions follow, then at most three
 * deeper questions on the paths the visitor matched.
 */
export function SmartMatchQuiz() {
  const {
    answer,
    answeredCount,
    coreAnswered,
    coreTotal,
    currentQuestion,
    extraAnswered,
    extraTotal,
    finish,
    goBack,
    loading,
    matchCount,
    matchCountError,
    guest,
    guestGroups = { fitsNow: [], fixFirst: [], notEligible: [] },
    guestReady,
    guestSetup = { state: "", businessKey: "", businessDescription: "" },
    chooseGuestSetup,
    saving,
  } = useSmartYesNoQuiz();
  const trackedStart = useRef(false);
  // The setup steps end on a Continue, not on the last pick, so the questions
  // never appear before the visitor can see the trade they chose.
  const [setupComplete, setSetupComplete] = useState(false);
  const [setupStep, setSetupStep] = useState<1 | 2>(() => (guestSetup.state ? 2 : 1));
  // A trade picked on the home page arrives in the link, so the visitor starts
  // with that step done instead of an empty setup screen.
  const [linkedTradeKey, setLinkedTradeKey] = useState("");

  useEffect(() => {
    if (!guest || guestSetup.businessKey) return;
    const key = new URLSearchParams(window.location.search).get("trade") ?? "";
    // The home page sends "other" when a visitor's trade is not on its short
    // list, so the typed field opens on the first step.
    if (key === OTHER_BUSINESS_KEY) {
      chooseGuestSetup({ businessKey: OTHER_BUSINESS_KEY });
      setLinkedTradeKey(key);
      return;
    }
    if (!sortedBusinessOptions().some((item) => item.key === key)) return;
    chooseGuestSetup({ businessKey: key });
    setLinkedTradeKey(key);
  }, [guest, guestSetup.businessKey, chooseGuestSetup]);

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
      <main id="main-content" className="min-h-[100svh] bg-paper px-4 py-10 text-forest">
        <JsonLd
          data={pageGraph({
            path: "/discover-profile",
            title: "Grant Match Quiz for Small Businesses",
            description: "Answer a few questions about your business and see grants that fit.",
          })}
        />
        <div className="mx-auto max-w-lg space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brass-ink">
            Grant match quiz
          </p>
          <h1 className="font-headline text-2xl font-bold text-forest">
            See which grants fit your business
          </h1>
          <p className="text-sm leading-relaxed text-slate-600">
            Answer a few short questions about your business. No account is needed to see your
            matches. The quiz takes about two minutes. Loading…
          </p>
          <h2 className="pt-2 font-headline text-lg font-bold text-forest">How the quiz works</h2>
          <ol className="list-decimal space-y-1 pl-5 text-sm leading-relaxed text-slate-600">
            <li>Pick the state where your business operates.</li>
            <li>Pick your trade or business type.</li>
            <li>Answer short questions about your business.</li>
            <li>See the checked grants that fit your answers.</li>
          </ol>
          <h2 className="pt-2 font-headline text-lg font-bold text-forest">
            What your matches show
          </h2>
          <p className="text-sm leading-relaxed text-slate-600">
            Matches come from federal, state and local programs. Some matches come from foundations.
            AutoGrant lists grants and prizes only. It never lists loans or equity.
          </p>
          <p className="text-sm leading-relaxed text-slate-600">
            Each match shows the award amount, the deadline and the funder&apos;s own application
            page. Programs that do not fit your business are left out.
          </p>
          <p className="text-sm leading-relaxed text-slate-600">
            You do not need to upload a document or share a tax number to see your matches. You can
            open any program to read its rules and its form.
          </p>
          <p className="text-sm leading-relaxed text-slate-600">
            You need an account only to save answers or draft a grant. You can also browse the full
            grant directory by owner group, trade or state.
          </p>
          <p className="text-sm font-semibold text-brass-ink">
            <a
              href="/grants"
              className="underline decoration-brass decoration-2 underline-offset-4 hover:text-forest"
            >
              Browse the full grant directory
            </a>
          </p>
        </div>
      </main>
    );
  }

  const signupHref = `/?signin=1&mode=signup&next=${encodeURIComponent("/discover-profile")}`;
  const matchesHref = `/?try=1&business=${encodeURIComponent(
    guestSetup.businessKey,
  )}&state=${encodeURIComponent(guestSetup.state)}${
    guestSetup.businessKey === OTHER_BUSINESS_KEY && guestSetup.businessDescription.trim()
      ? `&businessText=${encodeURIComponent(guestSetup.businessDescription.trim())}`
      : ""
  }`;
  const setupIncomplete = guest && !setupComplete;
  const setupTotal = guest ? 2 : 0;
  const setupDone = setupIncomplete ? (setupStep === 2 ? 1 : 0) : setupTotal;
  const stepsDone = setupDone + coreAnswered + extraAnswered;
  const stepsTotal = setupTotal + coreTotal + extraTotal;
  // A visitor can stop before the last question. The matches screen then shows
  // the end of the bar, not a step the visitor chose to skip.
  const atEnd = !setupIncomplete && !currentQuestion;
  const stepNumber = atEnd
    ? Math.max(1, stepsTotal)
    : Math.min(stepsDone + 1, Math.max(1, stepsTotal));
  const progress = atEnd
    ? 100
    : stepsTotal > 0
      ? Math.round((Math.min(stepsDone, stepsTotal) / stepsTotal) * 100)
      : 0;
  const stepLabel = setupIncomplete ? "Set up" : (currentQuestion?.category ?? "Your matches");
  const linkedTradeLabel = linkedTradeKey
    ? linkedTradeKey === OTHER_BUSINESS_KEY
      ? "Your own trade"
      : (sortedBusinessOptions().find((item) => item.key === linkedTradeKey)?.label ?? "")
    : "";
  const businessReady =
    Boolean(guestSetup.businessKey) &&
    (guestSetup.businessKey !== OTHER_BUSINESS_KEY ||
      guestSetup.businessDescription.trim().length > 1);
  // The setup answer is the trade the visitor brings to the site. Record it so
  // the owner can see which trades arrive, before any account exists.
  const finishSetup = () => {
    if (!businessReady) return;
    const trade = quizBusiness(guestSetup.businessKey, guestSetup.businessDescription);
    trackEvent("quiz_setup_complete", {
      properties: {
        state: guestSetup.state,
        business: trade.key,
        business_label: trade.label,
      },
    });
    setSetupComplete(true);
  };

  return (
    <main
      id="main-content"
      className="flex h-[100svh] flex-col overflow-hidden bg-paper text-forest"
    >
      <header className="ag-hero-glow shrink-0 border-b-2 border-brass bg-forest text-white">
        <div className="mx-auto w-full max-w-lg px-4 pb-4 pt-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brass-pale">
                Grant match quiz
              </p>
              {(!setupIncomplete || (setupStep === 2 && businessReady)) && (
                <p className="mt-1 text-xs text-white/75">
                  <span className="font-bold text-white">{matchCount}</span> checked programs match
                  so far
                </p>
              )}
            </div>
            {/* Answering is optional. A quiet close stays reachable. */}
            <a
              href="/"
              aria-label="Leave quiz"
              className="-mr-1 grid h-11 w-11 shrink-0 place-items-center rounded-full text-white/75 transition hover:bg-white/10 hover:text-white"
            >
              <X className="h-5 w-5" aria-hidden />
            </a>
          </div>

          <div className="mt-3">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.14em] text-brass-pale/85">
              <span className="truncate">{stepLabel}</span>
              {!setupIncomplete && (
                <span className="shrink-0 pl-2">
                  Step {stepNumber} of {stepsTotal}
                </span>
              )}
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/15">
              <div
                data-testid="quiz-progress"
                className="h-full rounded-full bg-brass transition-[width]"
                style={{ width: `${Math.max(4, Math.min(100, progress))}%` }}
              />
            </div>
            <JourneyStepper
              tone="dark"
              active={atEnd ? 2 : setupIncomplete ? 0 : 1}
              steps={[
                { label: "Your business" },
                { label: "Your answers" },
                { label: "Your matches" },
              ]}
              label="Quiz steps"
              className="mt-3"
            />
          </div>
        </div>
      </header>

      <div className="mx-auto flex min-h-0 w-full max-w-lg flex-1 flex-col overflow-y-auto overscroll-contain px-4 py-4">
        {matchCountError && (
          <p role="status" className="mb-2 text-xs text-amber-700">
            {matchCountError}
          </p>
        )}

        {setupIncomplete ? (
          <section
            aria-labelledby="quiz-setup-heading"
            className="rounded-2xl border border-forest/10 bg-white p-4 shadow-[0_20px_45px_-34px_rgba(10,46,35,0.55)] sm:p-5"
          >
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brass-ink">
              Set up · Step {setupStep} of 2
            </p>
            {linkedTradeKey && guestSetup.businessKey === linkedTradeKey && (
              <p className="mt-2 rounded-lg border border-brass/40 bg-brass-soft px-3 py-2 text-xs font-semibold text-forest">
                Industry matched: {linkedTradeLabel}
              </p>
            )}
            {setupStep === 1 ? (
              <>
                <h1
                  id="quiz-setup-heading"
                  className="mt-1 font-headline text-xl font-bold leading-snug text-forest sm:text-2xl"
                >
                  Where is your business located?
                </h1>
                <p className="mt-1.5 text-sm leading-6 text-slate-600">Pick your state to start.</p>
                <label className="mt-4 block text-xs font-semibold text-slate-700">
                  Your state
                  <select
                    aria-label="Your state"
                    value={guestSetup.state}
                    onChange={(event) => chooseGuestSetup({ state: event.target.value })}
                    className="mt-1 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-slate-900"
                  >
                    <option value="">Choose your state</option>
                    {US_STATE_OPTIONS.map(([code, name]) => (
                      <option key={code} value={code}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                <details className="mt-3 rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2">
                  <summary className="cursor-pointer text-xs font-semibold text-slate-700">
                    Add town or county for local grants (optional)
                  </summary>
                  <label className="mt-3 block text-xs font-semibold text-slate-700">
                    Your town or city (optional)
                    <input
                      type="text"
                      aria-label="Your town or city"
                      value={guestSetup.city ?? ""}
                      maxLength={60}
                      onChange={(event) => chooseGuestSetup({ city: event.target.value })}
                      placeholder="e.g. Cedar Rapids"
                      className="mt-1 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-slate-900"
                    />
                  </label>
                  <label className="mt-3 block text-xs font-semibold text-slate-700">
                    Your county (optional)
                    <input
                      type="text"
                      aria-label="Your county"
                      value={guestSetup.county ?? ""}
                      maxLength={60}
                      onChange={(event) => chooseGuestSetup({ county: event.target.value })}
                      placeholder="e.g. Linn County"
                      className="mt-1 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-slate-900"
                    />
                  </label>
                </details>
              </>
            ) : (
              <>
                <h1
                  id="quiz-setup-heading"
                  className="mt-1 font-headline text-xl font-bold leading-snug text-forest sm:text-2xl"
                >
                  What kind of business do you run?
                </h1>
                <p className="mt-1.5 text-sm leading-6 text-slate-600">
                  Pick the closest trade. Up to ten short questions follow.
                </p>
                <div role="radiogroup" aria-label="Kind of business" className="mt-4 grid gap-2">
                  {sortedBusinessOptions().map((type) => {
                    const active = guestSetup.businessKey === type.key;
                    return (
                      <button
                        key={type.key}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => chooseGuestSetup({ businessKey: type.key })}
                        className={`min-h-12 w-full rounded-xl border px-4 py-3 text-left text-sm font-semibold transition ${
                          active
                            ? "border-forest bg-brass-soft text-forest"
                            : "border-forest/15 bg-white text-forest hover:border-brass"
                        }`}
                      >
                        {type.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={guestSetup.businessKey === OTHER_BUSINESS_KEY}
                    onClick={() => chooseGuestSetup({ businessKey: OTHER_BUSINESS_KEY })}
                    className={`min-h-12 w-full rounded-xl border px-4 py-3 text-left text-sm font-semibold transition ${
                      guestSetup.businessKey === OTHER_BUSINESS_KEY
                        ? "border-forest bg-brass-soft text-forest"
                        : "border-forest/15 bg-white text-forest hover:border-brass"
                    }`}
                  >
                    {OTHER_BUSINESS_LABEL}
                  </button>
                </div>
                {guestSetup.businessKey === OTHER_BUSINESS_KEY && (
                  <label className="mt-3 block text-xs font-semibold text-slate-700">
                    Your business, in your own words
                    <input
                      type="text"
                      aria-label="Your business, in your own words"
                      value={guestSetup.businessDescription}
                      maxLength={80}
                      onChange={(event) =>
                        chooseGuestSetup({ businessDescription: event.target.value })
                      }
                      placeholder="e.g. mobile dog grooming or HVAC repair"
                      className="mt-1 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-slate-900"
                    />
                    <span className="mt-1 block text-[11px] font-normal text-slate-500">
                      We match your words to the closest trade. Then we use that trade&apos;s rules.
                    </span>
                  </label>
                )}
              </>
            )}
          </section>
        ) : currentQuestion ? (
          <section
            aria-labelledby="smart-match-question"
            className="rounded-2xl border border-forest/10 bg-white p-4 shadow-[0_20px_45px_-34px_rgba(10,46,35,0.55)] sm:p-5"
          >
            <h1
              id="smart-match-question"
              className="font-headline text-xl font-bold leading-snug text-forest sm:text-2xl"
            >
              {currentQuestion.question}
            </h1>
            <p className="mt-1.5 text-sm leading-6 text-slate-600">{currentQuestion.helper}</p>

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
                      className="min-h-12 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-900 transition hover:border-slate-400 disabled:opacity-50"
                    >
                      No
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void answer("yes")}
                      className="min-h-12 rounded-xl bg-forest px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-forest-hover disabled:opacity-50"
                    >
                      {saving ? "Saving…" : "Yes"}
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void answer("skip")}
                    className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs font-medium text-slate-600 transition hover:border-slate-300 disabled:opacity-50"
                  >
                    Prefer not to say
                  </button>
                </div>
              )}
            </div>

            {guest && (
              <button
                type="button"
                onClick={() => {
                  setSetupComplete(false);
                  setSetupStep(1);
                }}
                className="mt-3 self-start text-[11px] font-semibold text-brass-ink underline decoration-brass underline-offset-4 hover:text-forest"
              >
                Change my state or business type
              </button>
            )}
          </section>
        ) : (
          <section className="rounded-2xl border border-forest/10 bg-white p-5 text-center shadow-[0_20px_45px_-34px_rgba(10,46,35,0.55)]">
            <h1 className="flex items-center justify-center gap-2 font-headline text-2xl font-bold text-forest">
              <CheckCircle2 className="h-6 w-6 text-brass-ink" aria-hidden />
              Your matches
            </h1>
            <p className="mt-1.5 text-sm text-slate-600">
              {guest ? guestGroups.fitsNow.length : matchCount} checked programs fit your answers. A
              match is not a promise of money. The funder decides.
            </p>
            {guest && guestGroups.fixFirst.length > 0 && (
              <p className="mt-1 text-xs font-semibold text-amber-800">
                {guestGroups.fixFirst.length} need a fix first.
              </p>
            )}
            {guest && guestGroups.fitsNow.length + guestGroups.fixFirst.length === 0 && (
              <p className="mt-3 text-sm text-slate-600">
                No checked program fits those answers yet. Try another state or business type.
              </p>
            )}
            {guest ? (
              <>
                <a
                  href={signupHref}
                  data-track="Save my matches"
                  onClick={() =>
                    trackEvent("signup_cta_clicked", {
                      properties: {
                        placement: "quiz_results",
                        results: guestGroups.fitsNow.length,
                      },
                    })
                  }
                  className="mt-4 inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-forest px-5 py-3 font-bold text-white shadow-sm transition hover:bg-forest-hover"
                >
                  Save my matches
                </a>
                <p className="mt-2 text-xs leading-relaxed text-slate-600">
                  Free to use. No card needed. Your quiz answers carry over.
                </p>
                <a
                  href={matchesHref}
                  className="mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-forest/15 bg-white px-4 py-2.5 text-sm font-semibold text-forest transition hover:border-brass"
                >
                  See federal and state programs
                </a>
              </>
            ) : (
              <a
                href="/"
                className="mt-4 inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-forest px-5 py-3 font-bold text-white shadow-sm transition hover:bg-forest-hover"
              >
                View my matches
              </a>
            )}
            {guest && guestGroups.fitsNow.length > 0 && (
              <section aria-label="Fits now" className="mt-4 text-left">
                <h2 className="text-sm font-bold text-forest">Fits now</h2>
                <ul className="mt-2 space-y-2">
                  {guestGroups.fitsNow.map((match) => (
                    <GuestMatchCard key={match.id} match={match} readiness="fit" />
                  ))}
                </ul>
              </section>
            )}
            {guest && guestGroups.fixFirst.length > 0 && (
              <section aria-label="Fix this first" className="mt-4 text-left">
                <h2 className="text-sm font-bold text-amber-900">Fix this first</h2>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                  These programs fit your trade and place. Finish the named step before you start a
                  draft.
                </p>
                <ul className="mt-2 space-y-2">
                  {guestGroups.fixFirst.map((match) => (
                    <GuestMatchCard key={match.id} match={match} readiness="fix" />
                  ))}
                </ul>
              </section>
            )}
          </section>
        )}
      </div>

      {setupIncomplete ? (
        <footer className="shrink-0 border-t border-forest/10 bg-white">
          <div className="mx-auto w-full max-w-lg px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
            {setupStep === 2 ? (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setSetupStep(1)}
                  className="min-h-12 shrink-0 rounded-xl border border-forest/15 px-4 text-sm font-semibold text-forest"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={!businessReady}
                  onClick={finishSetup}
                  className="min-h-12 flex-1 rounded-xl bg-forest px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-forest-hover disabled:opacity-40"
                >
                  Continue
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={!guestSetup.state}
                onClick={() => {
                  // A named trade from the home page is already chosen, so this
                  // step ends the setup and the questions start at once. "Other"
                  // still needs the visitor's own words, so it shows step 2.
                  if (guestSetup.businessKey && guestSetup.businessKey !== OTHER_BUSINESS_KEY) {
                    finishSetup();
                  } else {
                    setSetupStep(2);
                  }
                }}
                className="min-h-12 w-full rounded-xl bg-forest px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-forest-hover disabled:opacity-40"
              >
                Continue
              </button>
            )}
          </div>
        </footer>
      ) : currentQuestion ? (
        <footer className="shrink-0 border-t border-forest/10 bg-white">
          <div className="mx-auto w-full max-w-lg px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
            <div className="flex items-center justify-between gap-3 text-xs text-slate-500">
              <button
                type="button"
                disabled={answeredCount === 0 || saving}
                onClick={goBack}
                className="min-h-11 px-1 font-semibold text-slate-600 underline underline-offset-4 disabled:opacity-40"
              >
                Back
              </button>
              <span className="shrink-0">
                Step {stepNumber} of {stepsTotal}
              </span>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={finish}
              className="mt-2 min-h-12 w-full rounded-xl bg-forest px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-forest-hover disabled:opacity-40"
            >
              Finish &amp; View My Matches Now
            </button>
          </div>
        </footer>
      ) : null}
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
            className="min-h-12 w-full rounded-lg border border-forest/15 bg-white px-3 py-2 text-left text-sm font-semibold text-forest transition hover:border-brass hover:bg-brass-soft disabled:opacity-50"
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
            className={`min-h-12 w-full rounded-lg border px-3 py-2 text-left text-sm font-semibold transition disabled:opacity-50 ${
              active
                ? "border-forest bg-brass-soft text-forest"
                : "border-forest/15 bg-white text-forest hover:border-brass"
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
        className="mt-1 min-h-12 w-full rounded-lg bg-forest px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-forest-hover disabled:opacity-40"
      >
        Continue
      </button>
    </div>
  );
}

/** One guest program card, in its readiness group. Only a fit gets a draft link. */
function GuestMatchCard({ match, readiness }: { match: GuestMatch; readiness: "fit" | "fix" }) {
  const reason = readiness === "fit" ? match.reason : (match.readinessReason ?? match.reason);
  return (
    <li className="rounded-xl border border-forest/10 bg-paper p-3">
      <p className="text-sm font-semibold text-slate-900">{match.title}</p>
      <p className="mt-0.5 text-xs text-slate-600">
        {[match.funder, match.region].filter(Boolean).join(" · ")}
      </p>
      <p className="mt-1 text-xs font-semibold text-brass-ink">{match.deadline}</p>
      {readiness === "fix" && match.missing && (
        <p className="mt-1 text-xs font-semibold text-amber-800">Needs: {match.missing}</p>
      )}
      {match.audienceNote && (
        <p className="mt-1 text-xs font-semibold text-amber-800">{match.audienceNote}</p>
      )}
      {reason && <p className="mt-1 text-xs leading-relaxed text-slate-600">{reason}</p>}
      {/* Only a program the guest fits now can open a draft. A fix or a no stays read-only. */}
      {readiness === "fit" && (
        <a
          href={`/?grant=${encodeURIComponent(match.id)}&draft=1`}
          className="mt-2 inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-forest px-3 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-forest-hover"
        >
          Start Draft with AutoGrant →
        </a>
      )}
      {match.url && (
        <a
          href={match.url}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-1.5 inline-block text-[11px] font-semibold text-brass-ink underline decoration-brass underline-offset-4 hover:text-forest"
        >
          {readiness === "fit" ? "Or read the funder's page" : "Read the Funder's rule"}
        </a>
      )}
    </li>
  );
}
