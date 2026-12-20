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
  // Never erase a budget saved from another device when this cache only holds
  // the deadline and task list. An explicit budget clear uses saveBudgetRecord.
  let payload = { ...plan } as NonNullable<Json>;
  if (!plan.budget) {
    const { data: existing } = await supabase
      .from("applications")
      .select("plan")
      .eq("id", applicationId)
      .eq("user_id", userId)
      .maybeSingle();
    const stored = parseApplicationPlan(existing?.plan);
    if (stored.budget)
      payload = {
        ...(payload as Record<string, unknown>),
        budget: stored.budget,
      } as NonNullable<Json>;
  }
  const { error: writeError } = await supabase
    .from("applications")
    .update({ plan: payload })
    .eq("id", applicationId)
    .eq("user_id", userId);
  if (writeError) {
    throw new Error(`Deadline and tasks could not be saved to your account: ${writeError.message}`);
  }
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
