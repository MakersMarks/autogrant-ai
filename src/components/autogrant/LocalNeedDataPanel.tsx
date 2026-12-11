import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";

import type { CensusNeedResult } from "@/lib/grants/census-need";
import { lookupCensusNeedServer } from "@/lib/grants/census-need.functions";

function money(value: number): string {
  return `$${value.toLocaleString("en-US")}`;
}

function factLine(result: Extract<CensusNeedResult, { status: "ok" }>, county: string): string {
  const place = result.countyMatched
    ? result.place
    : county.trim()
      ? `${result.place} (statewide)`
      : result.place;
  const state =
    result.statePovertyRate !== null && result.stateMedianHouseholdIncome !== null
      ? ` Statewide ${result.statePovertyRate}% and ${money(result.stateMedianHouseholdIncome)}.`
      : "";
  return `In ${place}, ${result.povertyRate}% of people live below the poverty level and median household income is ${money(result.medianHouseholdIncome)}.${state} Source: U.S. Census Bureau ${result.releaseName} (${result.releaseYears}).`;
}

/**
 * Real public figures for the Statement of Need. The founder adds them as one
 * fact with a click; Stark never writes a statistic the founder did not see.
 * A missing county or a failed read is shown as such, not guessed.
 */
export function LocalNeedDataPanel({
  state,
  county,
  onSaveFact,
}: {
  state: string;
  county: string;
  onSaveFact: (label: string, answer: string) => void;
}) {
  const lookup = useServerFn(lookupCensusNeedServer);
  const lookupRef = useRef(lookup);
  const [result, setResult] = useState<CensusNeedResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [saved, setSaved] = useState(false);
  const code = state.trim().toUpperCase();
  const countyName = county.trim().replace(/\s+/gu, " ");

  useEffect(() => {
    lookupRef.current = lookup;
  }, [lookup]);

  useEffect(() => {
    let live = true;
    setResult(null);
    setSaved(false);
    if (!/^[A-Z]{2}$/u.test(code)) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void lookupRef
      .current({
        data: { state: code, ...(countyName ? { county: countyName } : {}) },
      })
      .then((value) => {
        if (live) setResult(value);
      })
      .catch(() => {
        if (live) {
          setResult({
            status: "unavailable",
            reason: "The Census lookup did not answer. AutoGrant will not guess the figures.",
          });
        }
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [code, countyName]);

  const figures = result?.status === "ok" ? result : null;

  return (
    <section className="space-y-3 rounded-xl border border-border bg-background p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-sm font-bold">Local need data</h4>
        <span className="text-[11px] text-muted-foreground">U.S. Census Bureau</span>
      </div>

      {!code && (
        <p className="text-xs leading-relaxed text-muted-foreground">
          Add your state and county in your profile to see public Census figures for your area.
        </p>
      )}

      {loading && (
        <p role="status" className="text-xs text-muted-foreground">
          Checking the Census ACS figures for your area…
        </p>
      )}

      {figures && (
        <>
          <dl className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
            <div>
              <dt className="text-muted-foreground">Place</dt>
              <dd className="font-semibold">
                {figures.place}
                {!figures.countyMatched && countyName ? " (county not matched)" : ""}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Poverty rate</dt>
              <dd className="font-semibold">
                {figures.povertyRate}%
                <span className="block text-[11px] font-normal text-muted-foreground">
                  {figures.povertyCount.toLocaleString("en-US")} of{" "}
                  {figures.povertyUniverse.toLocaleString("en-US")} people
                </span>
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Median household income</dt>
              <dd className="font-semibold">{money(figures.medianHouseholdIncome)}</dd>
            </div>
          </dl>

          {figures.countyMatched &&
            figures.statePovertyRate !== null &&
            figures.stateMedianHouseholdIncome !== null && (
              <p className="text-xs text-muted-foreground">
                Statewide: {figures.statePovertyRate}% below the poverty level and{" "}
                {money(figures.stateMedianHouseholdIncome)} median household income.
              </p>
            )}

          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Source: U.S. Census Bureau {figures.releaseName} ({figures.releaseYears}). This is a
            public statistic, not your own result. Add your own local data when you have it.
          </p>

          <button
            type="button"
            disabled={saved}
            onClick={() => {
              onSaveFact("Local need evidence", factLine(figures, countyName));
              setSaved(true);
            }}
            className="rounded-lg border border-primary/50 px-3 py-2 text-xs font-semibold text-primary disabled:opacity-40"
          >
            {saved ? "Added as a fact" : "Add these figures as a fact"}
          </button>
        </>
      )}

      {result && result.status !== "ok" && (
        <p className="text-xs leading-relaxed text-muted-foreground">{result.reason}</p>
      )}
    </section>
  );
}
