import { useMemo, useState } from "react";
import { MAX_QUESTIONS, MORE_QUESTIONS, nextQuestion, quizProgress } from "@/lib/quiz/engine";
import type { QuizAnswer, QuizAnswers, QuizQuestion } from "@/lib/quiz/types";

/**
 * These answers already exist in the wizard. Showing the saved answer here
 * avoids asking for the same business name, city, or state twice.
 */
const ECHO_QUESTIONS: Record<string, string> = {
  b_business_name: "Use the business name from step 1. Change it there if it is not right.",
  b_city:
    "Your city is saved once on the next step. This question is skipped so you do not enter it twice.",
  b_state:
    "Your state is saved once on the next step. This question is skipped so you do not enter it twice.",
};

/**
 * The adaptive intake quiz. It asks one question at a time and takes the branch
 * the previous answer opened: a founder who is 51% Black is asked about that
 * once and never asked to declare a separate Asian or Hispanic majority, while
 * an immigrant is asked about work authorization instead of about programs that
 * need a prior federal award. The sitting stops at MAX_QUESTIONS however large
 * the bank is. A founder who wants to answer more gets 10 more per request.
 */
export function QuizStep({
  answers,
  onChange,
  skipQuestionIds,
}: {
  answers: QuizAnswers;
  onChange: (answers: QuizAnswers) => void;
  /** Questions already answered on an earlier wizard step, such as sector. */
  skipQuestionIds?: ReadonlySet<string> | undefined;
}) {
  const [history, setHistory] = useState<string[]>([]);
  const [skipped, setSkipped] = useState(false);
  const [limit, setLimit] = useState(MAX_QUESTIONS);
  const skippedIds = useMemo(
    () => (skipQuestionIds ? [...skipQuestionIds] : []),
    [skipQuestionIds],
  );
  const current = useMemo(
    () =>
      skipped || history.length >= limit
        ? null
        : nextQuestion(answers, [...history, ...skippedIds]),
    [answers, history, limit, skipped, skippedIds],
  );
  const progress = quizProgress(answers);
  // A founder who reaches the limit sees the matches screen. More questions
  // stay one click away, never in the way.
  const hasMore = !skipped && Boolean(nextQuestion(answers, [...history, ...skippedIds]));

  const answer = (question: QuizQuestion, value: QuizAnswer) => {
    onChange({ ...answers, [question.id]: value });
    setHistory((asked) => [...asked, question.id]);
  };

  const back = () => {
    const last = history[history.length - 1];
    if (!last) return;
    const next = { ...answers };
    delete next[last];
    onChange(next);
    setHistory((asked) => asked.slice(0, -1));
  };

  if (!current) {
    return (
      <div className="space-y-4">
        <div>
          <h2 className="text-xl font-display font-bold">Intake complete</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            {progress.answered > 0
              ? `${progress.answered} answer${progress.answered === 1 ? "" : "s"} saved. They set your match tags and the facts your drafts can use.`
              : "You gave no answers. That is fine. We will use the profile you already entered."}
          </p>
          {!skipped && hasMore && (
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              You reached the limit for now. You can stop here. Or answer more to get closer
              matches.
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {!skipped && hasMore && (
            <button
              type="button"
              onClick={() => setLimit((current) => current + MORE_QUESTIONS)}
              className="rounded-lg border border-primary px-4 py-2 text-xs font-semibold text-primary"
            >
              Answer {MORE_QUESTIONS} more questions
            </button>
          )}
          <button
            type="button"
            onClick={back}
            disabled={history.length === 0}
            className="rounded-lg border border-border px-4 py-2 text-xs disabled:opacity-40"
          >
            Back to last question
          </button>
          <button
            type="button"
            onClick={() => {
              onChange({});
              setHistory([]);
              setSkipped(false);
              setLimit(MAX_QUESTIONS);
            }}
            className="rounded-lg border border-border px-4 py-2 text-xs"
          >
            Start the questions over
          </button>
        </div>
      </div>
    );
  }

  const value = answers[current.id];
  const echo = ECHO_QUESTIONS[current.id];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xl font-display font-bold">A few questions that change your matches</h2>
        <span className="text-xs text-muted-foreground">
          {Math.min(history.length + 1, limit)} of up to {limit}
        </span>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        We ask only what applies to you. Try to answer every question. Your answers decide which
        programs fit you. They also decide what your draft can say.
      </p>
      <div className="rounded-xl border border-border bg-background p-4 space-y-3">
        <div>
          <h3 className="text-sm font-semibold">{current.prompt}</h3>
          {current.help ? (
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{current.help}</p>
          ) : null}
        </div>
        {echo ? (
          <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3">
            <p className="text-xs leading-relaxed text-muted-foreground">{echo}</p>
            <button
              type="button"
              onClick={() => setHistory((asked) => [...asked, current.id])}
              className="rounded-lg border border-primary px-4 py-2 text-sm font-semibold text-primary"
            >
              Continue
            </button>
          </div>
        ) : null}
        {!echo && current.kind === "single" && (
          <div className="space-y-2">
            {(current.options ?? []).map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={value === option.value}
                onClick={() => answer(current, option.value)}
                className={`w-full rounded-lg border p-3 text-left text-sm font-semibold transition ${
                  value === option.value
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border"
                }`}
              >
                {option.label}
                {value === option.value ? <span aria-hidden="true"> ✓</span> : null}
              </button>
            ))}
          </div>
        )}
        {!echo && current.kind === "multi" && (
          <MultiAnswer
            question={current}
            selected={Array.isArray(value) ? value : []}
            onChange={(next) => onChange({ ...answers, [current.id]: next })}
            onDone={() => setHistory((asked) => [...asked, current.id])}
          />
        )}
        {!echo && current.kind === "boolean" && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => answer(current, true)}
              className="flex-1 rounded-lg border border-border px-4 py-2 text-sm font-semibold"
            >
              Yes
            </button>
            <button
              type="button"
              onClick={() => answer(current, false)}
              className="flex-1 rounded-lg border border-border px-4 py-2 text-sm font-semibold"
            >
              No
            </button>
          </div>
        )}
        {!echo && current.kind === "number" && (
          <NumberAnswer question={current} value={value} onSubmit={(n) => answer(current, n)} />
        )}
        {!echo && current.kind === "text" && (
          <TextAnswer question={current} value={value} onSubmit={(text) => answer(current, text)} />
        )}
      </div>
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={back}
          disabled={history.length === 0}
          className="text-xs text-muted-foreground underline disabled:opacity-40"
        >
          Back
        </button>
        {/* Never trap an applicant in a long intake: the required profile fields
            are already collected, and the quiz only sharpens matching. */}
        <button
          type="button"
          onClick={() => setSkipped(true)}
          className="text-xs text-muted-foreground underline"
        >
          Skip these questions
        </button>
      </div>
    </div>
  );
}

