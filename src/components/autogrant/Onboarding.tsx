import { useEffect, useId, useMemo, useRef, useState } from "react";
import { sectorName } from "@/lib/grants";
import {
  CAPITAL_CHOICES,
  ENTITY_CHOICES,
  GEOGRAPHY_CHOICES,
  SECTOR_CHOICES,
  STAGE_CHOICES,
  UNIQUE_CHOICES,
  US_STATE_OPTIONS,
  isChoiceTagged,
  toggleChoiceTag,
  type Choice,
} from "@/lib/intake-choices";
import { useLocationFields } from "@/lib/location/use-location-fields";
import { QuizStep } from "@/components/autogrant/QuizStep";
import { BusinessFollowUps, BusinessStoryField } from "./BusinessInterview";
import {
  answersWithQuizPrefills,
  businessFollowUpQuestionsFor,
  quizAnswersFromProfile,
  type BusinessAnswer,
} from "@/lib/business-interview";
import { deriveQuizOutcome } from "@/lib/quiz/derive";
import {
  readinessNextStep,
  readinessTrackFor,
  readinessTrackLabel,
} from "@/lib/drafting/readiness-interview";
import {
  loadQuizAnswers,
  saveQuizAnswers,
  saveQuizDisclosureNotes,
  saveQuizNotes,
} from "@/lib/quiz/storage";
import type { QuizAnswers } from "@/lib/quiz/types";
import { loadGuestQuizTags, loadQuizBusiness, quizBusiness } from "@/lib/quiz/business-choice";
import { legalEntityFromTags, legalEntityProfileValue } from "@/lib/grants/preview-fit";
import { identityTagsOnly } from "@/lib/grants-gov/scoring";

export type ProfileInput = {
  project_name?: string;
  entity_type: string;
  sector_code: string;
  industry?: string;
  funding_goal: string;
  demographics: string[];
  lifecycle_stage: string;
  location: string;
  funding_purpose: string;
  voice_sample?: string;
  business_answers?: BusinessAnswer[];
};

/** The guest legal setup includes a partnership, so Step 1 shows it too. */
const ONBOARDING_ENTITY_CHOICES: readonly Choice[] = ENTITY_CHOICES.some(
  (choice) => choice.value === "Partnership",
)
  ? ENTITY_CHOICES
  : [
      ...ENTITY_CHOICES,
      {
        value: "Partnership",
        help: "Two or more people own the registered business together.",
      },
    ];

const ONBOARDING_DRAFT_PREFIX = "autogrant.onboardingDraft:";
const ONBOARDING_STEP_PREFIX = "autogrant.onboardingStep:";

function draftKeyFor(userId: string | undefined) {
  return userId ? `${ONBOARDING_DRAFT_PREFIX}${userId}` : "";
}

function stepKeyFor(userId: string | undefined) {
  return userId ? `${ONBOARDING_STEP_PREFIX}${userId}` : "";
}

/** The step the wizard should reopen on, clamped to a real step. */
function savedStep(userId: string | undefined): number {
  const key = stepKeyFor(userId);
  if (!key || typeof window === "undefined") return 1;
  const value = Number(window.localStorage.getItem(key));
  return Number.isInteger(value) && value >= 1 && value <= 6 ? value : 1;
}

/** A draft may fill a blank field, never overwrite a saved profile answer. */
// eslint-disable-next-line react-refresh/only-export-components -- the workspace reuses this merge on load.
export function mergeOnboardingDraft<T extends ProfileInput>(
  base: T,
  userId: string | undefined,
): T {
  if (!userId || typeof window === "undefined") return base;
  try {
    const raw = window.localStorage.getItem(draftKeyFor(userId));
    if (!raw) return base;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return base;
    const draft = parsed as Record<string, unknown>;
    const allowed = new Set([
      "project_name",
      "entity_type",
      "sector_code",
      "industry",
      "funding_goal",
      "demographics",
      "lifecycle_stage",
      "location",
      "funding_purpose",
      "voice_sample",
      "business_answers",
    ]);
    const next = { ...base } as Record<string, unknown>;
    for (const [key, value] of Object.entries(draft)) {
      if (!allowed.has(key) || value === undefined || value === null || value === "") continue;
      const current = next[key];
      const blank =
        current === undefined || current === "" || (Array.isArray(current) && current.length === 0);
      if (blank) next[key] = value;
    }
    return next as T;
  } catch {
    return base;
  }
}

