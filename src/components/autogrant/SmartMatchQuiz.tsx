import { useEffect, useMemo, useRef, useState } from "react";
import { AuthScreen } from "./AuthScreen";
import { useSmartYesNoQuiz } from "@/hooks/useSmartYesNoQuiz";
import { trackLovableEvent } from "@/lib/lovable-error-reporting";
import { JsonLd } from "@/components/marketing/JsonLd";
import { pageGraph } from "@/lib/seo";

export function SmartMatchQuiz() {
  const {
    answer,
    currentQuestion,
    finish,
    goBack,
    index,
    loading,
    matchCount,
    matchCountError,
    needsAuth,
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

  // Signing in is required here, but arriving on this page must never be a dead
  // end: the sign-in screen renders full-page, so give it a way back.
  if (needsAuth) {
    return (
      <div className="relative">
        <a
          href="/"
          className="absolute left-4 top-4 z-10 rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-1.5 text-xs font-semibold text-slate-300 underline underline-offset-4 hover:text-white"
        >
          Back to AutoGrant
        </a>
        <AuthScreen />
      </div>
    );
  }

  if (loading) {
    // The server and the first client render show this block. It carries the
    // H1 and the page description, so a crawler reads a real page even before
    // the saved profile arrives from the browser.
    return (
      <main className="min-h-screen bg-slate-950 px-4 py-8 text-white">
        <JsonLd
          data={pageGraph({
            path: "/discover-profile",
            title: "Free Grant Match Quiz for Small Businesses",
            description:
              "Answer a few questions about your business and see grants that fit. Free during the open beta.",
          })}
        />
        <div className="mx-auto max-w-xl space-y-4">
          <p className="text-xs uppercase tracking-[0.2em] text-emerald-300">Smart match quiz</p>
          <h1 className="text-2xl font-bold">Discover grants that fit you</h1>
          <p className="text-sm text-slate-300">
            Answer a few questions about your business and see non-dilutive grants that fit.
            Loading your saved quiz profile…
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-8 text-white">
      <div className="mx-auto max-w-xl space-y-5">
        <header className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-emerald-300">Smart match quiz</p>
            <h1 className="mt-1 text-2xl font-bold">Discover grants that fit you</h1>
            <p className="mt-1 text-xs text-slate-400">
              This count covers current non-federal listings. Live Grants.gov opportunities are
              searched separately in your main feed.
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-2">
            <span className="rounded-full border border-emerald-700 bg-emerald-950 px-3 py-1 text-xs font-bold text-emerald-200">
              {matchCount} non-federal matches
            </span>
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
          Every answer saves to your profile as you go, so you can leave and come back. Nothing here
          is required to use the workspace.
        </p>

        {matchCountError && (
          <p role="status" className="text-xs text-amber-300">
            {matchCountError}
          </p>
        )}

        {currentQuestion ? (
          <>
            <section
              aria-labelledby="smart-match-question"
              className="relative min-h-72 touch-pan-y select-none rounded-3xl border border-slate-700 bg-slate-900 p-7 shadow-2xl"
              style={{ transform: `translateX(${dragX}px) rotate(${dragX / 25}deg)` }}
              onPointerDown={(event) => {
                if (saving) return;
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
                Question {index + 1} of {questionCount}
              </p>
            </section>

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
            <button
              type="button"
              disabled={index === 0 || saving}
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
          </>
        ) : (
          <section className="rounded-3xl border border-emerald-800 bg-slate-900 p-8 text-center">
            <h2 className="text-2xl font-bold">Your matches are ready</h2>
            <p className="mt-2 text-sm text-slate-300">
              {matchCount} current non-federal listings match your saved profile and quiz answers.
              Federal results appear separately in your main feed.
            </p>
            <a
              href="/"
              className="mt-6 inline-flex rounded-xl bg-emerald-600 px-5 py-3 font-bold text-white"
            >
              View My Matches
            </a>
          </section>
        )}
      </div>
    </main>
  );
}
