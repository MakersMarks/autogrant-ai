import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import type { FunderPrompt } from "@/lib/ai/proposal-policy";
import type { ReadinessTrack } from "@/lib/drafting/readiness-interview";
import { challengeAnswer } from "@/lib/drafting/question-challenge";
import {
  starkAnswerPushback,
  starkCriterionKey,
  starkEligibilityGate,
  starkInterviewPlan,
  type StarkCriterion,
} from "@/lib/drafting/stark-interview";

type SkipState = {
  questions: string[];
  criteria: string[];
  /** Question id to the kind of follow-up the founder already saw and kept. */
  answered: Record<string, string>;
};

const EMPTY_SKIPS: SkipState = { questions: [], criteria: [], answered: {} };

function skipKey(storageKey: string | undefined): string | null {
  return storageKey ? `autogrant:stark-interview-skip:${storageKey}` : null;
}

function loadSkips(storageKey: string | undefined): SkipState {
  const key = skipKey(storageKey);
  if (!key || typeof localStorage === "undefined") return EMPTY_SKIPS;
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    const record = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
    const clean = (value: unknown) =>
      Array.isArray(value)
        ? value.filter((item): item is string => typeof item === "string").slice(-40)
        : [];
    const answered: Record<string, string> = {};
    const rawAnswered = record["answered"];
    if (rawAnswered && typeof rawAnswered === "object" && !Array.isArray(rawAnswered)) {
      for (const [key, value] of Object.entries(rawAnswered as Record<string, unknown>).slice(
        0,
        40,
      )) {
        if (typeof value === "string" && key.length <= 64) answered[key] = value.slice(0, 32);
      }
    }
    return { questions: clean(record["questions"]), criteria: clean(record["criteria"]), answered };
  } catch {
    return EMPTY_SKIPS;
  }
}

function storeSkips(storageKey: string | undefined, value: SkipState) {
  const key = skipKey(storageKey);
  if (!key || typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The interview still works without the saved copy.
  }
}

/**
 * Stark's pre-draft interview. Each question comes from the existing readiness
 * bank. With a weighted rubric, the interview keeps going until every criterion
 * worth at least 20% has a saved answer or a Not sure. The founder can skip,
 * but a vague answer gets a plain-language nudge first.
 */