function MultiAnswer({
  question,
  selected,
  onChange,
  onDone,
}: {
  question: QuizQuestion;
  selected: string[];
  onChange: (next: string[]) => void;
  onDone: () => void;
}) {
  const limit = question.maxSelections ?? 0;
  return (
    <div className="space-y-2">
      {(question.options ?? []).map((option) => {
        const active = selected.includes(option.value);
        const blocked = !active && limit > 0 && selected.length >= limit;
        return (
          <button
            key={option.value}
            type="button"
            disabled={blocked}
            aria-pressed={active}
            onClick={() =>
              onChange(
                active
                  ? selected.filter((item) => item !== option.value)
                  : [...selected, option.value],
              )
            }
            className={`w-full rounded-lg border p-3 text-left text-sm ${
              active ? "border-primary bg-primary/10 text-primary" : "border-border"
            } disabled:opacity-40`}
          >
            {option.label}
            {active ? <span aria-hidden="true"> ✓</span> : null}
          </button>
        );
      })}
      <button
        type="button"
        onClick={onDone}
        disabled={selected.length === 0}
        className="w-full rounded-lg border border-primary px-4 py-2 text-sm font-semibold text-primary disabled:opacity-40"
      >
        Continue
      </button>
    </div>
  );
}

function NumberAnswer({
  question,
  value,
  onSubmit,
}: {
  question: QuizQuestion;
  value: QuizAnswer | undefined;
  onSubmit: (value: number) => void;
}) {
  const [draft, setDraft] = useState(typeof value === "number" ? String(value) : "");
  return (
    <div className="flex gap-2">
      <input
        aria-label={question.prompt}
        type="number"
        min="0"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        className="min-w-0 flex-1 rounded-lg border border-border bg-background p-3 text-sm"
      />
      <button
        type="button"
        disabled={!draft.trim() || !Number.isFinite(Number(draft))}
        onClick={() => onSubmit(Number(draft))}
        className="rounded-lg border border-primary px-4 py-2 text-sm font-semibold text-primary disabled:opacity-40"
      >
        Continue
      </button>
    </div>
  );
}

function TextAnswer({
  question,
  value,
  onSubmit,
}: {
  question: QuizQuestion;
  value: QuizAnswer | undefined;
  onSubmit: (value: string) => void;
}) {
  const [draft, setDraft] = useState(typeof value === "string" ? value : "");
  return (
    <div className="space-y-2">
      <textarea
        aria-label={question.prompt}
        value={draft}
        maxLength={2000}
        onChange={(event) => setDraft(event.target.value)}
        className="min-h-24 w-full rounded-lg border border-border bg-background p-3 text-sm"
      />
      <button
        type="button"
        disabled={!draft.trim()}
        onClick={() => onSubmit(draft.trim())}
        className="w-full rounded-lg border border-primary px-4 py-2 text-sm font-semibold text-primary disabled:opacity-40"
      >
        Continue
      </button>
    </div>
  );
}