/**
 * One selectable answer. The explanation sits outside the button so the
 * button's name stays the label itself, and screen readers still announce the
 * help through aria-describedby.
 */
function ChoiceRow({
  choice,
  active,
  onSelect,
}: {
  choice: Choice;
  active: boolean;
  onSelect: () => void;
}) {
  const helpId = useId();
  return (
    <div
      className={`rounded-xl border transition ${
        active ? "border-teal-700 bg-teal-50" : "border-slate-300 bg-white"
      }`}
    >
      <button
        type="button"
        aria-pressed={active}
        aria-describedby={helpId}
        onClick={onSelect}
        className={`w-full p-4 text-left font-semibold transition ${active ? "text-primary" : ""}`}
      >
        {choice.label ?? choice.value}
        {active ? <span aria-hidden="true"> ✓</span> : null}
      </button>
      <p id={helpId} className="-mt-1 px-4 pb-3 text-xs leading-relaxed text-muted-foreground">
        {choice.help}
      </p>
    </div>
  );
}

export function Onboarding({
  initial,
  onComplete,
  onExit,
  userId,
}: {
  initial: ProfileInput;
  onComplete: (p: ProfileInput) => Promise<void>;
  /** Closes the wizard without marking the profile complete. */
  onExit?: () => void;
  /** Scopes the unfinished draft so a shared browser never reuses it. */
  userId?: string;
}) {
  const [step, setStep] = useState(() => savedStep(userId));
  const [p, setP] = useState<ProfileInput>(() => {
    // The quiz answers carry into the new profile: a picked or typed trade fills
    // a blank Industry, and the picked state and town fill a blank location. A
    // saved profile value still wins, and both fields stay editable.
    const choice = loadQuizBusiness();
    const tradeLabel = choice?.key ? quizBusiness(choice.key, choice.description).label : "";
    const quizLocation = choice?.state
      ? choice.city?.trim()
        ? `${choice.city.trim()}, ${choice.state}`
        : choice.state
      : "";
    // A guest legal-setup or identity answer in this tab carries into the new
    // profile when the saved profile has no answer yet. A saved profile wins.
    const guestTags = loadGuestQuizTags();
    const guestEntity = legalEntityFromTags(guestTags);
    const guestIdentity = identityTagsOnly(guestTags);
    return mergeOnboardingDraft(
      {
        ...initial,
        industry: initial.industry?.trim() || choice?.description || tradeLabel,
        lifecycle_stage: initial.lifecycle_stage ?? "",
        location: initial.location?.trim() || quizLocation,
        funding_purpose: initial.funding_purpose ?? "",
        entity_type:
          initial.entity_type?.trim() || (guestEntity ? legalEntityProfileValue(guestEntity) : ""),
        demographics: initial.demographics?.length > 0 ? initial.demographics : guestIdentity,
        voice_sample: initial.voice_sample ?? "",
        business_answers: initial.business_answers ?? [],
      },
      userId,
    );
  });
  const draftKey = draftKeyFor(userId);
  useEffect(() => {
    if (!draftKey || typeof window === "undefined") return;
    try {
      window.localStorage.setItem(draftKey, JSON.stringify(p));
    } catch {
      // A blocked or full store must not break onboarding.
    }
  }, [p, draftKey]);
  // A reload must not send the founder back to Step 1 and make them retype what
  // they already answered. The step and the answers now resume together.
  useEffect(() => {
    const key = stepKeyFor(userId);
    if (!key || typeof window === "undefined") return;
    try {
      window.localStorage.setItem(key, String(step));
    } catch {
      // A blocked store must not break onboarding.
    }
  }, [step, userId]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const bodyRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [step]);
  const [quizAnswers, setQuizAnswers] = useState<QuizAnswers>(() => ({
    ...loadQuizAnswers(),
    // The profile is the current answer. An older quiz sitting must not put a
    // stale entity, stage, industry, name, location, goal, capital use, or
    // identity fact back into the quiz.
    ...quizAnswersFromProfile(p),
  }));
  // The wizard already asked sector in Step 2, so the adaptive quiz must not
  // ask the finer sector question again before the review step.
  const quizSkipIds = useMemo(
    () => new Set<string>(p.sector_code?.trim() ? ["b_sector"] : []),
    [p.sector_code],
  );

  // The quiz is the only demographic intake: it asks the 51% ownership question
  // once and branches from there, then hands matching tags, profile fill-ins and
  // self-reported facts to the rest of the app. Nothing answered earlier in the
  // wizard is overwritten.
  const applyQuiz = (next: QuizAnswers) => {
    setQuizAnswers(next);
    saveQuizAnswers(next);
    const outcome = deriveQuizOutcome(next);
    saveQuizNotes(outcome.documentNotes);
    // Sensitive facts are stored apart from the notes every draft receives.
    saveQuizDisclosureNotes(outcome.disclosureNotes);
    setP((current) => {
      const patch = outcome.profilePatch;
      return {
        ...current,
        demographics: [...new Set([...current.demographics, ...outcome.demographics])],
        project_name: current.project_name?.trim()
          ? current.project_name
          : (patch.project_name ?? current.project_name ?? ""),
        industry: current.industry?.trim()
          ? current.industry
          : (patch.industry ?? current.industry ?? ""),
        lifecycle_stage: current.lifecycle_stage?.trim()
          ? current.lifecycle_stage
          : (patch.lifecycle_stage ?? current.lifecycle_stage ?? ""),
        funding_goal: current.funding_goal?.trim()
          ? current.funding_goal
          : (patch.funding_goal ?? current.funding_goal ?? ""),
        funding_purpose: current.funding_purpose?.trim()
          ? current.funding_purpose
          : (patch.funding_purpose ?? current.funding_purpose ?? ""),
        entity_type: current.entity_type?.trim()
          ? current.entity_type
          : (patch.entity_type ?? current.entity_type ?? ""),
        location: current.location?.trim()
          ? current.location
          : (patch.location ?? current.location ?? ""),
      };
    });
  };

  // Runs once, automatically, when the wizard opened without a location. A
  // saved city/state is never replaced by the device's location.
  const { place, locating, locationNote, fillLocationFromDevice, setCity, setState } =
    useLocationFields(p.location, (updater) =>
      setP((current) => ({ ...current, location: updater(current.location) })),
    );

  const toggleTag = (option: string) => {
    setP({ ...p, demographics: toggleChoiceTag(p.demographics, option) });
  };

  const choiceList = (
    title: string,
    subtitle: string,
    choices: readonly Choice[],
    field: "entity_type" | "sector_code",
  ) => (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-display font-bold">{title}</h2>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{subtitle}</p>
      </div>
      <div className="space-y-2">
        {choices.map((choice) => (
          <ChoiceRow
            key={choice.value}
            choice={choice}
            active={p[field] === choice.value}
            onSelect={() => setP({ ...p, [field]: choice.value })}
          />
        ))}
      </div>
    </div>
  );

  const answeredFollowUps = answersWithQuizPrefills(
    p.business_answers ?? [],
    businessFollowUpQuestionsFor({
      story: p.voice_sample ?? "",
      sectorCode: p.sector_code,
      industry: p.industry,
      stage: p.lifecycle_stage,
    }),
    quizAnswers,
  ).filter((answer) => answer.answer.trim()).length;

  const qualifierCards = [
    {
      title: "Location & Geography",
      subtitle:
        "Your city and state decide which local programs you match. They also fill in the local need and cover page in every draft.",
      content: (
        <div className="space-y-4">
          <div className="space-y-3 rounded-xl border border-slate-300 bg-white p-4">
            <div>
              <h3 className="text-sm font-semibold">Where is your business?</h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Type the city and state where you operate, or let your device fill them in.
              </p>
            </div>
            <button
              type="button"
              onClick={fillLocationFromDevice}
              disabled={locating}
              className="w-full rounded-xl border border-primary px-4 py-2 text-sm font-semibold text-primary transition hover:bg-primary/10 disabled:opacity-50"
            >
              {locating ? "Finding your location…" : "Use my current location"}
            </button>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              This fills in by itself when your browser allows it. The button tries again if it does
              not. Your coordinates go once to this app and the U.S. Census Bureau geocoder. We do
              not store them.
            </p>
            {locationNote && (
              <p role="status" className="text-xs leading-relaxed text-foreground">
                {locationNote}
              </p>
            )}
            <label className="block space-y-1 text-xs text-muted-foreground">
              City <span className="text-destructive">*</span>
              <input
                aria-label="City"
                value={place.city}
                maxLength={100}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g. Davenport"
                className="w-full p-3 rounded-xl border border-slate-300 bg-white text-foreground"
              />
            </label>
            <label className="block space-y-1 text-xs text-muted-foreground">
              State <span className="text-destructive">*</span>
              <select
                aria-label="US State"
                value={place.stateCode}
                onChange={(e) => setState(e.target.value)}
                className="w-full p-3 rounded-xl border border-slate-300 bg-white text-foreground"
              >
                <option value="">Select a state</option>
                {US_STATE_OPTIONS.map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div>
            <h3 className="text-sm font-semibold">Other place-based rules</h3>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Optional. Pick any that apply. Each one has a short note.
            </p>
          </div>
          <div className="space-y-2">
            {GEOGRAPHY_CHOICES.map((choice) => (
              <ChoiceRow
                key={choice.value}
                choice={choice}
                active={isChoiceTagged(p.demographics, choice.value)}
                onSelect={() => toggleTag(choice.value)}
              />
            ))}
          </div>
        </div>
      ),
    },
    {
      title: "Business Stage",
      subtitle:
        "This tells us how far along your business is. It decides which programs fit you now. It also sets the next questions and documents.",
      content: (
        <div className="space-y-2">
          {STAGE_CHOICES.map((choice) => (
            <ChoiceRow
              key={choice.value}
              choice={choice}
              active={p.lifecycle_stage === choice.value}
              onSelect={() => setP({ ...p, lifecycle_stage: choice.value })}
            />
          ))}
          {p.lifecycle_stage ? (
            <div className="rounded-xl border border-primary/30 bg-primary/5 p-3">
              <p className="text-xs font-semibold">What this stage changes</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {readinessNextStep(readinessTrackFor(p.lifecycle_stage, p.entity_type))}
              </p>
            </div>
          ) : null}
        </div>
      ),
    },
    {
      title: "Primary Capital Need",
      subtitle: "What the money would pay for. Pick the largest share of the budget.",
      content: (
        <div className="space-y-2">
          {CAPITAL_CHOICES.map((choice) => (
            <ChoiceRow
              key={choice.value}
              choice={choice}
              active={p.funding_purpose === choice.value}
              onSelect={() => setP({ ...p, funding_purpose: choice.value })}
            />
          ))}
        </div>
      ),
    },
    {
      title: "Industry & Unique Identifiers",
      subtitle:
        "We need your industry to match grants. The IDs below are optional. They open a few special programs.",
      content: (
        <div className="space-y-3">
          <label className="block space-y-1 text-xs text-muted-foreground">
            Industry
            <input
              aria-label="Industry / niche"
              value={p.industry}
              maxLength={200}
              onChange={(e) => setP({ ...p, industry: e.target.value })}
              placeholder="e.g. food business, creative studio, clean energy"
              className="w-full p-3 rounded-xl border border-slate-300 bg-white text-foreground"
            />
            <span className="block text-[11px] leading-relaxed">
              A few words are enough. We use it to find programs for your industry.
            </span>
          </label>
          <div className="space-y-2 border-t border-border pt-3">
            <p className="text-sm font-semibold">More questions about your business</p>
            <BusinessFollowUps
              story={p.voice_sample ?? ""}
              sectorCode={p.sector_code}
              industry={p.industry}
              stage={p.lifecycle_stage}
              answers={p.business_answers ?? []}
              quizAnswers={quizAnswers}
              onChange={(business_answers) => setP({ ...p, business_answers })}
            />
          </div>
          <div className="space-y-2">
            {UNIQUE_CHOICES.map((choice) => (
              <ChoiceRow
                key={choice.value}
                choice={choice}
                active={isChoiceTagged(p.demographics, choice.value)}
                onSelect={() => toggleTag(choice.value)}
              />
            ))}
          </div>
        </div>
      ),
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Set up your workspace"
      className="flex h-[100dvh] max-h-[100dvh] w-full items-center justify-center overflow-hidden bg-slate-50 p-2 sm:p-6"
    >
      <div className="flex max-h-[calc(100dvh-1rem)] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-xl sm:max-h-[min(90dvh,56rem)]">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-3 text-xs text-muted-foreground sm:px-8 sm:py-4">
          <span className="font-bold uppercase tracking-wider text-primary">Step {step} of 6</span>
          {onExit && (
            <button
              type="button"
              onClick={onExit}
              className="min-h-9 whitespace-nowrap rounded-full border border-border px-3 py-1.5 text-[11px] font-semibold text-muted-foreground transition hover:bg-muted"
            >
              Finish later
            </button>
          )}
        </div>
        <div
          ref={bodyRef}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-8 sm:py-6"
        >
          <div className="space-y-5">
            {step === 1 && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-xl font-display font-bold">Who is applying?</h2>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                    We put this name on every application you make.
                  </p>
                </div>
                <label className="block space-y-1 text-xs text-muted-foreground">
                  Project / business name
                  <input
                    aria-label="Project / business name"
                    value={p.project_name ?? ""}
                    onChange={(e) => setP({ ...p, project_name: e.target.value })}
                    placeholder="e.g., Mom's Catering Kitchen"
                    className="w-full rounded-xl border border-slate-300 bg-white p-3 text-foreground"
                  />
                  <span className="block text-[11px] leading-relaxed">
                    Leave it blank if the business does not have a name yet.
                  </span>
                </label>
                <BusinessStoryField
                  value={p.voice_sample ?? ""}
                  industry={p.industry}
                  fundingPurpose={p.funding_purpose}
                  onChange={(voice_sample) => setP({ ...p, voice_sample })}
                />
                {choiceList(
                  "What is your business entity type?",
                  "The legal type of your business. Pick the closest one. You can change it later.",
                  ONBOARDING_ENTITY_CHOICES,
                  "entity_type",
                )}
              </div>
            )}
            {step === 2 &&
              choiceList(
                "Which sector fits best?",
                "The sector decides which federal and state programs we search. Pick the closest fit.",
                SECTOR_CHOICES,
                "sector_code",
              )}
            {step === 3 && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-xl font-display font-bold">How much funding do you need?</h2>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                    A rough total is fine. We use it to match award sizes. It is not a promise of
                    money.
                  </p>
                </div>
                <label className="block space-y-1 text-xs text-muted-foreground">
                  Funding goal amount
                  <input
                    aria-label="Funding goal amount"
                    type="number"
                    min="1"
                    value={p.funding_goal.replace(/[^\d]/g, "")}
                    onChange={(e) => setP({ ...p, funding_goal: e.target.value })}
                    placeholder="e.g., 250000"
                    className="w-full p-3 rounded-xl border border-slate-300 bg-white text-foreground"
                  />
                  <span className="block text-[11px] leading-relaxed">
                    Dollars, no commas needed. You can change it at any time.
                  </span>
                </label>
              </div>
            )}
            {step === 4 && (
              <QuizStep answers={quizAnswers} onChange={applyQuiz} skipQuestionIds={quizSkipIds} />
            )}
            {step === 5 && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-xl font-display font-bold">Review your details</h2>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                    These facts come from your earlier answers. Change any that are wrong. We do not
                    ask the same fact twice.
                  </p>
                </div>
                {qualifierCards.map((card, index) => (
                  <section
                    key={card.title}
                    aria-label={`Section ${index + 1} of ${qualifierCards.length}: ${card.title}`}
                    className="space-y-2 border-t border-border pt-4 first:border-0 first:pt-0"
                  >
                    <h3 className="text-base font-semibold">{card.title}</h3>
                    <p className="text-sm leading-relaxed text-muted-foreground">{card.subtitle}</p>
                    {card.content}
                  </section>
                ))}
              </div>
            )}
            {step === 6 && (
              <div className="space-y-3">
                <h2 className="text-xl font-display font-bold">Your profile is ready</h2>
                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
                  <p>
                    <strong>Project:</strong> {p.project_name || "Not specified"}
                  </p>
                  <p>
                    <strong>Business story:</strong>{" "}
                    {p.voice_sample?.trim()
                      ? `${p.voice_sample.trim().slice(0, 180)}${p.voice_sample.trim().length > 180 ? "…" : ""}`
                      : "Not specified"}
                  </p>
                  <p>
                    <strong>Follow-ups answered:</strong> {answeredFollowUps}
                  </p>
                  <p>
                    <strong>Entity type:</strong> {p.entity_type}
                  </p>
                  <p>
                    <strong>Sector:</strong>{" "}
                    {p.sector_code ? sectorName(p.sector_code) : "Not chosen yet"}
                  </p>
                  <p>
                    <strong>Goal:</strong> {p.funding_goal}
                  </p>
                  <p>
                    <strong>Demographics:</strong> {p.demographics.join(", ") || "None"}
                  </p>
                  <p>
                    <strong>Lifecycle:</strong> {p.lifecycle_stage || "Not specified"}
                  </p>
                  {p.lifecycle_stage ? (
                    <>
                      <p>
                        <strong>Readiness track:</strong>{" "}
                        {readinessTrackLabel(readinessTrackFor(p.lifecycle_stage, p.entity_type))}
                      </p>
                      <p className="text-[11px] leading-relaxed text-muted-foreground">
                        {readinessNextStep(readinessTrackFor(p.lifecycle_stage, p.entity_type))}
                      </p>
                    </>
                  ) : null}
                  <p>
                    <strong>City:</strong> {place.city || "Not specified"}
                  </p>
                  <p>
                    <strong>State:</strong> {place.stateName || "Not specified"}
                  </p>
                  <p>
                    <strong>Capital Need:</strong> {p.funding_purpose || "Not specified"}
                  </p>
                </div>
                {saveError && (
                  <p role="alert" className="text-sm text-destructive">
                    {saveError}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="shrink-0 border-t border-slate-200 bg-white px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:px-8 sm:py-4">
          <div className="flex gap-3">
            {step > 1 && (
              <button
                onClick={() => setStep(step - 1)}
                className="min-h-11 rounded-xl bg-secondary px-5 py-3 text-xs font-bold uppercase text-secondary-foreground"
              >
                Back
              </button>
            )}
            <button
              disabled={saving}
              onClick={async () => {
                if (step < 6) return setStep(step + 1);
                // Without these two the dashboard cannot leave its empty state and
                // grant scoring refuses to run, so the wizard must not certify a
                // profile that is missing them.
                const missingIntake = [
                  !p.entity_type.trim() && "business entity type",
                  !p.sector_code.trim() && "sector",
                  !p.industry?.trim() && "industry",
                  !p.lifecycle_stage.trim() && "business stage",
                  !p.funding_purpose.trim() && "primary capital need",
                  !p.funding_goal.trim() && "funding goal",
                  (p.voice_sample?.trim().length ?? 0) < 20 && "business story",
                ].filter(Boolean) as string[];
                if (missingIntake.length) {
                  setSaveError(
                    `Grant matching needs a few more answers. Add: ${missingIntake.join(", ")}. Use Back to fill them in.`,
                  );
                  return;
                }
                if (!place.city.trim() || !place.stateCode) {
                  setSaveError(
                    "Add your city and state. Grant matching and drafts use your location.",
                  );
                  return;
                }
                setSaving(true);
                setSaveError("");
                try {
                  const questions = businessFollowUpQuestionsFor({
                    story: p.voice_sample ?? "",
                    sectorCode: p.sector_code,
                    industry: p.industry,
                    stage: p.lifecycle_stage,
                  });
                  const business_answers = answersWithQuizPrefills(
                    p.business_answers ?? [],
                    questions,
                    quizAnswers,
                  )
                    .map((answer) => {
                      const question = questions.find((item) => item.id === answer.id);
                      return question
                        ? { ...answer, label: question.label, question: question.question }
                        : null;
                    })
                    .filter((answer): answer is BusinessAnswer => Boolean(answer));
                  await onComplete({ ...p, business_answers });
                  if (draftKey) window.localStorage.removeItem(draftKey);
                  const savedStepKey = stepKeyFor(userId);
                  if (savedStepKey) window.localStorage.removeItem(savedStepKey);
                } catch (error) {
                  setSaveError(
                    error instanceof Error
                      ? error.message
                      : "Could not save your profile. Please try again.",
                  );
                } finally {
                  setSaving(false);
                }
              }}
              className="min-h-11 flex-1 rounded-xl bg-primary px-4 py-3 text-xs font-bold uppercase text-primary-foreground disabled:opacity-50"
            >
              {step === 6 ? (saving ? "Saving…" : "Launch Web Platform") : "Continue"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
