import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import type { BudgetInput } from "@/lib/budget";

/**
 * The tracker copy of a budget. The browser cache in `budget-store.ts` stays
 * for speed, and this module saves the full worksheet to the existing
 * `applications.plan` JSON field so it follows the account to another device.
 * No schema change is needed.
 */

export type BudgetRecordGrant = {
  id: string;
  title: string;
  funder: string;
  amount: string;
};

export type BudgetRecord = {
  applicationId: string;
  input: BudgetInput;
};

export function isBudgetInput(value: unknown): value is BudgetInput {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const input = value as BudgetInput;
  return Array.isArray(input.equipment) && Array.isArray(input.institutional);
}

/** Read the budget half of an application's `plan` JSON. Other plan fields stay untouched. */
export function budgetFromPlan(plan: unknown): BudgetInput | null {
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) return null;
  const value = (plan as Record<string, unknown>)["budget"];
  return isBudgetInput(value) ? value : null;
}

/** Merge a budget into an existing plan without dropping deadline, tasks or outcome. */
export function mergeBudgetPlan(
  plan: unknown,
  input: BudgetInput | null,
): Record<string, unknown> {
  const base =
    plan && typeof plan === "object" && !Array.isArray(plan)
      ? { ...(plan as Record<string, unknown>) }
      : {};
  if (input === null) {
    delete base["budget"];
    return base;
  }
  return { ...base, budget: input };
}

async function signedInUserId(): Promise<string | null> {
  const { data, error } = await supabase.auth.getUser();
  if (error) throw new Error(`Could not check your account: ${error.message}`);
  return data.user?.id ?? null;
}

/** Load the newest budget saved on this grant's tracker row for the signed-in account. */
export async function loadBudgetRecord(grantId: string): Promise<BudgetRecord | null> {
  if (!grantId.trim()) return null;
  const userId = await signedInUserId();
  if (!userId) return null;
  const { data, error } = await supabase
    .from("applications")
    .select("id, plan, created_at")
    .eq("user_id", userId)
    .eq("grant_id", grantId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Could not load your saved budget: ${error.message}`);
  if (!data) return null;
  const input = budgetFromPlan(data.plan);
  return input ? { applicationId: data.id, input } : null;
}

/** Load the budget saved on one tracker row owned by the signed-in account. */
export async function loadBudgetRecordForApplication(
  applicationId: string,
): Promise<BudgetRecord | null> {
  if (!applicationId.trim()) return null;
  const userId = await signedInUserId();
  if (!userId) return null;
  const { data, error } = await supabase
    .from("applications")
    .select("id, plan")
    .eq("id", applicationId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(`Could not load your saved budget: ${error.message}`);
  if (!data) return null;
  const input = budgetFromPlan(data.plan);
  return input ? { applicationId: data.id, input } : null;
}

/**
 * Save the budget to the tracker. With an application id, it updates that row.
 * Without one, it finds the newest row for the grant or creates a draft row when
 * the grant details are supplied. `input: null` removes the saved budget.
 */
export async function saveBudgetRecord(params: {
  grantId: string;
  input: BudgetInput | null;
  applicationId?: string | undefined;
  grant?: BudgetRecordGrant | undefined;
}): Promise<{ applicationId: string | null; saved: boolean }> {
  const userId = await signedInUserId();
  if (!userId) return { applicationId: null, saved: false };
  const grantId = params.grantId.trim();

  if (params.applicationId) {
    const { data: existing, error } = await supabase
      .from("applications")
      .select("id, plan")
      .eq("id", params.applicationId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error || !existing) {
      throw new Error("That tracker application could not be found on your account.");
    }
    const nextPlan = mergeBudgetPlan(existing.plan, params.input) as NonNullable<Json>;
    const { error: updateError } = await supabase
      .from("applications")
      .update({ plan: nextPlan })
      .eq("id", params.applicationId)
      .eq("user_id", userId);
    if (updateError) {
      throw new Error(`The budget could not be saved to your account: ${updateError.message}`);
    }
    return { applicationId: params.applicationId, saved: true };
  }

  if (!grantId) return { applicationId: null, saved: false };
  const { data: existing, error } = await supabase
    .from("applications")
    .select("id, plan, created_at")
    .eq("user_id", userId)
    .eq("grant_id", grantId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Could not check your tracker: ${error.message}`);
  if (existing) {
    const nextPlan = mergeBudgetPlan(existing.plan, params.input) as NonNullable<Json>;
    const { error: updateError } = await supabase
      .from("applications")
      .update({ plan: nextPlan })
      .eq("id", existing.id)
      .eq("user_id", userId);
    if (updateError) {
      throw new Error(`The budget could not be saved to your account: ${updateError.message}`);
    }
    return { applicationId: existing.id, saved: true };
  }

  if (params.input === null) return { applicationId: null, saved: false };
  const grant = params.grant;
  if (!grant) {
    throw new Error(
      "Save this grant to your tracker first, or pass its title, funder and amount so the budget can be saved.",
    );
  }
  const plan = mergeBudgetPlan(null, params.input) as NonNullable<Json>;
  const { data: inserted, error: insertError } = await supabase
    .from("applications")
    .insert({
      user_id: userId,
      grant_id: grantId,
      name: grant.title,
      funder: grant.funder,
      amount: grant.amount,
      narrative: "",
      status: "draft",
      plan,
    })
    .select("id")
    .single();
  if (insertError || !inserted) {
    throw new Error(
      `The budget could not be saved to your tracker: ${insertError?.message ?? "no row was created"}`,
    );
  }
  return { applicationId: inserted.id, saved: true };
}
