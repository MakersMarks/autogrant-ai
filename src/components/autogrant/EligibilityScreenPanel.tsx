import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  EMPTY_OWNER_FACTS,
  factsFromSaved,
  factsWithQuizAnswers,
  factsWithVaultEin,
  missingFacts,
  OWNER_FACT_LABELS,
  OWNER_TYPE_OPTIONS,
  savedFacts,
  type OwnerFacts,
} from "@/lib/grants/eligibility-screen";
import { draftVerdictForFacts } from "@/lib/grants/draft-fit";
import type { Grant } from "@/lib/grants";
import { loadQuizAnswers } from "@/lib/quiz/storage";
import { EinHelpButton } from "@/components/EinHelpButton";
import { SAM_REGISTRATION_UI_VISIBLE } from "@/lib/grants/sam-registration";

/**
 * Ask the eligibility questions once and save the answers on the account.
 *
 * The screen runs before a draft, so a program the owner cannot win is named
 * before hours of writing. A missing answer is asked for; it never blocks and
 * it is never guessed.
 */
export function EligibilityScreenPanel({
  grant,
  applicant,
  hasEinDocument = false,
}: {
  grant?: Grant | null;
  applicant?:
    | {
        entityType?: string | undefined;
        location?: string | undefined;
        industry?: string | undefined;
        demographics?: readonly string[] | undefined;
      }
    | null
    | undefined;
  /** True when a Vault EIN letter can answer the EIN question. */
  hasEinDocument?: boolean | undefined;
}) {
  const [facts, setFacts] = useState<OwnerFacts>(EMPTY_OWNER_FACTS);
  const [profileEin, setProfileEin] = useState("");
  const [einFromVault, setEinFromVault] = useState(false);
  const [vaultEinHandled, setVaultEinHandled] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const session = await supabase.auth?.getSession?.();
        if (!active) return;
        const saved = session?.data?.session?.user?.user_metadata?.["grant_eligibility"];
        // The Vault writes the EIN and UEI it reads into the profile. Read them
        // back here so the screen shows the number and does not ask again.
        const userId = session?.data?.session?.user?.id;
        let ein = "";
        let uei = "";
        let profileRow: Record<string, unknown> = {};
        const profileQuery = userId ? supabase.from?.("profiles") : undefined;
        if (userId && profileQuery) {
          const { data: profile } = await profileQuery
            .select(
              "ein, uei, employee_count, months_in_business, annual_revenue, formation_date, created_at, lifecycle_stage",
            )
            .eq("id", userId)
            .maybeSingle();
          if (profile && typeof profile === "object") {
            profileRow = profile as Record<string, unknown>;
          }
          ein = typeof profileRow["ein"] === "string" ? profileRow["ein"].trim() : "";
          uei = typeof profileRow["uei"] === "string" ? profileRow["uei"].trim() : "";
        }
        if (!active) return;
        setProfileEin(ein);
        setFacts(
          factsWithQuizAnswers(
            factsFromSaved(
              {
                ...profileRow,
                entity_type: applicant?.entityType ?? profileRow["entity_type"] ?? "",
                location: applicant?.location ?? profileRow["location"] ?? "",
                demographics: applicant?.demographics ?? profileRow["demographics"] ?? [],
                ein,
                uei,
              },
              saved,
            ),
            loadQuizAnswers(),
          ),
        );
      } catch {
        // No signed-in session (or no client): the answers start blank.
      } finally {
        if (active) setLoaded(true);
      }
    })();
    return () => {
      active = false;
    };
    // The saved answers load once; the applicant profile is static here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!loaded || !hasEinDocument || vaultEinHandled) return;
    setVaultEinHandled(true);
    const applied = factsWithVaultEin(facts, true);
    if (!applied.fromVault) return;
    setFacts(applied.facts);
    setEinFromVault(true);
  }, [facts, hasEinDocument, loaded, vaultEinHandled]);

  const missing = useMemo(() => missingFacts(facts), [facts]);
  const verdict = useMemo(
    () => (grant ? draftVerdictForFacts(facts, grant, applicant?.industry ?? "") : null),
    [facts, grant, applicant?.industry],
  );

  const update = <K extends keyof OwnerFacts>(key: K, value: OwnerFacts[K]) => {
    if (key === "hasEin") setEinFromVault(false);
    setFacts((current) => ({ ...current, [key]: value }));
    setMessage("");
  };

  const updateYears = (value: string) => {
    const years = numberChange(value);
    setFacts((current) => ({
      ...current,
      yearsInBusiness: years,
      monthsInBusiness: years === null ? null : years * 12,
    }));
    setMessage("");
  };

  const save = async () => {
    setSaving(true);
    setError("");
    setMessage("");
    let saveError: { message: string } | null = null;
    try {
      const result = await supabase.auth?.updateUser?.({
        data: { grant_eligibility: savedFacts(facts) },
      });
      saveError = result?.error ?? null;
      if (!result) saveError = { message: "No signed-in account." };
    } catch (cause) {
      saveError = {
        message: cause instanceof Error ? cause.message : "No signed-in account.",
      };
    }
    setSaving(false);
    if (saveError) {
      setError(`The answers were not saved: ${saveError.message}`);
      return;
    }
    setMessage("Saved to your account. AutoGrant uses these answers for every grant.");
  };

  const boolValue = (value: boolean | null) => (value === null ? "" : value ? "yes" : "no");
  const boolChange = (value: string): boolean | null =>
    value === "yes" ? true : value === "no" ? false : null;
  const numberChange = (value: string): number | null => {
    if (!value.trim()) return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  };

  const field = "rounded-lg border border-border bg-background px-3 py-2 text-base";

  return (
    <section className="space-y-3 rounded-xl border border-border bg-background p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-sm font-bold">Check you can apply</h4>
        <span className="text-[11px] text-muted-foreground">
          Answer once. AutoGrant saves it to your account.
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        These answers stop a grant you cannot win before you write. AutoGrant names the reason in
        one line. A blank answer is asked for, never guessed.
      </p>

      {!loaded ? (
        <p className="text-xs text-muted-foreground">Loading your answers…</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="block font-medium">Legal entity type</span>
              <select
                aria-label="Legal entity type"
                value={facts.entityType}
                onChange={(event) => update("entityType", event.target.value)}
                className={`${field} w-full`}
              >
                <option value="">Not stated</option>
                {[
                  "Sole Proprietor",
                  "LLC",
                  "Corporation",
                  "Partnership",
                  "Nonprofit",
                  "Not registered yet",
                ].map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="block font-medium">EIN</span>
              <span className="block text-[11px] text-muted-foreground">
                EIN means Employer Identification Number. It is a free tax ID from the IRS.
              </span>
              <select
                aria-label="EIN"
                value={boolValue(facts.hasEin)}
                onChange={(event) => update("hasEin", boolChange(event.target.value))}
                className={`${field} w-full`}
              >
                <option value="">Not stated</option>
                <option value="yes">Yes, I have an EIN</option>
                <option value="no">No EIN</option>
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="block font-medium">Years in business</span>
              <input
                aria-label="Years in business"
                inputMode="numeric"
                value={facts.yearsInBusiness ?? ""}
                onChange={(event) => updateYears(event.target.value)}
                className={`${field} w-full`}
                placeholder="4"
              />
              <span className="block text-[11px] text-muted-foreground">
                This updates on its own as time passes.
              </span>
            </label>

            <label className="space-y-1 text-xs">
              <span className="block font-medium">Employee count</span>
              <input
                aria-label="Employee count"
                inputMode="numeric"
                value={facts.employeeCount ?? ""}
                onChange={(event) => update("employeeCount", numberChange(event.target.value))}
                className={`${field} w-full`}
                placeholder="3"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="block font-medium">Annual revenue (last 12 months)</span>
              <input
                aria-label="Annual revenue"
                inputMode="numeric"
                value={facts.annualRevenue ?? ""}
                onChange={(event) => update("annualRevenue", numberChange(event.target.value))}
                className={`${field} w-full`}
                placeholder="180000"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="block font-medium">Owner age band</span>
              <select
                aria-label="Owner age band"
                value={facts.ownerAgeBand ?? ""}
                onChange={(event) => update("ownerAgeBand", event.target.value)}
                className={`${field} w-full`}
              >
                <option value="">Not stated</option>
                <option value="under_25">Under 25</option>
                <option value="25_39">25 to 39</option>
                <option value="40_54">40 to 54</option>
                <option value="55_plus">55 or older</option>
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="block font-medium">Required licenses or permits</span>
              <span className="block text-[11px] text-muted-foreground">
                The permits or licenses your industry requires. AutoGrant never guesses this.
              </span>
              <select
                aria-label="Required licenses or permits"
                value={boolValue(facts.hasRequiredLicenses ?? null)}
                onChange={(event) => update("hasRequiredLicenses", boolChange(event.target.value))}
                className={`${field} w-full`}
              >
                <option value="">Not stated</option>
                <option value="yes">Yes, I hold them</option>
                <option value="no">No, not yet</option>
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="block font-medium">State</span>
              <input
                aria-label="State"
                value={facts.state}
                maxLength={2}
                onChange={(event) => update("state", event.target.value.toUpperCase())}
                className={`${field} w-full`}
                placeholder="IA"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="block font-medium">City</span>
              <input
                aria-label="City"
                value={facts.city}
                onChange={(event) => update("city", event.target.value)}
                className={`${field} w-full`}
                placeholder="Des Moines"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="block font-medium">Owner type</span>
              <select
                aria-label="Owner type"
                value={facts.ownerType}
                onChange={(event) =>
                  update("ownerType", event.target.value as OwnerFacts["ownerType"])
                }
                className={`${field} w-full`}
              >
                {OWNER_TYPE_OPTIONS.map((option) => (
                  <option key={option.value || "unset"} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            {SAM_REGISTRATION_UI_VISIBLE && (
              <label className="space-y-1 text-xs">
                <span className="block font-medium">SAM.gov UEI</span>
                <select
                  aria-label="SAM.gov UEI"
                  value={boolValue(facts.hasUei)}
                  onChange={(event) => update("hasUei", boolChange(event.target.value))}
                  className={`${field} w-full`}
                >
                  <option value="">Not stated</option>
                  <option value="yes">Yes, active registration</option>
                  <option value="no">No UEI</option>
                </select>
              </label>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2">
            <span className="text-xs text-muted-foreground">No EIN yet?</span>
            <EinHelpButton />
          </div>

          {profileEin && facts.hasEin === true && (
            <p className="text-[11px] text-teal-700">EIN on file: {profileEin}</p>
          )}

          {einFromVault && facts.hasEin === true && (
            <p className="text-[11px] text-teal-700">
              An EIN letter is in your Vault. EIN is set to yes; save your answers to keep it, or
              change it if this is wrong.
            </p>
          )}

          {missing.length > 0 && (
            <p className="text-xs text-amber-700">
              Still needed: {missing.map((key) => OWNER_FACT_LABELS[key]).join(", ")}.
            </p>
          )}

          {verdict && (
            <p
              role="status"
              className={`rounded-lg border px-3 py-2 text-xs ${
                verdict.status === "blocked"
                  ? "border-red-300 bg-red-50 text-red-800"
                  : verdict.status === "unknown"
                    ? "border-amber-300 bg-amber-50 text-amber-900"
                    : "border-teal-200 bg-teal-50 text-teal-900"
              }`}
            >
              {verdict.status === "blocked" ? "Blocked: " : ""}
              {verdict.reason}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving}
              className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-40"
            >
              {saving ? "Saving…" : "Save eligibility answers"}
            </button>
            {message && <span className="text-xs text-teal-700">{message}</span>}
            {error && <span className="text-xs text-red-700">{error}</span>}
          </div>
        </>
      )}
    </section>
  );
}
