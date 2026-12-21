import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import {
  hasApplicationPlan,
  parseApplicationPlan,
  readApplicationPlan,
  saveApplicationPlan,
  seedDeadlineOnCreate,
  type ApplicationPlan,
} from "@/lib/application-plan";
import { mergeFactsIntoPlan, mergePlanFacts, parsePlanFacts } from "@/lib/plan-facts";

/**
 * The saved application row is the source of truth for a deadline and its task
 * list. The browser copy in `application-plan.ts` stays as an instant cache so
 * the tracker and calendar render without waiting for a round trip.
 */
export type ApplicationPlanRow = { id: string; plan?: unknown };

/**
 * Copy the account's plans into the browser cache, and upload any plan that was
 * written before this column existed. Rows without a stored plan are left alone
 * so an older browser-only plan is not overwritten by an empty row.
 */
export function hydrateApplicationPlans(rows: readonly ApplicationPlanRow[]): void {
  const browserOnly: ApplicationPlanRow[] = [];
  for (const row of rows) {
    const stored = parseApplicationPlan(row.plan);
    if (hasApplicationPlan(stored)) {
      saveApplicationPlan(row.id, stored);
      continue;
    }
    if (hasApplicationPlan(readApplicationPlan(row.id))) browserOnly.push(row);
  }
  for (const row of browserOnly) {
    void persistApplicationPlan(row.id, readApplicationPlan(row.id)).catch(() => {
      // The browser copy stays, and the next workspace load retries the upload.
    });
  }
}

/** Save locally first, then to the signed-in user's application row. */
export async function persistApplicationPlan(
  applicationId: string,
  plan: ApplicationPlan,
): Promise<void> {
  saveApplicationPlan(applicationId, plan);
  const { data, error } = await supabase.auth.getUser();
  if (error) {
    throw new Error(
      `Your session could not be checked, so the deadline and tasks were saved in this browser only: ${error.message}`,
    );
  }
  const userId = data.user?.id;
  // A visitor has no account row to write to; the preview is browser-only.
  if (!userId) return;
  // Never erase a budget or newer saved facts from another device when this
  // cache holds only the deadline and task list. The stored budget wins, and
  // stored facts win per label so an older browser copy cannot overwrite a
  // newer answer. An explicit budget clear uses saveBudgetRecord.
  const { data: existing } = await supabase
    .from("applications")
    .select("plan")
    .eq("id", applicationId)
    .eq("user_id", userId)
    .maybeSingle();
  const stored = parseApplicationPlan(existing?.plan);
  const budget = stored.budget ?? plan.budget;
  const facts = mergePlanFacts(plan.facts ?? [], stored.facts ?? []);
  const payload = {
    ...plan,
    ...(budget ? { budget } : {}),
    ...(facts.length ? { facts } : {}),
  } as NonNullable<Json>;
  const { error: writeError } = await supabase
    .from("applications")
    .update({ plan: payload })
    .eq("id", applicationId)
    .eq("user_id", userId);
  if (writeError) {
    throw new Error(`Deadline and tasks could not be saved to your account: ${writeError.message}`);
  }
}

/** Saved fact lines for this grant's newest tracker row, when the account has any. */
export async function loadApplicationFacts(
  grantId: string,
): Promise<{ applicationId: string; facts: string[] } | null> {
  if (!grantId.trim()) return null;
  const { data, error } = await supabase.auth.getUser();
  if (error) return null;
  const userId = data.user?.id;
  if (!userId) return null;
  const { data: row, error: readError } = await supabase
    .from("applications")
    .select("id, plan, created_at")
    .eq("user_id", userId)
    .eq("grant_id", grantId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (readError || !row) return null;
  const facts = parseApplicationPlan(row.plan).facts ?? [];
  return facts.length ? { applicationId: row.id, facts } : null;
}

/**
 * Store verified interview answers in the tracker plan JSON. An explicit
 * application id wins; without one, the newest row for the grant is used.
 * No row is created here: the draft save creates it, then facts sync again.
 */
export async function saveApplicationFacts(params: {
  grantId: string;
  facts: readonly string[];
  applicationId?: string | undefined;
}): Promise<{ applicationId: string | null; saved: boolean }> {
  const userId = (await supabase.auth.getUser().catch(() => null))?.data?.user?.id;
  if (!userId) return { applicationId: null, saved: false };
  const facts = parsePlanFacts(params.facts);
  if (!facts.length) return { applicationId: params.applicationId ?? null, saved: false };
  if (params.applicationId) {
    const { data: existing, error } = await supabase
      .from("applications")
      .select("id, plan")
      .eq("id", params.applicationId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error || !existing) return { applicationId: null, saved: false };
    const nextPlan = mergeFactsIntoPlan(existing.plan, facts) as NonNullable<Json>;
    const { error: updateError } = await supabase
      .from("applications")
      .update({ plan: nextPlan })
      .eq("id", params.applicationId)
      .eq("user_id", userId);
    if (updateError) return { applicationId: params.applicationId, saved: false };
    return { applicationId: params.applicationId, saved: true };
  }
  if (!params.grantId.trim()) return { applicationId: null, saved: false };
  const { data: row, error: readError } = await supabase
    .from("applications")
    .select("id, plan, created_at")
    .eq("user_id", userId)
    .eq("grant_id", params.grantId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (readError || !row) return { applicationId: null, saved: false };
  const nextPlan = mergeFactsIntoPlan(row.plan, facts) as NonNullable<Json>;
  const { error: updateError } = await supabase
    .from("applications")
    .update({ plan: nextPlan })
    .eq("id", row.id)
    .eq("user_id", userId);
  if (updateError) return { applicationId: row.id, saved: false };
  return { applicationId: row.id, saved: true };
}

/**
 * A new application inherits the funder's stated close date once. Re-saving an
 * existing application never restores a deadline the applicant cleared.
 */
export async function seedApplicationDeadlineOnCreate(
  previousApplicationId: string | null | undefined,
  newApplicationId: string | null | undefined,
  rawDeadline: string | null | undefined,
): Promise<boolean> {
  if (!seedDeadlineOnCreate(previousApplicationId, newApplicationId, rawDeadline)) return false;
  try {
    await persistApplicationPlan(newApplicationId!, readApplicationPlan(newApplicationId!));
    return true;
  } catch {
    // The draft itself is saved; a deadline that cannot be stored must not fail it.
    return false;
  }
}
