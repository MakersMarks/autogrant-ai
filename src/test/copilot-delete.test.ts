import { beforeEach, describe, expect, it, vi } from "vitest";

const { deleteVaultForUser } = vi.hoisted(() => ({ deleteVaultForUser: vi.fn() }));
vi.mock("@/lib/vault-delete.server", () => ({ deleteVaultForUser }));

import { performCopilotVaultDelete } from "@/lib/ai/copilot-delete.server";

const supabase = {} as never;
const USER_ID = "11111111-1111-4111-8111-111111111111";
const DOC_ID = "22222222-2222-4222-8222-222222222222";

describe("performCopilotVaultDelete", () => {
  beforeEach(() => deleteVaultForUser.mockReset());

  it("delegates to the shared user-scoped deletion helper", async () => {
    deleteVaultForUser.mockResolvedValue({ message: "Deleted the Vault file." });

    await expect(performCopilotVaultDelete(supabase, USER_ID, DOC_ID)).resolves.toEqual({
      message: "Deleted the Vault file.",
    });
    expect(deleteVaultForUser).toHaveBeenCalledWith(supabase, USER_ID, DOC_ID);
  });

  it("returns the same Autopilot and cleanup notes as the Vault UI", async () => {
    deleteVaultForUser.mockResolvedValue({
      message: "Deleted the Vault file.",
      autopilotLocked: true,
      autopilotMissing: ["Photo ID"],
      cleanupWarning: "The stored copy could not be cleaned up: unavailable",
    });

    await expect(performCopilotVaultDelete(supabase, USER_ID, DOC_ID)).resolves.toEqual({
      message:
        "Deleted the Vault file. Autopilot is locked until you restore: Photo ID. The stored copy could not be cleaned up: unavailable",
    });
  });
});
