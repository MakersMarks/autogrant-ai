import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import type { Database } from "@/integrations/supabase/types";
import {
  saveIntakeProfile,
  saveOnboardingProfile,
  stripUnsavedProfileDefaults,
  type IntakeProfileSave,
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

const intake: IntakeProfileSave = {
  project_name: "Mercer Auto & Diesel",
  industry: "auto repair",
  lifecycle_stage: "Idea / Pre-Launch",
  sector_code: "BC",
  entity_type: "Sole Proprietor / Creator",
  funding_goal: "30000",
  demographics: [],
  location: "St. Cloud, Minnesota",
  funding_purpose: "Equipment & Machinery",
  voice_sample: "  I am a mechanic and I fix cars and trucks.  ",
};

function fakeIntakeClient(options: { existingSample?: string; profile?: string } = {}) {
  const row: Record<string, unknown> = {
    id: "user-1",
    voice_sample: options.existingSample ?? "Old story",
    voice_profile: options.profile ?? "Old style description",
  };
  const upsert = vi.fn((values: Record<string, unknown>) => {
    Object.assign(row, values);
    return {
      select: () => ({ single: async () => ({ data: { ...row }, error: null }) }),
    };
  });
  const update = vi.fn((values: Record<string, unknown>) => {
    Object.assign(row, values);
    return {
      eq: () => ({
        select: () => ({ single: async () => ({ data: { ...row }, error: null }) }),
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve({ error: null }).then(resolve),
      }),
    };
  });
  const maybeSingle = vi.fn(async () => ({
    data: { voice_sample: options.existingSample ?? "Old story" },
    error: null,
  }));
  const select = vi.fn(() => ({ eq: () => ({ maybeSingle }) }));
  const from = vi.fn((_table: "profiles") => ({ select, upsert, update }));
  return { client: { from } as unknown as SupabaseClient<Database>, upsert, update };
}

describe("profile page intake save", () => {
  it("reruns voice calibration when the business story changed", async () => {
    const { client, upsert, update } = fakeIntakeClient();
    const calibrate = vi.fn(async () => "Plain, short sentences.");

    const saved = await saveIntakeProfile({
      client,
      userId: "user-1",
      intake,
      calibrate,
      now: "2026-12-19T00:00:00.000Z",
    });

    expect(upsert.mock.calls[0]?.[0]).toMatchObject({
      id: "user-1",
      voice_sample: "I am a mechanic and I fix cars and trucks.",
      onboarded: true,
      updated_at: "2026-12-19T00:00:00.000Z",
    });
    expect(calibrate).toHaveBeenCalledWith("I am a mechanic and I fix cars and trucks.");
    expect(update).toHaveBeenCalledOnce();
    expect(update.mock.calls[0]?.[0]).toMatchObject({ voice_profile: "Plain, short sentences." });
    expect(saved.calibrated).toBe(true);
    expect(saved.row.voice_profile).toBe("Plain, short sentences.");
  });

  it("does not recalibrate when the story did not change", async () => {
    const story = "I am a mechanic and I fix cars and trucks.";
    const { client, update } = fakeIntakeClient({ existingSample: story, profile: "Kept style" });
    const calibrate = vi.fn(async () => "New style");

    const saved = await saveIntakeProfile({
      client,
      userId: "user-1",
      intake: { ...intake, voice_sample: story },
      calibrate,
    });

    expect(calibrate).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(saved.calibrated).toBe(true);
    expect(saved.row.voice_profile).toBe("Kept style");
  });

  it("clears the old style description when the story is cleared", async () => {
    const { client, upsert, update } = fakeIntakeClient();
    const calibrate = vi.fn(async () => "New style");

    const saved = await saveIntakeProfile({
      client,
      userId: "user-1",
      intake: { ...intake, voice_sample: "   " },
      calibrate,
    });

    expect(upsert.mock.calls[0]?.[0]).toMatchObject({ voice_sample: "", voice_profile: "" });
    expect(calibrate).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(saved.calibrated).toBe(false);
    expect(saved.row.voice_profile).toBe("");
  });

  it("clears a stale style description when calibration fails", async () => {
    const { client, update } = fakeIntakeClient();
    const calibrate = vi.fn(async () => {
      throw new Error("model unavailable");
    });

    const saved = await saveIntakeProfile({
      client,
      userId: "user-1",
      intake,
      calibrate,
    });

    expect(calibrate).toHaveBeenCalledOnce();
    expect(update).toHaveBeenCalledOnce();
    expect(update.mock.calls[0]?.[0]).toMatchObject({ voice_profile: "" });
    expect(saved.calibrated).toBe(false);
    expect(saved.row.voice_sample).toBe("I am a mechanic and I fix cars and trucks.");
    expect(saved.row.voice_profile).toBe("");
  });
});
