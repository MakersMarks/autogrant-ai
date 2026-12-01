import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import type { Database } from "@/integrations/supabase/types";
import { deleteVaultForUser, VAULT_CLEANUP_TIMEOUT_MS } from "@/lib/vault-delete.server";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const DOC_ID = "22222222-2222-4222-8222-222222222222";
const STORAGE_PATH = `${USER_ID}/letter.pdf`;
const OWNED_ROW = { id: DOC_ID, storage_path: STORAGE_PATH };

function client({
  owned = OWNED_ROW as { id: string; storage_path: string } | null,
  ownedError = null as { message: string } | null,
  recheck = null as { id: string } | null,
  recheckError = null as { message: string } | null,
  deleted = { id: DOC_ID } as { id: string } | null,
  deletionError = null as { message: string } | null,
  removalError = null as { message: string } | null,
  removalHangs = false,
  profile = { project_name: "Project", autopilot: false } as {
    project_name: string;
    autopilot: boolean;
  } | null,
  profileError = null as { message: string } | null,
  profileRejects = false,
  remaining = [{ slot_key: "photo_id" }] as { slot_key: string }[],
  remainingError = null as { message: string } | null,
  profileUpdateError = null as { message: string } | null,
  profileUpdated = { id: USER_ID } as { id: string } | null,
} = {}) {
  const remove = vi
    .fn()
    .mockImplementation(() =>
      removalHangs ? new Promise(() => {}) : Promise.resolve({ data: [], error: removalError }),
    );
  const storageFrom = vi.fn().mockReturnValue({ remove });
  const maybeSingleOwned = vi
    .fn()
    .mockResolvedValueOnce({ data: owned, error: ownedError })
    .mockResolvedValue({ data: recheck, error: recheckError });
  const maybeSingleDeleted = vi.fn().mockResolvedValue({ data: deleted, error: deletionError });
  const profileUpdate = vi.fn().mockReturnValue({
    eq: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        maybeSingle: vi.fn().mockResolvedValue({ data: profileUpdated, error: profileUpdateError }),
      }),
    }),
  });
  const maybeSingleProfile = vi
    .fn()
    .mockImplementation(() =>
      profileRejects
        ? Promise.reject(new Error("network down"))
        : Promise.resolve({ data: profile, error: profileError }),
    );
  const remainingEq = vi.fn().mockResolvedValue({ data: remaining, error: remainingError });
  const deleteQuery = {
    eq: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnValue({ maybeSingle: maybeSingleDeleted }),
  };

  const from = vi.fn().mockImplementation((table: string) => {
    if (table === "vault_documents") {
      return {
        select: vi.fn().mockImplementation((columns: string) => {
          if (columns === "slot_key") return { eq: remainingEq };
          return {
            eq: vi.fn().mockReturnThis(),
            maybeSingle: maybeSingleOwned,
          };
        }),
        delete: vi.fn().mockReturnValue(deleteQuery),
      };
    }
    if (table === "profiles") {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnThis(),
          maybeSingle: maybeSingleProfile,
        }),
        update: profileUpdate,
      };
    }
    throw new Error(`Unexpected table ${table}`);
  });

  return {
    supabase: { from, storage: { from: storageFrom } } as unknown as SupabaseClient<Database>,
    from,
    remove,
    storageFrom,
    deleteQuery,
    profileUpdate,
    remainingEq,
  };
}

