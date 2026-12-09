import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import type { Database } from "@/integrations/supabase/types";
import {
  saveOnboardingProfile,
  stripUnsavedProfileDefaults,
  type OnboardingProfileSave,
} from "@/lib/onboarding-save";

const profile: OnboardingProfileSave = {
  entity_type: "Sole Proprietor",
  sector_code: "BC",
  industry: "",
  funding_goal: "10000",
  demographics: ["Black/African Diaspora"],
  lifecycle_stage: "New Startup / Creator (Under 1 Year)",
  location: "Davenport, IA",
  funding_purpose: "Equipment & Assets",
  project_name: "AutoGrant.ai",
  voice_sample: "  We cook soul food for our neighbors. Our family runs the kitchen.  ",
};

const savedRow = {
  id: "user-1",
  project_name: "AutoGrant.ai",
  voice_sample: "We cook soul food for our neighbors. Our family runs the kitchen.",
};

function fakeClient(
  result: { data: unknown; error: { message: string } | null } = {
    data: savedRow,
    error: null,
  },
) {
  const single = vi.fn(async () => result);
  const select = vi.fn(() => ({ single }));
  const upsert = vi.fn((_values: Record<string, unknown>) => ({ select }));
  const from = vi.fn((_table: "profiles") => ({ upsert }));
  return {
    client: { from } as unknown as SupabaseClient<Database>,
    from,
    upsert,
    single,
  };
}

describe("onboarding profile save", () => {
  it("stores the voice sample and calibrates it automatically", async () => {
    const { client, upsert } = fakeClient();
    const calibrate = vi.fn(async () => ({ profile: "short, plain sentences" }));

    const saved = await saveOnboardingProfile({
      client,
      userId: "user-1",
      profile,
      calibrate,
      now: "2026-12-03T00:00:00.000Z",
    });

    expect(upsert).toHaveBeenCalledOnce();
    expect(upsert.mock.calls[0]?.[0]).toMatchObject({
      id: "user-1",
      voice_sample: "We cook soul food for our neighbors. Our family runs the kitchen.",
      onboarded: true,
      updated_at: "2026-12-03T00:00:00.000Z",
    });
    expect(calibrate).toHaveBeenCalledOnce();
    expect(calibrate).toHaveBeenCalledWith(
      "We cook soul food for our neighbors. Our family runs the kitchen.",
    );
    expect(saved.calibrated).toBe(true);
  });

  it("does not calibrate an empty or whitespace-only sample", async () => {
    const { client } = fakeClient();
    const calibrate = vi.fn(async () => undefined);

    const saved = await saveOnboardingProfile({
      client,
      userId: "user-1",
      profile: { ...profile, voice_sample: "   " },
      calibrate,
    });

    expect(calibrate).not.toHaveBeenCalled();
    expect(saved.calibrated).toBe(false);
  });

  it("keeps the saved profile when calibration fails", async () => {
    const { client } = fakeClient();
    const calibrate = vi.fn(async () => {
      throw new Error("model unavailable");
    });

    const saved = await saveOnboardingProfile({
      client,
      userId: "user-1",
      profile,
      calibrate,
    });

    expect(saved.calibrated).toBe(false);
    expect(saved.row).toEqual(savedRow);
  });

  it("shows a trigger-created row's column defaults as unset on first login", () => {
    // Exactly what handle_new_user inserts: the schema fills the rest.
    const triggerRow = {
      onboarded: false,
      entity_type: "LLC / Corporation",
      funding_goal: "Tech Development & Scaling",
      sector_code: "BC",
      project_name: "",
    };

    expect(stripUnsavedProfileDefaults(triggerRow)).toEqual({
      onboarded: false,
      entity_type: "",
      funding_goal: "",
      sector_code: "",
      project_name: "",
    });
  });

  it("keeps a saved answer even when it matches a default string", () => {
    const saved = {
      onboarded: true,
      entity_type: "LLC / Corporation",
      funding_goal: "Tech Development & Scaling",
      sector_code: "BC",
    };

    expect(stripUnsavedProfileDefaults(saved)).toBe(saved);
  });

  it("keeps answers already present on a row onboarding has not marked complete", () => {
    const partial = {
      onboarded: false,
      entity_type: "Sole Proprietor / Creator",
      funding_goal: "25000",
    };

    expect(stripUnsavedProfileDefaults(partial)).toEqual(partial);
  });

  it("still reports a failed profile write", async () => {
    const { client } = fakeClient({ data: null, error: { message: "row rejected" } });

    await expect(
      saveOnboardingProfile({ client, userId: "user-1", profile, calibrate: vi.fn() }),
    ).rejects.toThrow("row rejected");
  });
});
