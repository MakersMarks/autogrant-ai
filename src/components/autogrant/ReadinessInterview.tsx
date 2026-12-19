import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  readinessDocumentsFor,
  readinessIntro,
  readinessQuestionsFor,
  readinessSources,
  readinessTrackFor,
  readinessTrackLabel,
} from "@/lib/drafting/readiness-interview";
import { SAM_REGISTRATION_UI_VISIBLE } from "@/lib/grants/sam-registration";

function readinessCopyVisible(name: string, note: string, alternative = ""): boolean {
  if (SAM_REGISTRATION_UI_VISIBLE) return true;
  return !/\bsam\.gov\b|\buei\b|\bcage\b/iu.test(`${name} ${note} ${alternative}`);
}

function factLabel(line: string) {
  const colon = line.indexOf(":");
  return colon > 0 ? line.slice(0, colon).trim().toLowerCase() : "";
}

function factAnswer(lines: readonly string[], label: string) {
  const prefix = `${label.toLowerCase()}:`;
  const line = lines.find((item) => item.trim().toLowerCase().startsWith(prefix));
  return line ? line.trim().slice(prefix.length).trim() : "";
}

/**
 * A guided interview before drafting. It is deliberately not a gate: an
 * unanswered question stays visible, and the writer receives only answers the
 * applicant actually typed.
 */
