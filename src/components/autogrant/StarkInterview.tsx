import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { ReadinessTrack } from "@/lib/drafting/readiness-interview";
import {
  starkAnswerPushback,
  starkQuestionsFor,
  type StarkCriterion,
} from "@/lib/drafting/stark-interview";

/**
 * Stark's three-question interview before drafting. Each question comes from
 * the existing readiness bank and is ordered by the funder's own rubric. The
 * founder can skip, but a vague answer gets a plain-language nudge first.
 */
export function StarkInterview({
  track,
  factsText,
  criteria = [],
  onSaveFact,
  onDraft,
  draftBusy = false,
}: {
  track: ReadinessTrack;
  factsText: string;
  criteria?: readonly StarkCriterion[] | undefined;
  onSaveFact: (label: string, answer: string) => void;
  onDraft?: (() => void) | undefined;
  draftBusy?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const [skipped, setSkipped] = useState<string[]>([]);
  const questions = useMemo(
    () => starkQuestionsFor({ track, factsText, criteria }),
    [track, factsText, criteria],
  );
  const remaining = questions.filter((question) => !skipped.includes(question.id));
  const current = remaining[0];
  const warning = current ? starkAnswerPushback(current, draft) : null;
  const position = current ? questions.findIndex((question) => question.id === current.id) + 1 : 0;
  const allSkipped = !current && questions.length > 0;

  useEffect(() => {
    setDraft("");
  }, [current?.id]);

  const clean = draft.replace(/\s+/gu, " ").trim();
  const save = () => {
    if (!current || !clean) return;
    onSaveFact(current.label, clean);
    toast.success("Saved. Stark will use this answer in the draft.");
    setDraft("");
  };
  const skip = () => {
    if (!current) return;
    setSkipped((value) => [...value, current.id]);
    setDraft("");
  };

  return (
    <section className="space-y-3 rounded-xl border border-primary/40 bg-background p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-sm font-bold">Stark's questions before you draft</h4>
        <span className="text-[11px] text-muted-foreground">
          {current ? `${remaining.length} left` : allSkipped ? "Not answered" : "Ready"}
        </span>
      </div>

      {!current ? (
        <div className="space-y-3">
          <p className="text-xs leading-relaxed text-muted-foreground">
            {allSkipped
              ? "You marked these as not sure. Stark will not invent an answer. The full readiness interview below has more prompts, and you can come back to these."
              : "Stark has the answers he needs for this pass. They are saved as facts, and the next draft will use them."}
          </p>
          <div className="flex flex-wrap gap-2">
            {allSkipped && (
              <button
                type="button"
                onClick={() => setSkipped([])}
                className="rounded-lg border border-border px-3 py-2 text-xs font-semibold"
              >
                Return to the questions
              </button>
            )}
            {!allSkipped && onDraft && (
              <button
                type="button"
                disabled={draftBusy}
                onClick={onDraft}
                className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-40"
              >
                {draftBusy ? "Writing…" : "Draft with these answers"}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-xs leading-relaxed text-muted-foreground">
            Stark is your grant strategist. He asks the questions a reviewer will care about most,
            using this funder's published rubric. Give the real number. If you do not have it,
            choose Not sure. He will not make one up.
          </p>

          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-primary">
              Question {position} of {questions.length} · {current.label}
            </p>
            <h5 className="text-base font-semibold leading-snug">{current.question}</h5>
            <p className="rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
              <span className="font-semibold text-foreground">Why reviewers care:</span>{" "}
              {current.why}
            </p>
            {current.matchedCriteria.length > 0 && (
              <p className="text-[11px] text-muted-foreground">
                This answers the funder's{" "}
                {current.matchedCriteria
                  .map(
                    (item) =>
                      `“${item.criterion}”${item.weightPercent === undefined ? "" : ` (${item.weightPercent}%)`}`,
                  )
                  .join(" and ")}{" "}
                criterion.
              </p>
            )}
            <p className="text-xs leading-relaxed text-muted-foreground">{current.help}</p>
          </div>

          {current.kind === "choice" ? (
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
              aria-label={current.question}
              value={draft}
              maxLength={300}
              rows={4}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={current.placeholder}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm leading-relaxed"
            />
          )}

          {warning && clean.length > 0 && (
            <p
              role="status"
              className="rounded-lg border border-amber-600/40 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900"
            >
              <span className="font-semibold">Stark's note:</span> {warning}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-muted-foreground">
              {current.kind === "choice" ? "Choose one" : `${draft.length} / 300 characters`}
            </span>
            <span className="flex-1" />
            <button
              type="button"
              onClick={skip}
              className="rounded-lg border border-border px-3 py-2 text-xs font-semibold"
            >
              Not sure
            </button>
            <button
              type="button"
              disabled={!clean}
              onClick={save}
              className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-40"
            >
              {warning ? "Save anyway" : "Save answer"}
            </button>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Saved on this device for this grant and sent to the writer as your fact. Do not enter
            passwords, bank account numbers, Social Security numbers, or other secrets.
          </p>
        </div>
      )}
    </section>
  );
}
