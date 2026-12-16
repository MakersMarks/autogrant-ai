import { describe, expect, it } from "vitest";
import { updateVaultMetadataForUser } from "@/lib/vault-update.server";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const DOCUMENT_ID = "22222222-2222-4222-8222-222222222222";
const GENERATED_DOCUMENT_ID = "33333333-3333-4333-8333-333333333333";
const GENERATED_DRAFT_ID = "44444444-4444-4444-8444-444444444444";

type DocumentRow = {
  id: string;
  file_name: string;
  storage_path: string;
  mime_type: string;
  slot_key: string;
  category_tag: string | null;
};

function fakeSupabase(input: {
  row: DocumentRow | null;
  conflict?: { id: string } | null;
  conflictError?: { message: string } | null;
  lookupError?: { message: string } | null;
  updateError?: { message: string } | null;
}) {
  const eqCalls: Array<{ mode: string; column: string; value: unknown }> = [];
  const neqCalls: Array<{ column: string; value: unknown }> = [];
  let updateValues: Record<string, unknown> | null = null;
  const from = (table: string) => {
    if (table !== "vault_documents") throw new Error(`Unexpected table: ${table}`);
    let mode: "lookup" | "conflict" | "update" | null = null;
    const chain = {
      select: (columns?: string) => {
        if (!mode) {
          if (columns === "id") mode = "conflict";
          else mode = "lookup";
        }
        return chain;
      },
      update: (values: Record<string, unknown>) => {
        mode = "update";
        updateValues = values;
        return chain;
      },
      eq: (column: string, value: unknown) => {
        eqCalls.push({ mode: mode ?? "none", column, value });
        return chain;
      },
      neq: (column: string, value: unknown) => {
        neqCalls.push({ column, value });
        return chain;
      },
      maybeSingle: async () => {
        if (mode === "lookup") return { data: input.row, error: input.lookupError ?? null };
        if (mode === "conflict")
          return { data: input.conflict ?? null, error: input.conflictError ?? null };
        if (mode === "update") {
          if (input.updateError) return { data: null, error: input.updateError };
          return { data: { id: input.row?.id, ...updateValues }, error: null };
        }
        throw new Error("Unexpected query mode.");
      },
    };
    return chain;
  };
  return {
    supabase: { from } as unknown as Parameters<typeof updateVaultMetadataForUser>[0],
    eqCalls,
    neqCalls,
    updateValues: () => updateValues,
  };
}

const uploadRow = (overrides: Partial<DocumentRow> = {}): DocumentRow => ({
  id: DOCUMENT_ID,
  file_name: "Old Plan.txt",
  storage_path: `${USER_ID}/old-plan.txt`,
  mime_type: "text/plain",
  slot_key: "business_plan",
  category_tag: "financial",
  ...overrides,
});

describe("Vault rename and re-tag", () => {
  it("renames a user upload, changes its type, and lets the type category win", async () => {
    const client = fakeSupabase({ row: uploadRow(), conflict: null });

    const result = await updateVaultMetadataForUser(client.supabase, USER_ID, {
      documentId: DOCUMENT_ID,
      fileName: "New Vendor Quote.txt",
      slotKey: "vendor_quote",
      categoryTag: "legal_tax",
    });

    expect(result).toEqual({
      id: DOCUMENT_ID,
      name: "New Vendor Quote.txt",
      slotKey: "vendor_quote",
      categoryTag: "vendor_quote",
    });
    expect(client.updateValues()).toEqual({
      file_name: "New Vendor Quote.txt",
      slot_key: "vendor_quote",
      category_tag: "vendor_quote",
    });
    expect(client.eqCalls).toContainEqual({
      mode: "conflict",
      column: "slot_key",
      value: "vendor_quote",
    });
    expect(client.neqCalls).toEqual([{ column: "id", value: DOCUMENT_ID }]);
  });

  it("adds a short suffix when another file already holds the new type", async () => {
    const client = fakeSupabase({
      row: uploadRow(),
      conflict: { id: "other-document" },
    });

    const result = await updateVaultMetadataForUser(client.supabase, USER_ID, {
      documentId: DOCUMENT_ID,
      slotKey: "vendor_quote",
    });

    expect(result.slotKey).toBe("vendor_quote");
    expect(result.categoryTag).toBe("vendor_quote");
    expect(client.updateValues()?.["slot_key"]).toBe(`vendor_quote--${DOCUMENT_ID.slice(0, 8)}`);
  });

  it("keeps an AutoGrant draft slot and generated category when renamed or re-tagged", async () => {
    const generatedSlot = `draft-${GENERATED_DOCUMENT_ID}`;
    const client = fakeSupabase({
      row: uploadRow({
        id: GENERATED_DOCUMENT_ID,
        file_name: "Draft.txt",
        storage_path: `${USER_ID}/drafts/draft.txt`,
        slot_key: generatedSlot,
        category_tag: null,
      }),
    });

    const result = await updateVaultMetadataForUser(client.supabase, USER_ID, {
      documentId: GENERATED_DOCUMENT_ID,
      fileName: "Pilot Draft.txt",
      categoryTag: "legal_tax",
    });

    expect(result).toEqual({
      id: GENERATED_DOCUMENT_ID,
      name: "Pilot Draft.txt",
      slotKey: generatedSlot,
      categoryTag: "generated",
    });
    expect(client.updateValues()).toEqual({
      file_name: "Pilot Draft.txt",
      slot_key: generatedSlot,
      category_tag: "generated",
    });
  });

  it("refuses to change the file type of an AutoGrant-created file", async () => {
    const client = fakeSupabase({
      row: uploadRow({
        id: GENERATED_DOCUMENT_ID,
        slot_key: `summary-${GENERATED_DOCUMENT_ID}`,
        category_tag: "generated",
      }),
    });

    await expect(
      updateVaultMetadataForUser(client.supabase, USER_ID, {
        documentId: GENERATED_DOCUMENT_ID,
        slotKey: "vendor_quote",
      }),
    ).rejects.toThrow(
      "AutoGrant-created files keep their file type. You can change the name or category instead.",
    );
    expect(client.updateValues()).toBeNull();
  });

  it("rejects a document that belongs to another account", async () => {
    const client = fakeSupabase({
      row: uploadRow({ storage_path: "other-user/plan.txt" }),
    });

    await expect(
      updateVaultMetadataForUser(client.supabase, USER_ID, {
        documentId: DOCUMENT_ID,
        fileName: "Renamed.txt",
      }),
    ).rejects.toThrow("Vault ownership verification failed.");
    expect(client.updateValues()).toBeNull();
  });
});
