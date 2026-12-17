import { describe, expect, it, vi } from "vitest";
import { deleteAccountForUser, type AccountDeleteClient } from "@/lib/account-delete.server";

const USER_ID = "11111111-1111-4111-8111-111111111111";

function fakeAdmin(
  options: {
    listError?: { message: string };
    removeError?: { message: string };
    analyticsError?: { message: string };
  } = {},
) {
  const removedBatches: string[][] = [];
  const deletedRows: string[] = [];
  const updatedRows: string[] = [];
  const deleteUser = vi.fn(async () => ({ error: null }));

  const list = vi.fn(async (prefix: string) => {
    if (options.listError) return { data: null, error: options.listError };
    if (prefix === USER_ID) {
      return {
        data: [
          { name: "photo.png", id: "1" },
          { name: "drafts", id: null },
        ],
        error: null,
      };
    }
    if (prefix === `${USER_ID}/drafts`) {
      return { data: [{ name: "proposal.txt", id: "2" }], error: null };
    }
    return { data: [], error: null };
  });

  const remove = vi.fn(async (paths: string[]) => {
    removedBatches.push(paths);
    return { error: options.removeError ?? null };
  });

  const client = {
    storage: { from: () => ({ list, remove }) },
    from: (table: string) => ({
      select: () => ({
        eq: async () => ({
          data:
            table === "vault_documents"
              ? [{ storage_path: `${USER_ID}/generated/budget.txt` }]
              : [],
          error: null,
        }),
      }),
      delete: () => ({
        eq: async (column: string, value: string) => {
          deletedRows.push(`${table}:${column}=${value}`);
          return { error: null };
        },
      }),
      update: (values: Record<string, unknown>) => ({
        eq: async (column: string, value: string) => {
          updatedRows.push(
            `${table}:${column}=${String(values[column])} where ${column}=${value}`,
          );
          return {
            error: table === "analytics_events" ? (options.analyticsError ?? null) : null,
          };
        },
      }),
    }),
    auth: { admin: { deleteUser } },
  };

  return {
    admin: client as unknown as AccountDeleteClient,
    removedBatches,
    deletedRows,
    updatedRows,
    deleteUser,
    list,
  };
}

describe("deleteAccountForUser", () => {
  it("removes every Vault object, tracker and profile row, then the auth user", async () => {
    const fake = fakeAdmin();

    await deleteAccountForUser(fake.admin, USER_ID);

    expect(fake.removedBatches.flat().sort()).toEqual(
      [
        `${USER_ID}/photo.png`,
        `${USER_ID}/drafts/proposal.txt`,
        `${USER_ID}/generated/budget.txt`,
      ].sort(),
    );
    expect(fake.updatedRows).toEqual([`analytics_events:user_id=null where user_id=${USER_ID}`]);
    expect(fake.deletedRows).toEqual([
      `applications:user_id=${USER_ID}`,
      `vault_documents:user_id=${USER_ID}`,
      `profiles:id=${USER_ID}`,
    ]);
    expect(fake.deleteUser).toHaveBeenCalledWith(USER_ID);
  });

  it("stops before deleting anything when the Vault cannot be listed", async () => {
    const fake = fakeAdmin({ listError: { message: "permission denied" } });

    await expect(deleteAccountForUser(fake.admin, USER_ID)).rejects.toThrow(
      "Could not list this account's Vault files: permission denied",
    );
    expect(fake.updatedRows).toEqual([]);
    expect(fake.deletedRows).toEqual([]);
    expect(fake.deleteUser).not.toHaveBeenCalled();
  });

  it("stops before deleting rows when a Vault object cannot be removed", async () => {
    const fake = fakeAdmin({ removeError: { message: "storage unavailable" } });

    await expect(deleteAccountForUser(fake.admin, USER_ID)).rejects.toThrow(
      "Could not remove this account's Vault files: storage unavailable",
    );
    expect(fake.updatedRows).toEqual([]);
    expect(fake.deletedRows).toEqual([]);
    expect(fake.deleteUser).not.toHaveBeenCalled();
  });

  it("stops before deleting the profile or sign-in when analytics cannot be unlinked", async () => {
    const fake = fakeAdmin({ analyticsError: { message: "write failed" } });

    await expect(deleteAccountForUser(fake.admin, USER_ID)).rejects.toThrow(
      "Could not remove the account link from usage events: write failed",
    );
    expect(fake.updatedRows).toEqual([`analytics_events:user_id=null where user_id=${USER_ID}`]);
    expect(fake.deletedRows).toEqual([
      `applications:user_id=${USER_ID}`,
      `vault_documents:user_id=${USER_ID}`,
    ]);
    expect(fake.deleteUser).not.toHaveBeenCalled();
  });
});