export function StarkInterview({
  track,
  factsText,
  criteria = [],
  prompts,
  evidenceText,
  storageKey,
  onSaveFact,
  onDraft,
  draftBusy = false,
  onAskHelp,
}: {
  track: ReadinessTrack;
  factsText: string;
  criteria?: readonly StarkCriterion[] | undefined;
  /** The notice's extracted questions, in the funder's order. */
  prompts?: readonly FunderPrompt[] | undefined;
  /** Profile, budget and Vault evidence, checked before Stark asks again. */
  evidenceText?: string | undefined;
  /** The grant id, so Not sure stays with this grant between visits. */
  storageKey?: string | undefined;
  onSaveFact: (label: string, answer: string) => void;
  onDraft?: (() => void) | undefined;
  draftBusy?: boolean;
  /** Ask Stark to find the answer when the founder does not know it. */
  onAskHelp?: ((question: { label: string; question: string }) => void) | undefined;
}) {
  const plan = useMemo(
    () =>
      starkInterviewPlan({
        track,
        factsText,
        criteria,
        ...(prompts ? { prompts } : {}),
        ...(evidenceText ? { evidenceText } : {}),
      }),
    [track, factsText, criteria, prompts, evidenceText],
  );
  const gate = useMemo(() => starkEligibilityGate({ track, factsText }), [track, factsText]);
  const isMobile = useIsMobile();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [draft, setDraft] = useState("");
  // A founder who saved an answer after a question was asked gets no second run
  // at the same point. The nudge is advice, not a wall.
  const [skips, setSkips] = useState<SkipState>(() => loadSkips(storageKey));
  const [answered, setAnswered] = useState<Record<string, string>>(
    () => loadSkips(storageKey).answered,
  );
  const storedKey = useRef(storageKey);

  useEffect(() => {
    if (storedKey.current === storageKey) return;
    storedKey.current = storageKey;
    const saved = loadSkips(storageKey);
    setSkips(saved);
    setAnswered(saved.answered);
  }, [storageKey]);

  const highKeys = useMemo(
    () => new Set(plan.highWeight.map((item) => starkCriterionKey(item.criterion))),
    [plan.highWeight],
  );
  const remaining = useMemo(() => {
    const skippedQuestions = new Set(skips.questions);
    const skippedCriteria = new Set(skips.criteria);
    return plan.questions.filter((question) => {
      if (skippedQuestions.has(question.id)) return false;
      const matchedHigh = question.matchedCriteria
        .map((item) => starkCriterionKey(item.criterion))
        .filter((key) => highKeys.has(key));
      if (!matchedHigh.length) return true;
      return matchedHigh.some((key) => !skippedCriteria.has(key));
    });
  }, [plan.questions, highKeys, skips]);

  const current = remaining[0];
  const warning = current ? starkAnswerPushback(current, draft) : null;
  const draftWords = draft.trim() ? draft.trim().split(/\s+/u).length : 0;
  const overWords = current?.maxWords !== undefined && draftWords > current.maxWords;
  const overCharacters =
    current?.maxCharacters !== undefined && draft.length > current.maxCharacters;
  const hasSkips = skips.questions.length > 0 || skips.criteria.length > 0;
  const allSkipped = !current && plan.questions.length > 0;

  const clean = draft.replace(/\s+/gu, " ").trim();
  const challenge = clean.length > 0 ? challengeAnswer(clean) : null;
  const shownChallenge =
    challenge && current && answered[current.id] !== challenge.kind ? challenge : null;
  const save = () => {
    if (!current || !clean || overWords || overCharacters) return;
    if (challenge) {
      const next = { ...skips, answered: { ...answered, [current.id]: challenge.kind } };
      setAnswered(next.answered);
      storeSkips(storageKey, next);
    }
    onSaveFact(current.label, clean);
    toast.success("Saved. Stark will use this answer in the draft.");
    setDraft("");
  };
  const skip = () => {
    if (!current) return;
    const criteriaKeys = current.matchedCriteria
      .map((item) => starkCriterionKey(item.criterion))
      .filter((key) => highKeys.has(key));
    const next: SkipState = {
      questions: [...new Set([...skips.questions, current.id])].slice(-40),
      criteria: [...new Set([...skips.criteria, ...criteriaKeys])].slice(-40),
      answered,
    };
    setSkips(next);
    storeSkips(storageKey, next);
    setDraft("");
  };
  const reset = () => {
    setSkips(EMPTY_SKIPS);
    setAnswered(EMPTY_SKIPS.answered);
    storeSkips(storageKey, EMPTY_SKIPS);
    setDraft("");
  };

  const panel = (
    <section className="space-y-3 rounded-xl border border-primary/40 bg-background p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-sm font-bold">Stark's questions before you draft</h4>
        <span className="text-[11px] text-muted-foreground">
          {current ? `${remaining.length} left` : hasSkips ? "Not sure noted" : "Ready"}
        </span>
      </div>

      {!current ? (
        <div className="space-y-3">
          {plan.highWeight.length > 0 ? (
            <p className="text-xs leading-relaxed text-muted-foreground">
              Every high-weight scored area now has a saved answer or a Not sure. Saved answers go
              to the writer. Stark will not make up an answer you marked Not sure.
            </p>
          ) : allSkipped ? null : (
            <p className="text-xs leading-relaxed text-muted-foreground">
              Stark has the answers he needs for this pass. They are saved as facts. The next draft
              will use them.
            </p>
          )}
          {plan.unaskable.length > 0 && (
            <p className="text-xs leading-relaxed text-amber-300">
              The notice also scores{" "}
              {plan.unaskable.map((item) => `“${item.criterion}”`).join(", ")}. This interview has
              no question for {plan.unaskable.length === 1 ? "it" : "them"}. Check{" "}
              {plan.unaskable.length === 1 ? "it" : "them"} in the funder rubric.
            </p>
          )}
          {allSkipped && (
            <p className="text-xs leading-relaxed text-muted-foreground">
              You marked these as not sure. Stark will not make up an answer. The full readiness
              interview below has more prompts. You can come back to these.
            </p>
          )}
          {!gate.open && gate.question && (
            <p className="rounded-lg border border-amber-600/40 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
              <span className="font-semibold">Before drafting:</span> answer “{gate.question.label}”
              with a real answer. Stark cannot write an eligibility claim you have not confirmed.
              Not sure does not unlock the draft.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {!gate.open && gate.question && onAskHelp && (
              <button
                type="button"
                onClick={() =>
                  onAskHelp({ label: gate.question!.label, question: gate.question!.question })
                }
                className="rounded-lg border border-primary/50 px-3 py-2 text-xs font-semibold text-primary"
              >
                Help me find the answer
              </button>
            )}
            {hasSkips && (
              <button
                type="button"
                onClick={reset}
                className="rounded-lg border border-border px-3 py-2 text-xs font-semibold"
              >
                Return to the questions
              </button>
            )}
            {!allSkipped && onDraft && (
              <button
                type="button"
                disabled={draftBusy || !gate.open}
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
            Stark is your grant strategist. He asks what a reviewer will care about most. He uses
            this funder's published rubric. If the rubric has weights, he keeps asking about each
            scored area worth 20% or more. You can answer or pick Not sure. Give the real number. If
            you do not have it, pick Not sure. He will not make one up.
          </p>

          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-primary">
              Next question · {current.label}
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
            {current.reviewerInstructions && (
              <p className="rounded-lg border border-border bg-secondary/40 px-3 py-2 text-[11px] leading-relaxed text-foreground">
                <span className="font-semibold">The notice says:</span>{" "}
                {current.reviewerInstructions}
              </p>
            )}
            <p className="text-xs leading-relaxed text-muted-foreground">{current.help}</p>
            {(current.maxWords !== undefined || current.maxCharacters !== undefined) && (
              <p className="text-[11px] text-muted-foreground">
                Funder limit:{" "}
                {[
                  current.maxWords === undefined ? "" : `${current.maxWords} words`,
                  current.maxCharacters === undefined ? "" : `${current.maxCharacters} characters`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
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
              maxLength={2000}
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

          {shownChallenge && clean.length > 0 && (
            <p
              role="status"
              className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-[11px] leading-relaxed text-foreground"
            >
              <span className="font-semibold">Stark asks:</span> {shownChallenge.ask}
              {" "}
              A vague answer will not count as proof for a scored area.
            </p>
          )}

          {overWords || overCharacters ? (
            <p role="status" className="text-[11px] font-semibold text-destructive">
              You are over the funder's limit. Shorten the answer before you save it.
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-muted-foreground">
              {current.kind === "choice"
                ? "Choose one"
                : `${draftWords}${current.maxWords === undefined ? "" : ` / ${current.maxWords}`} words · ${draft.length}${current.maxCharacters === undefined ? "" : ` / ${current.maxCharacters}`} characters`}
            </span>
            <span className="flex-1" />
            {onAskHelp && (
              <button
                type="button"
                onClick={() => onAskHelp({ label: current.label, question: current.question })}
                className="rounded-lg border border-border px-3 py-2 text-xs font-semibold"
              >
                I don't know — help me find it
              </button>
            )}
            <button
              type="button"
              onClick={skip}
              className="rounded-lg border border-border px-3 py-2 text-xs font-semibold"
            >
              Not sure
            </button>
            <button
              type="button"
              disabled={!clean || overWords || overCharacters}
              onClick={save}
              className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-40"
            >
              {warning || challenge ? "Save anyway" : "Save answer"}
            </button>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Saved on this device for this grant. Sent to the writer as your fact. Do not enter
            passwords or bank account numbers. Do not enter private IDs, like a Social Security
            number.
          </p>
        </div>
      )}
    </section>
  );
  if (!isMobile) return panel;
  return (
    <>
      <button
        type="button"
        onClick={() => setSheetOpen(true)}
        className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border border-primary/40 bg-background px-4 py-3 text-left"
      >
        <span>
          <span className="block text-sm font-bold">Stark&apos;s questions before you draft</span>
          <span className="mt-0.5 block text-[11px] text-muted-foreground">
            {current ? `${remaining.length} left · tap to answer` : "Tap to review your answers"}
          </span>
        </span>
        <span aria-hidden className="text-lg text-primary">
          ›
        </span>
      </button>
      <Drawer open={sheetOpen} onOpenChange={setSheetOpen}>
        <DrawerContent className="max-h-[88dvh]">
          <DrawerHeader className="text-left">
            <DrawerTitle>Stark&apos;s questions before you draft</DrawerTitle>
            <DrawerDescription className="text-xs text-muted-foreground">
              Answer in your own words. Stark uses these facts in the draft.
            </DrawerDescription>
          </DrawerHeader>
          <div className="overflow-y-auto px-4 pb-8">{panel}</div>
        </DrawerContent>
      </Drawer>
    </>
  );
}
