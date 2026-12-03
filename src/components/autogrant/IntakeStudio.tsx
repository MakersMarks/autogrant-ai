import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { generateExecutiveSummary, saveEligibilityFacts, saveIntake } from "@/lib/ai/ai.functions";
import { wordCount, type Intake } from "@/lib/ai/proposal-policy";
import {
  EMPTY_ELIGIBILITY_FACTS,
  INCOME_BAND_OPTIONS,
  answeredEligibilityFacts,
  type EligibilityFacts,
  type IncomeBand,
} from "@/lib/grants/eligibility-facts";
import { parseLocation, recomposeLocation } from "@/lib/grants-gov/rules";
import { useDeviceLocation } from "@/lib/location/use-device-location";
import { US_STATE_OPTIONS } from "./Onboarding";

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
  onFactsSaved,
  onSaved,
  onSummary,
  onError,
}: {
  initial: Intake;
  facts?: EligibilityFacts;
  /** The profile row has the four fact columns; until it does, the inputs stay hidden. */
  factsSupported?: boolean;
  onFactsSaved?: (facts: EligibilityFacts) => void;
  onSaved: (value: Intake) => void;
  onSummary: (text: string) => void;
  onError: (message: string) => void;
}) {
  const [intake, setIntake] = useState(initial);
  const [factsDraft, setFactsDraft] = useState(() => answeredEligibilityFacts(facts));
  const [problem, setProblem] = useState("");
  const [solution, setSolution] = useState("");
  const [busy, setBusy] = useState(false);
  const save = useServerFn(saveIntake);
  const saveFacts = useServerFn(saveEligibilityFacts);
  const summarize = useServerFn(generateExecutiveSummary);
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
  }[] = [
    {
      key: "project_name",
      label: "Project / venture name",
      help: "The name the business or project goes by.",
    },
    {
      key: "industry",
      label: "Industry",
      help: "A few words, e.g. food truck, SaaS, clean energy.",
    },
    { key: "funding_goal", label: "Funding goal", help: "A rough total in dollars is fine." },
    {
      key: "funding_purpose",
      label: "Funding purpose",
      help: "What the money would pay for, in one line.",
    },
  ];
  const place = parseLocation(intake.location);
  const updatePlace = (next: { city?: string; stateCode?: string; county?: string }) => {
    setIntake({
      ...intake,
      location: recomposeLocation(intake.location, next),
    });
  };
  // Fills an empty location automatically and never replaces a saved one.
  const {
    locating,
    note: locationNote,
    locate: fillLocationFromDevice,
  } = useDeviceLocation({
    city: place.city,
    stateCode: place.stateCode,
    hasLocation: Boolean(place.city || place.stateCode),
    onPlace: (filled) =>
      updatePlace({
        city: filled.city,
        stateCode: filled.stateCode,
        ...(filled.county ? { county: filled.county } : {}),
      }),
  });
  return (
    <section className="space-y-4 border-y border-border py-5 text-foreground">
      <h2 className="text-lg font-semibold">Active intake & executive summary</h2>
      <p className="text-xs leading-relaxed text-muted-foreground">
        These answers feed grant matching, eligibility checks and every draft. Fields marked * are
        required.
      </p>
      <h3 className="text-sm font-semibold">Business basics</h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {fields.map(({ key, label, help }) => (
          <label key={key} className="space-y-1 text-xs text-muted-foreground">
            {label}
            <input
              className={inputClass}
              aria-label={label}
              value={intake[key]}
              onChange={(e) => setIntake({ ...intake, [key]: e.target.value })}
            />
            <span className="block text-[11px] leading-relaxed">{help}</span>
          </label>
        ))}
        <div className="sm:col-span-2 space-y-2 rounded-md border border-border p-3">
          <h3 className="text-sm font-semibold">Where the business is</h3>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            City and state decide which state, county and city programs you match. They fill in
            automatically when your browser allows it; coordinates go once to the U.S. Census Bureau
            geocoder and are not stored. You can also type them yourself.
          </p>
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
        </div>
        <label className="space-y-1 text-xs text-muted-foreground">
          City <span className="text-destructive">*</span>
          <input
            className={inputClass}
            aria-label="City"
            value={place.city}
            onChange={(e) => updatePlace({ city: e.target.value })}
            placeholder="e.g. Davenport"
          />
        </label>
        <label className="space-y-1 text-xs text-muted-foreground">
          State <span className="text-destructive">*</span>
          <select
            aria-label="State"
            className={inputClass}
            value={place.stateCode}
            onChange={(e) => {
              const nextState = e.target.value;
              // Keep a city only with the state it belongs to.
              if (nextState !== place.stateCode) updatePlace({ city: "", stateCode: nextState });
            }}
          >
            <option value="">Select a state</option>
            {US_STATE_OPTIONS.map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-xs text-muted-foreground">
          Lifecycle stage
          <select
            aria-label="Lifecycle stage"
            className={inputClass}
            value={intake.lifecycle_stage}
            onChange={(e) => setIntake({ ...intake, lifecycle_stage: e.target.value })}
          >
            <option value="">Not specified</option>
            {[
              "Idea / Pre-Launch",
              "Early-stage startup",
              "Operating business",
              "Growth / Expansion",
            ].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <span className="block text-[11px] leading-relaxed">
            How far along the business is. Programs use this to judge who is ready to apply.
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
            Comma-separated tags, e.g. Woman-Owned, Veteran-Owned.
          </span>
        </label>
      </div>
      {factsSupported && (
        <div className="space-y-2 border-t border-border pt-4">
          <h3 className="text-sm font-semibold">Business facts used for eligibility</h3>
          <p className="text-xs text-muted-foreground">
            These decide employee-count limits, operating-tenure rules and low/moderate-income
            programs. Leave a field blank when you do not know the answer.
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
      <Button
        variant="outline"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await persist();
          } catch (e) {
            onError(e instanceof Error ? e.message : "Profile save failed.");
          } finally {
            setBusy(false);
          }
        }}
      >
        Save intake
      </Button>
      <div className="grid gap-3 sm:grid-cols-2">
        {[
          { label: "Core Problem Statement", value: problem, set: setProblem },
          {
            label: "Proposed Solution & Operational Architecture",
            value: solution,
            set: setSolution,
          },
        ].map((field) => (
          <label key={field.label} className="space-y-1 text-xs text-muted-foreground">
            {field.label}
            <textarea
              aria-label={field.label}
              className={`${inputClass} min-h-32`}
              value={field.value}
              onChange={(e) => field.set(e.target.value)}
            />
            <span className={wordCount(field.value) > 300 ? "text-destructive" : ""}>
              {wordCount(field.value)} / 300 words
            </span>
          </label>
        ))}
      </div>
      <Button
        disabled={
          busy ||
          !problem.trim() ||
          !solution.trim() ||
          wordCount(problem) > 300 ||
          wordCount(solution) > 300
        }
        onClick={async () => {
          setBusy(true);
          try {
            await persist();
            const result = await summarize({ data: { problem, solution } });
            onSummary(result.narrative);
          } catch (e) {
            onError(e instanceof Error ? e.message : "Summary generation failed.");
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Working…" : "Generate executive summary"}
      </Button>
    </section>
  );
}