describe("deleteVaultForUser", () => {
  it("deletes the record, then removes its stored object", async () => {
    const fake = client();

    await expect(deleteVaultForUser(fake.supabase, USER_ID, DOC_ID)).resolves.toEqual({
      message: "Deleted the Vault file.",
    });

    expect(fake.deleteQuery.eq).toHaveBeenCalledWith("id", DOC_ID);
    expect(fake.deleteQuery.eq).toHaveBeenCalledWith("user_id", USER_ID);
    expect(fake.storageFrom).toHaveBeenCalledWith("vault");
    expect(fake.remove).toHaveBeenCalledWith([STORAGE_PATH]);
  });

  it("treats an already-missing record as a successful delete", async () => {
    const fake = client({ owned: null });

    await expect(deleteVaultForUser(fake.supabase, USER_ID, DOC_ID)).resolves.toEqual({
      message: "That Vault file was already deleted.",
    });

    expect(fake.storageFrom).not.toHaveBeenCalled();
  });

  it("does not delete a record whose storage path belongs to another user", async () => {
    const fake = client({
      owned: { id: DOC_ID, storage_path: "99999999-9999-4999-8999-999999999999/letter.pdf" },
    });

    await expect(deleteVaultForUser(fake.supabase, USER_ID, DOC_ID)).rejects.toThrow(
      /outside your private Vault/,
    );
    expect(fake.deleteQuery.eq).not.toHaveBeenCalled();
    expect(fake.remove).not.toHaveBeenCalled();
  });

  it("keeps the deletion successful when storage cleanup fails", async () => {
    const fake = client({ removalError: { message: "storage unavailable" } });

    await expect(deleteVaultForUser(fake.supabase, USER_ID, DOC_ID)).resolves.toEqual({
      message: "Deleted the Vault file.",
      cleanupWarning: "The stored copy could not be cleaned up: storage unavailable",
    });
  });

  it("treats a confirmed concurrent deletion as success instead of a false error", async () => {
    const fake = client({ deleted: null });

    await expect(deleteVaultForUser(fake.supabase, USER_ID, DOC_ID)).resolves.toEqual({
      message: "Deleted the Vault file.",
    });
    expect(fake.remove).toHaveBeenCalledWith([STORAGE_PATH]);
  });

  it("reports a filtered delete as failed when the row still exists", async () => {
    const fake = client({ deleted: null, recheck: { id: DOC_ID } });

    await expect(deleteVaultForUser(fake.supabase, USER_ID, DOC_ID)).rejects.toThrow(
      /No row was removed; check your account permissions/,
    );
    expect(fake.storageFrom).not.toHaveBeenCalled();
    expect(fake.profileUpdate).not.toHaveBeenCalled();
  });

  it("reports a database deletion failure without touching storage", async () => {
    const fake = client({ deletionError: { message: "permission denied" } });

    await expect(deleteVaultForUser(fake.supabase, USER_ID, DOC_ID)).rejects.toThrow(
      "Could not delete the Vault record: permission denied",
    );
    expect(fake.storageFrom).not.toHaveBeenCalled();
  });

  it("locks Autopilot when the remaining Vault no longer passes the gate", async () => {
    const fake = client({
      profile: { project_name: "Project", autopilot: true },
      remaining: [{ slot_key: "vendor_quote" }],
    });

    await expect(deleteVaultForUser(fake.supabase, USER_ID, DOC_ID)).resolves.toEqual({
      message: "Deleted the Vault file.",
      autopilotLocked: true,
      autopilotMissing: ["Photo ID"],
    });
    expect(fake.remainingEq).toHaveBeenCalledWith("user_id", USER_ID);
    expect(fake.profileUpdate).toHaveBeenCalledWith({ autopilot: false });
  });

  it("leaves Autopilot on when the remaining Vault still passes the gate", async () => {
    const fake = client({
      profile: { project_name: "Project", autopilot: true },
      remaining: [{ slot_key: "photo_id" }],
    });

    await expect(deleteVaultForUser(fake.supabase, USER_ID, DOC_ID)).resolves.toEqual({
      message: "Deleted the Vault file.",
    });
    expect(fake.profileUpdate).not.toHaveBeenCalled();
  });

  it("keeps the delete successful and reports when Autopilot cannot be locked", async () => {
    const fake = client({
      profile: { project_name: "Project", autopilot: true },
      remaining: [{ slot_key: "vendor_quote" }],
      profileUpdateError: { message: "write blocked" },
    });

    await expect(deleteVaultForUser(fake.supabase, USER_ID, DOC_ID)).resolves.toEqual({
      message: "Deleted the Vault file.",
      autopilotWarning: "Autopilot could not be locked after deletion: write blocked",
    });
  });

  it("does not claim Autopilot was locked when the update changes no row", async () => {
    const fake = client({
      profile: { project_name: "Project", autopilot: true },
      remaining: [{ slot_key: "vendor_quote" }],
      profileUpdated: null,
    });

    await expect(deleteVaultForUser(fake.supabase, USER_ID, DOC_ID)).resolves.toEqual({
      message: "Deleted the Vault file.",
      autopilotWarning: "Autopilot was not locked because the profile could not be updated.",
    });
  });

  it("keeps the delete successful when the Autopilot check throws", async () => {
    const fake = client({ profileRejects: true });

    await expect(deleteVaultForUser(fake.supabase, USER_ID, DOC_ID)).resolves.toEqual({
      message: "Deleted the Vault file.",
      autopilotWarning: "Autopilot could not be checked: network down",
    });
    expect(fake.remove).toHaveBeenCalledWith([STORAGE_PATH]);
  });

  it("times out a hung storage cleanup without failing the deletion", async () => {
    vi.useFakeTimers();
    try {
      const fake = client({ removalHangs: true });
      const deletion = deleteVaultForUser(fake.supabase, USER_ID, DOC_ID);
      await vi.advanceTimersByTimeAsync(VAULT_CLEANUP_TIMEOUT_MS + 1);
      await expect(deletion).resolves.toEqual({
        message: "Deleted the Vault file.",
        cleanupWarning: "The stored copy could not be cleaned up: the storage cleanup timed out",
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
