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

export type IntakeProfileSave = {
  project_name: string;
  industry: string;
  lifecycle_stage: string;
  sector_code: string;
  entity_type: string;
  funding_goal: string;
  demographics: string[];
  location: string;
  funding_purpose: string;
  /** The business story. Undefined means an older caller did not send it. */
  voice_sample?: string | undefined;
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

/**
 * Save the Profile page form and refresh voice calibration when the business
 * story changed.
 *
 * The profile is written first, so a slow or failed model call never loses the
 * founder's text. A changed story that cannot be calibrated clears the old
 * `voice_profile`, because a style description of the previous text would
 * mislead drafts; drafting then reads the saved sample directly.
 */
export async function saveIntakeProfile(input: {
  client: SupabaseClient<Database>;
  userId: string;
  intake: IntakeProfileSave;
  calibrate?: (sample: string) => Promise<string>;
  now?: string;
}): Promise<{ row: ProfileRow; calibrated: boolean }> {
  const now = input.now ?? new Date().toISOString();
  const { voice_sample, ...fields } = input.intake;
  const nextSample = voice_sample === undefined ? undefined : voice_sample.trim();
  let savedSample = "";
  if (nextSample !== undefined) {
    const { data: existing } = await input.client
      .from("profiles")
      .select("voice_sample")
      .eq("id", input.userId)
      .maybeSingle();
    savedSample = String(existing?.voice_sample ?? "").trim();
  }
  const { data, error } = await input.client
    .from("profiles")
    .upsert({
      ...fields,
      ...(nextSample === undefined ? {} : { voice_sample: nextSample }),
      // Clearing the story clears its style description in the same write.
      ...(nextSample === "" ? { voice_profile: "" } : {}),
      id: input.userId,
      // Saving the intake form is a real answer, including Sector "BC".
      onboarded: true,
      updated_at: now,
    })
    .select("*")
    .single();
  if (error || !data) throw new Error("Your intake profile could not be saved.");
  if (nextSample === undefined || nextSample === "") {
    return { row: data, calibrated: false };
  }
  if (nextSample === savedSample && (data.voice_profile ?? "").trim()) {
    return { row: data, calibrated: true };
  }
  try {
    if (!input.calibrate) throw new Error("Voice calibration is not available.");
    const profileText = await input.calibrate(nextSample);
    const { data: updated, error: updateError } = await input.client
      .from("profiles")
      .update({ voice_profile: profileText, updated_at: now })
      .eq("id", input.userId)
      .select("*")
      .single();
    if (updateError || !updated) throw new Error("Voice calibration could not be saved.");
    return { row: updated, calibrated: true };
  } catch {
    // Keep the new story. Remove a stale style description so drafts read the
    // saved sample itself.
    if ((data.voice_profile ?? "").trim()) {
      await input.client
        .from("profiles")
        .update({ voice_profile: "", updated_at: now })
        .eq("id", input.userId);
    }
    return { row: { ...data, voice_profile: "" }, calibrated: false };
  }
}
