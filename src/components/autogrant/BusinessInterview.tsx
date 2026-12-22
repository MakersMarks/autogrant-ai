import { useEffect, useMemo, useRef, useState } from "react";
import {
  businessFollowUpQuestionsFor,
  quizPrefillFor,
  type BusinessAnswer,
} from "@/lib/business-interview";
import {
  extractBusinessSemanticProfile,
  SEMANTIC_STORY_PLACEHOLDER,
} from "@/lib/grants/business-semantic-profile";

function StoryGuidance() {
  return (
    <span className="block space-y-1 text-[11px] leading-relaxed">
      <span className="block">
        Describe your business in 3 to 5 sentences. To match you with the right grants, include:
      </span>
      <span className="block">
        1. <strong>What you make, build, or provide</strong> (software, a physical product, or a
        local service).
      </span>
      <span className="block">
        2. <strong>Who your customers or users are</strong> (buyers, other firms, agencies, schools,
        or clinics).
      </span>
      <span className="block">
        3. <strong>Where your work happens</strong> (online, a store, a kitchen, or a lab).
      </span>
      <span className="block">
        4. <strong>What you need the grant money for</strong> (research, tools, stock, pay, or
        permits).
      </span>
      <span className="block">
        5. <strong>Founder or community focus</strong> (veteran, woman, rural, or tech).
      </span>
    </span>
  );
}

/** Shows what AutoGrant understood from the story and lets the founder confirm or refine it. */
export function BusinessSemanticReflection({
  story,
  industry,
  fundingPurpose,
  onRefine,
}: {
  story: string;
  industry?: string | null | undefined;
  fundingPurpose?: string | null | undefined;
  onRefine?: (() => void) | undefined;
}) {
  const [confirmed, setConfirmed] = useState(false);
  useEffect(() => {
    setConfirmed(false);
  }, [story]);
  const trimmed = story.trim();
  if (trimmed.length < 12) return null;
  const profile = extractBusinessSemanticProfile({
    story: trimmed,
    industry,
    fundingPurpose,
  });
  return (
    <div
      role="status"
      aria-live="polite"
      className="space-y-2 rounded-xl border border-emerald-900/20 bg-emerald-50/70 p-3 text-left text-sm text-foreground"
    >
      <p className="leading-relaxed">
        <strong>Here&apos;s what we extracted:</strong> {profile.reflectionSummary}
      </p>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {profile.excludedTrades.length > 0
          ? "We will automatically exclude grants that need physical trades or infrastructure that do not match your profile."
          : "Edit your story if any of this is wrong."}
      </p>
      {confirmed && (
        <p className="text-xs font-semibold text-emerald-900">
          Profile confirmed. We will use this for grant matching.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={confirmed}
          onClick={() => setConfirmed(true)}
          className="min-h-11 rounded-lg bg-emerald-900 px-4 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2 disabled:opacity-60"
        >
          Confirm profile
        </button>
        <button
          type="button"
          onClick={() => {
            setConfirmed(false);
            if (onRefine) onRefine();
          }}
          className="min-h-11 rounded-lg border border-emerald-900/30 bg-white px-4 text-sm font-semibold text-emerald-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
        >
          Refine story
        </button>
      </div>
    </div>
  );
}

export function BusinessStoryField({
  value,
  onChange,
  industry,
  fundingPurpose,
}: {
  value: string;
  onChange: (value: string) => void;
  industry?: string | null | undefined;
  fundingPurpose?: string | null | undefined;
}) {
  const storyRef = useRef<HTMLTextAreaElement>(null);
  return (
    <div className="block space-y-2 text-xs text-muted-foreground">
      <label className="block space-y-1">
        <span className="text-sm font-semibold text-foreground">Tell us about your business</span>
        <textarea
          ref={storyRef}
          aria-label="Tell us about your business"
          value={value}
          maxLength={4000}
          rows={5}
          onChange={(event) => onChange(event.target.value)}
          placeholder={SEMANTIC_STORY_PLACEHOLDER}
          className="w-full rounded-xl border border-border bg-background p-3 text-base leading-relaxed text-foreground sm:text-sm"
        />
      </label>
      <StoryGuidance />
      <span className="block text-[11px] text-muted-foreground">
        {value.length} / 4000 characters
      </span>
      <BusinessSemanticReflection
        story={value}
        industry={industry}
        fundingPurpose={fundingPurpose}
        onRefine={() => {
          storyRef.current?.focus();
          storyRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
        }}
      />
    </div>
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
