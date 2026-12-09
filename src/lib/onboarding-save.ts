import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { normalizeLegalEntityType } from "@/lib/legal-entity";

export type OnboardingProfileSave = {
  entity_type: string;
  sector_code: string;
  industry?: string;
  funding_goal: string;
  demographics: string[];
  lifecycle_stage: string;
  location: string;
  funding_purpose: string;
  project_name?: string;
  voice_sample?: string;
};

type ProfileRow = Database["public"]["Tables"]["profiles"]["Row"];

/**
 * Values the signup trigger writes because the columns need a default. They are
 * not the applicant's answers: nobody chose "LLC / Corporation" or a funding
 * goal called "Tech Development & Scaling" on the sign-in screen.
 */
const UNSAVED_PROFILE_DEFAULTS = {
  entity_type: "LLC / Corporation",
  funding_goal: "Tech Development & Scaling",
  sector_code: "BC",
} as const;

type UnsavedProfileFields = {
  onboarded?: boolean | null;
  entity_type?: string | null;
  funding_goal?: string | null;
  sector_code?: string | null;
};

/**
 * A row the trigger created but the applicant never completed. Until onboarding
 * saves, the schema defaults are placeholders, so a first login must show them
 * as unset instead of presenting them as the applicant's own legal entity and
 * funding goal. Only the exact default strings are cleared, so a real answer
 * (which onboarding canonicalizes) is never hidden.
 */
export function stripUnsavedProfileDefaults<T extends UnsavedProfileFields>(row: T): T {
  if (row.onboarded === true) return row;
  const next = { ...row };
  if (next.entity_type === UNSAVED_PROFILE_DEFAULTS.entity_type) next.entity_type = "";
  if (next.funding_goal === UNSAVED_PROFILE_DEFAULTS.funding_goal) next.funding_goal = "";
  if (next.sector_code === UNSAVED_PROFILE_DEFAULTS.sector_code) next.sector_code = "";
  return next;
}

/**
 * Save the onboarding wizard, including the founder voice sample, and run the
 * voice calibration for that sample in the same step.
 *
 * The calibration is deliberately non-blocking: a failed model call must never
 * lose the profile the applicant just filled in, and the stored sample still
 * lets drafting mirror their wording on the next draft.
 */
export async function saveOnboardingProfile(input: {
  client: SupabaseClient<Database>;
  userId: string;
  profile: OnboardingProfileSave;
  fallbackProjectName?: string;
  calibrate?: (sample: string) => Promise<unknown>;
  now?: string;
}): Promise<{ row: ProfileRow; calibrated: boolean }> {
  const voiceSample = (input.profile.voice_sample ?? "").trim();
  const { data, error } = await input.client
    .from("profiles")
    .upsert({
      id: input.userId,
      entity_type: normalizeLegalEntityType(input.profile.entity_type),
      sector_code: input.profile.sector_code,
      industry: input.profile.industry ?? "",
      funding_goal: input.profile.funding_goal,
      demographics: input.profile.demographics,
      lifecycle_stage: input.profile.lifecycle_stage,
      location: input.profile.location,
      funding_purpose: input.profile.funding_purpose,
      project_name: input.profile.project_name ?? input.fallbackProjectName ?? "",
      voice_sample: voiceSample,
      onboarded: true,
      updated_at: input.now ?? new Date().toISOString(),
    })
    .select("*")
    .single();
  if (error || !data) throw new Error(error?.message ?? "Your profile could not be saved.");
  if (!voiceSample || !input.calibrate) return { row: data, calibrated: false };
  try {
    await input.calibrate(voiceSample);
    return { row: data, calibrated: true };
  } catch {
    return { row: data, calibrated: false };
  }
}
