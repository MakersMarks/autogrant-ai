import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { BusinessSemanticReflection } from "./BusinessInterview";
import { SEMANTIC_STORY_PLACEHOLDER } from "@/lib/grants/business-semantic-profile";
import { saveEligibilityFacts, saveIntake } from "@/lib/ai/ai.functions";
import type { Intake } from "@/lib/ai/proposal-policy";
import {
  EMPTY_ELIGIBILITY_FACTS,
  INCOME_BAND_OPTIONS,
  answeredEligibilityFacts,
  type EligibilityFacts,
  type IncomeBand,
} from "@/lib/grants/eligibility-facts";
import { lifecycleStageOptions, US_STATE_OPTIONS } from "@/lib/intake-choices";
import { OFFICIAL_SECTORS } from "@/lib/grants";
import { useLocationFields } from "@/lib/location/use-location-fields";

/** A blank field is unknown, never zero. */
function parseFact(value: string): number | null {
  if (value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : null;
}

export function IntakeStudio({
  initial,
  facts = EMPTY_ELIGIBILITY_FACTS,
  factsSupported = false,
  ready = true,
  onFactsSaved,
  onSaved,
  onError,
}: {
  initial: Intake;
  facts?: EligibilityFacts;
  /** The profile row has the four fact columns; until it does, the inputs stay hidden. */
  factsSupported?: boolean;
  /**
   * The saved profile has arrived. Until it has, a save would send blank fields
   * over real data, so the button stays off and the form says why.
   */
  ready?: boolean;
  onFactsSaved?: (facts: EligibilityFacts) => void;
  onSaved: (value: Intake) => void;
  onError: (message: string) => void;
}) {
  const [intake, setIntake] = useState(initial);
  const storyRef = useRef<HTMLTextAreaElement>(null);
  const [factsDraft, setFactsDraft] = useState(() => answeredEligibilityFacts(facts));
  const [busy, setBusy] = useState(false);
  const save = useServerFn(saveIntake);
  const saveFacts = useServerFn(saveEligibilityFacts);
  useEffect(() => {
    setIntake(initial);
  }, [initial]);
  useEffect(() => {
    setFactsDraft(answeredEligibilityFacts(facts));
  }, [facts]);
  const persist = async () => {
    const value = await save({ data: intake });
    // The intake is committed: report it before the facts call, so a failure there
    // cannot make a saved intake look unsaved.
    onSaved(value);
    if (factsSupported) {
      const savedFacts = await saveFacts({ data: factsDraft });
      onFactsSaved?.(savedFacts);
    }
  };
  const inputClass =
    "w-full rounded-md border border-input bg-background p-2 text-sm text-foreground";
  const fields: {
    key: keyof Omit<Intake, "demographics" | "location">;
    label: string;
    help: string;
    required?: boolean;
  }[] = [
    {
      key: "project_name",
      label: "Project / venture name",
      help: "The name the business or project goes by.",
      required: true,
    },
    {
      key: "industry",
      label: "Industry",
      help: "A few words, e.g. food truck, SaaS, clean energy.",
      required: true,
    },
    {
      key: "funding_goal",
      label: "Funding goal",
      help: "A rough total in dollars is fine.",
      required: true,
    },
    {
      key: "funding_purpose",
      label: "Funding purpose",
      help: "What the money would pay for, in one line.",
      required: true,
    },
  ];
  // Fills an empty location automatically, never replaces a saved one, and
  // keeps a saved city only with the state it belongs to.
  const { place, locating, locationNote, fillLocationFromDevice, setCity, setState } =
    useLocationFields(intake.location, (updater) =>
      setIntake((current) => ({ ...current, location: updater(current.location) })),
    );
  return (
    <section className="max-w-3xl space-y-4 rounded-2xl border border-slate-200/80 bg-white p-4 text-foreground shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5">
      <div>
        <h2 className="text-base font-bold">Active intake</h2>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          Your answers shape your grant matches and drafts. Fields marked * are required.
        </p>
      </div>
      <h3 className="text-sm font-semibold">Business basics</h3>
      <div className="space-y-2 text-xs text-muted-foreground">
        <label className="block space-y-1">
          <span className="text-sm font-semibold text-foreground">Tell us about your business</span>
          <textarea
            ref={storyRef}
            className={`${inputClass} min-h-28 text-base sm:text-sm`}
            aria-label="Tell us about your business"
            value={intake.voice_sample ?? ""}
            maxLength={4000}
            onChange={(e) => setIntake({ ...intake, voice_sample: e.target.value })}
            placeholder={SEMANTIC_STORY_PLACEHOLDER}
          />
        </label>
        <span className="block text-[11px] leading-relaxed">
          Describe your business in 3 to 5 sentences. Say what you make or provide. Say who you
          serve. Say where your work happens. Say what you need grant money for. Share your founder
          or community focus. Save to apply changes.
        </span>
        <BusinessSemanticReflection
          story={intake.voice_sample ?? ""}
          industry={intake.industry}
          fundingPurpose={intake.funding_purpose}
          onRefine={() => {
            storyRef.current?.focus();
            storyRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
          }}
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {fields.map(({ key, label, help, required }) => (
          <label key={key} className="space-y-1 text-xs text-muted-foreground">
            {label} {required ? <span className="text-destructive">*</span> : null}
            <input
              className={inputClass}
              aria-label={label}
              value={intake[key]}
              onChange={(e) => setIntake({ ...intake, [key]: e.target.value })}
            />
            <span className="block text-[11px] leading-relaxed">{help}</span>
          </label>
        ))}
        <div className="space-y-3 rounded-md border border-border p-3 sm:col-span-2">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold">Where the business is</h3>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              City and state decide which local programs you match. If your browser allows it, we
              fill them in for you. Your coordinates go once to the U.S. Census Bureau geocoder and
              are not stored. You can also type them yourself.
            </p>
          </div>
          <button
            type="button"
            onClick={fillLocationFromDevice}
            disabled={locating}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm font-semibold text-foreground transition hover:bg-accent disabled:opacity-50 sm:w-auto"
          >
            {locating ? "Finding your location…" : "Use my current location"}
          </button>
          {locationNote && (
            <p role="status" className="text-xs leading-relaxed text-muted-foreground">
              {locationNote}
            </p>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs text-muted-foreground">
              City <span className="text-destructive">*</span>
              <input
                className={inputClass}
                aria-label="City"
                value={place.city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g. Davenport"
              />
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              State <span className="text-destructive">*</span>
              <select
                aria-label="State"
                className={inputClass}
                value={place.stateCode}
                onChange={(e) => setState(e.target.value)}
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
        </div>
        <label className="space-y-1 text-xs text-muted-foreground">
          Lifecycle stage <span className="text-destructive">*</span>
          <select
            aria-label="Lifecycle stage"
            className={inputClass}
            value={intake.lifecycle_stage}
            onChange={(e) => setIntake({ ...intake, lifecycle_stage: e.target.value })}
          >
            <option value="">Not specified</option>
            {lifecycleStageOptions(intake.lifecycle_stage).map((stage) => (
              <option key={stage}>{stage}</option>
            ))}
          </select>
          <span className="block text-[11px] leading-relaxed">
            How far along your business is. Programs use this to judge who can apply.
          </span>
        </label>
        <label className="space-y-1 text-xs text-muted-foreground">
          Sector
          <select
            aria-label="Sector"
            className={inputClass}
            value={intake.sector_code}
            onChange={(e) => setIntake({ ...intake, sector_code: e.target.value })}
          >
            <option value="">Not specified</option>
            {OFFICIAL_SECTORS.map((sector) => (
              <option key={sector.code} value={sector.code}>
                {sector.name}
              </option>
            ))}
          </select>
          <span className="block text-[11px] leading-relaxed">
            The program family. This decides which federal and state programs AutoGrant searches.
          </span>
        </label>
        <label className="space-y-1 text-xs text-muted-foreground">
          Demographic set-asides
          <input
            className={inputClass}
            aria-label="Demographic set-asides"
            value={intake.demographics.join(", ")}
            onChange={(e) =>
              setIntake({ ...intake, demographics: e.target.value.split(",").map((s) => s.trim()) })
            }
          />
          <span className="block text-[11px] leading-relaxed">
            Tags separated by commas. For example: Woman-Owned, Veteran-Owned.
          </span>
        </label>
      </div>
      {factsSupported && (
        <div className="space-y-2 border-t border-border pt-4">
          <h3 className="text-sm font-semibold">Business facts for eligibility</h3>
          <p className="text-xs text-muted-foreground">
            These set limits on staff, time in business and low-income programs. Leave a field blank
            if you do not know.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs text-muted-foreground">
              Employees
              <input
                type="number"
                min={0}
                inputMode="numeric"
                className={inputClass}
                aria-label="Employees"
                value={factsDraft.employeeCount ?? ""}
                onChange={(e) =>
                  setFactsDraft({ ...factsDraft, employeeCount: parseFact(e.target.value) })
                }
              />
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              Months in business
              <input
                type="number"
                min={0}
                inputMode="numeric"
                className={inputClass}
                aria-label="Months in business"
                value={factsDraft.monthsInBusiness ?? ""}
                onChange={(e) =>
                  setFactsDraft({ ...factsDraft, monthsInBusiness: parseFact(e.target.value) })
                }
              />
              <span className="block text-[11px] leading-relaxed text-muted-foreground">
                This updates on its own each month. Change it to reset your start date.
              </span>
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              Annual revenue (USD)
              <input
                type="number"
                min={0}
                inputMode="numeric"
                className={inputClass}
                aria-label="Annual revenue (USD)"
                value={factsDraft.annualRevenue ?? ""}
                onChange={(e) =>
                  setFactsDraft({ ...factsDraft, annualRevenue: parseFact(e.target.value) })
                }
              />
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              Income band
              <select
                className={inputClass}
                aria-label="Income band"
                value={factsDraft.incomeBand}
                onChange={(e) =>
                  setFactsDraft({ ...factsDraft, incomeBand: e.target.value as IncomeBand })
                }
              >
                {INCOME_BAND_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      )}
      {!ready && (
        <p role="status" className="text-xs text-muted-foreground">
          Loading your saved profile. We wait so blank fields do not overwrite your answers.
        </p>
      )}
      <Button
        variant="outline"
        className="w-full sm:w-auto"
        disabled={busy || !ready}
        onClick={async () => {
          setBusy(true);
          try {
            await persist();
          } catch (e) {
            onError(e instanceof Error ? e.message : "Your profile could not be saved.");
          } finally {
            setBusy(false);
          }
        }}
      >
        Save intake
      </Button>
    </section>
  );
}