export function ReadinessInterview({
  stage,
  entityType,
  factsText,
  onSaveFact,
}: {
  stage?: string | undefined;
  entityType?: string | undefined;
  factsText: string;
  onSaveFact: (label: string, answer: string) => void;
}) {
  const savedFacts = useMemo(
    () =>
      factsText
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean),
    [factsText],
  );
  const savedLabels = useMemo(
    () => new Set(savedFacts.map(factLabel).filter(Boolean)),
    [savedFacts],
  );
  const track = useMemo(() => readinessTrackFor(stage, entityType), [stage, entityType]);
  const questions = useMemo(() => readinessQuestionsFor(track), [track]);
  const documents = useMemo(
    () =>
      readinessDocumentsFor(track).filter((document) =>
        readinessCopyVisible(document.name, document.note, document.alternative),
      ),
    [track],
  );
  const sources = useMemo(
    () => readinessSources.filter((source) => readinessCopyVisible(source.label, source.note)),
    [],
  );
  const answeredCount = questions.filter((question) =>
    savedLabels.has(question.label.toLowerCase()),
  ).length;
  const [open, setOpen] = useState(answeredCount < questions.length);
  const [index, setIndex] = useState(0);
  const [draft, setDraft] = useState("");
  const current = questions[index];
  const currentLabel = current?.label ?? "";
  const answerLimit = current ? Math.max(40, 300 - current.label.length - 2) : 300;
  const finished = index >= questions.length;

  useEffect(() => {
    setDraft(currentLabel ? factAnswer(savedFacts, currentLabel) : "");
  }, [currentLabel, savedFacts]);

  const advance = () => setIndex((value) => Math.min(value + 1, questions.length));

  const save = () => {
    if (!current) return;
    const answer = draft
      .replace(/\s+/gu, " ")
      .trim()
      .slice(0, Math.max(40, 300 - current.label.length - 2));
    if (!answer) return;
    onSaveFact(current.label, answer);
    toast.success("Saved to facts for this grant. The next draft uses it.");
    advance();
  };

  const header = (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h4 className="text-sm font-bold">Before you draft: a short interview</h4>
        <p className="mt-0.5 text-[11px] text-muted-foreground">
          {readinessTrackLabel(track)} track · {answeredCount} of {questions.length} answered
        </p>
      </div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold"
      >
        {open ? "Hide" : "Open"}
      </button>
    </div>
  );

  if (!open) {
    return (
      <section className="space-y-2 rounded-xl border border-primary/30 bg-background p-4">
        {header}
        <p className="text-xs text-muted-foreground">
          {answeredCount === questions.length
            ? "Every question has an answer. Open to review or change one."
            : "Open to answer the questions funders expect before a draft. We use your answers as facts."}
        </p>
      </section>
    );
  }

  return (
    <section className="space-y-4 rounded-xl border border-primary/30 bg-background p-4">
      {header}
      <p className="text-xs leading-relaxed text-muted-foreground">{readinessIntro(track)}</p>
      {!stage?.trim() && (
        <p className="rounded-lg border border-amber-600/40 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
          Your profile has no business stage. So these are new-business questions. Set the stage in
          Intake Studio to change the questions and the document list.
        </p>
      )}

      <progress
        className="h-2 w-full overflow-hidden rounded-full accent-primary"
        value={answeredCount}
        max={questions.length}
        aria-label="Readiness interview progress"
      />

      {finished ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h5 className="text-sm font-bold">Interview review</h5>
            <span className="text-[11px] text-muted-foreground">
              {answeredCount} of {questions.length} saved
            </span>
          </div>
          <ul className="space-y-2">
            {questions.map((question) => {
              const answer = factAnswer(savedFacts, question.label);
              return (
                <li
                  key={question.id}
                  className="rounded-lg border border-border bg-background p-3 text-xs"
                >
                  <p className="font-semibold">{question.label}</p>
                  <p className={answer ? "mt-1 text-muted-foreground" : "mt-1 text-amber-700"}>
                    {answer || "Not answered. You can skip it. The writer will not make it up."}
                  </p>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setIndex(0)}
              className="rounded-lg border border-border px-3 py-2 text-xs font-semibold"
            >
              Review from start
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground"
            >
              Close interview
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-primary">
            Question {index + 1} of {questions.length}
          </p>
          <h5 className="text-base font-semibold leading-snug">{current?.question}</h5>
          <p className="text-xs leading-relaxed text-muted-foreground">{current?.help}</p>
          {current?.kind === "choice" ? (
            <select
              aria-label={current.question}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            >
              <option value="">Choose the closest match</option>
              {current.choices?.map((choice) => (
                <option key={choice} value={choice}>
                  {choice}
                </option>
              ))}
            </select>
          ) : (
            <textarea
              aria-label={current?.question}
              value={draft}
              maxLength={answerLimit}
              rows={4}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={current?.placeholder}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm leading-relaxed"
            />
          )}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-muted-foreground">
              {draft.length} / {answerLimit} characters
            </span>
            <span className="flex-1" />
            <button
              type="button"
              disabled={index === 0}
              onClick={() => setIndex((value) => Math.max(0, value - 1))}
              className="rounded-lg border border-border px-3 py-2 text-xs font-semibold disabled:opacity-40"
            >
              Back
            </button>
            <button
              type="button"
              onClick={advance}
              className="rounded-lg border border-border px-3 py-2 text-xs font-semibold"
            >
              Skip
            </button>
            <button
              type="button"
              disabled={!draft.trim()}
              onClick={save}
              className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-40"
            >
              Save and next
            </button>
          </div>
          {savedLabels.has(currentLabel.toLowerCase()) && (
            <p className="text-[11px] text-success">
              Saved. You can change the answer and save it again.
            </p>
          )}
          <p className="text-[11px] text-muted-foreground">
            Answers stay on this device for this grant. They go to the writer as your facts. Do not
            enter passwords or bank account numbers. Do not enter private IDs, like a Social
            Security number.
          </p>
        </div>
      )}

      <details className="rounded-lg border border-border bg-muted/20 p-3">
        <summary className="cursor-pointer text-xs font-semibold text-primary">
          Where to find the data
        </summary>
        <ul className="mt-2 space-y-1.5">
          {sources.map((source) => (
            <li key={source.url} className="text-[11px] leading-relaxed">
              <a
                href={source.url}
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-primary underline"
              >
                {source.label}
              </a>{" "}
              — {source.note}
            </li>
          ))}
        </ul>
      </details>

      <details className="rounded-lg border border-border bg-muted/20 p-3">
        <summary className="cursor-pointer text-xs font-semibold text-primary">
          Documents a funder may ask for, and what to do if you lack one
        </summary>
        <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
          Each funder asks for its own files. Read the notice first. Then ask the funder if it
          accepts something else. Do not create or change a document to fit a rule.
        </p>
        <ul className="mt-2 space-y-2">
          {documents.map((document) => (
            <li key={document.name} className="text-[11px] leading-relaxed">
              <p className="font-semibold text-foreground">{document.name}</p>
              <p className="text-muted-foreground">{document.note}</p>
              <p className="text-muted-foreground">
                <span className="font-semibold text-foreground">If you do not have it:</span>{" "}
                {document.alternative}
              </p>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
