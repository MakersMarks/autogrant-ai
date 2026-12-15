import { useMemo } from "react";
import {
  businessFollowUpQuestionsFor,
  quizPrefillFor,
  type BusinessAnswer,
} from "@/lib/business-interview";

export function BusinessStoryField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block space-y-1 text-xs text-muted-foreground">
      <span className="text-sm font-semibold text-foreground">
        Tell us about your business or project
      </span>
      <textarea
        aria-label="Tell us about your business"
        value={value}
        maxLength={4000}
        rows={5}
        onChange={(event) => onChange(event.target.value)}
        placeholder="What do you make or do? Who do you serve? What have you already done? What do you need the money to pay for?"
        className="w-full rounded-xl border border-border bg-background p-3 text-sm leading-relaxed text-foreground"
      />
      <span className="block text-[11px] leading-relaxed">
        Write two or three sentences as if you were telling a neighbor. AutoGrant uses this to
        find grants and ask follow-ups. It also copies the sound of your writing in drafts. You can
        edit this later.
      </span>
      <span className="block text-[11px] text-muted-foreground">
        {value.length} / 4000 characters
      </span>
    </label>
  );
}

export function BusinessFollowUps({
  story,
  sectorCode,
  industry,
  stage,
  answers,
  quizAnswers,
  onChange,
}: {
  story: string;
  sectorCode?: string | undefined;
  industry?: string | undefined;
  stage?: string | undefined;
  answers: readonly BusinessAnswer[];
  /** Quiz answers already on this device can fill a duplicate question. */
  quizAnswers?: Readonly<Record<string, unknown>> | undefined;
  onChange: (answers: BusinessAnswer[]) => void;
}) {
  const questions = useMemo(
    () => businessFollowUpQuestionsFor({ story, sectorCode, industry, stage }),
    [story, sectorCode, industry, stage],
  );
  const byId = useMemo(() => new Map(answers.map((answer) => [answer.id, answer])), [answers]);

  const update = (id: string, value: string) => {
    const question = questions.find((item) => item.id === id);
    if (!question) return;
    const next = answers.filter((answer) => answer.id !== id);
    const clean = value.replace(/\s+/gu, " ").trim();
    if (clean) {
      next.push({
        id: question.id,
        label: question.label,
        question: question.question,
        answer: clean,
      });
    }
    onChange(next);
  };

  if (story.trim().length < 20) {
    return (
      <p className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
        Write a few sentences about the business in step 1. Follow-up questions will appear here
        after that.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-xs leading-relaxed text-muted-foreground">
        These questions change with the business. A food business gets questions about its kitchen
        and permits. A contractor gets questions about licenses and bonds. Answer what is true and
        skip what you do not know.
      </p>
      {questions.map((question) => {
        const saved = byId.get(question.id);
        const fromQuiz = saved?.answer ? "" : quizPrefillFor(question, quizAnswers ?? {});
        const shown = saved?.answer ?? fromQuiz;
        return (
          <label
            key={question.id}
            className="block space-y-1 rounded-lg border border-border p-3 text-xs"
          >
            <span className="flex flex-wrap items-start justify-between gap-2">
              <span className="font-semibold text-foreground">{question.question}</span>
              {saved?.answer ? (
                <span className="rounded-full border border-success/40 px-2 py-0.5 text-[10px] text-success">
                  Answered
                </span>
              ) : fromQuiz ? (
                <span className="rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground">
                  From your quiz
                </span>
              ) : null}
            </span>
            <span className="block leading-relaxed text-muted-foreground">{question.help}</span>
            {question.kind === "choice" ? (
              <select
                aria-label={question.question}
                value={shown}
                onChange={(event) => update(question.id, event.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
              >
                <option value="">Choose the closest match</option>
                {question.choices?.map((choice) => (
                  <option key={choice} value={choice}>
                    {choice}
                  </option>
                ))}
              </select>
            ) : (
              <textarea
                aria-label={question.question}
                value={shown}
                rows={2}
                maxLength={1000}
                onChange={(event) => update(question.id, event.target.value)}
                placeholder={question.placeholder}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm leading-relaxed"
              />
            )}
          </label>
        );
      })}
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Saved with your profile. We use these answers for matching. They also stop the Studio from
        asking the same question again.
      </p>
    </div>
  );
}
