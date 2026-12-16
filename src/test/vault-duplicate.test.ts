import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  duplicateRows: [] as Array<{ id: string }>,
  duplicateError: null as { message: string } | null,
  eqCalls: [] as Array<[string, unknown]>,
  upload: vi.fn(),
  remove: vi.fn(),
  insert: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const builder = {
      middleware: () => builder,
      inputValidator: () => builder,
      handler: (handler: (arg: unknown) => Promise<unknown>) => handler,
    };
    return builder;
  },
}));

vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));

import { duplicateVaultDocument, duplicateVaultMessage } from "@/lib/grants";
import { saveVaultIntake } from "@/lib/vault-intake.functions";

const USER_ID = "user-1";
const STAGING_PATH = `${USER_ID}/intake/11111111-1111-4111-8111-111111111111.txt`;
const FILE_NAME = "QA Business Plan.txt";
const DESCRIPTION = "This is our business plan for grant applications.";
const TEXT =
  "Business plan for Acme LLC. This document explains our product, market, customers, milestones, and budget for the grant application. Funding will support equipment, operations, and customer growth.";

function context() {
  const bytes = new TextEncoder().encode(TEXT);
  const size = bytes.byteLength;
  const supabase = {
    storage: {
      from: () => ({
        download: vi.fn(async () => ({
          data: { size, arrayBuffer: async () => bytes.buffer },
          error: null,
        })),
        remove: state.remove,
        upload: state.upload,
      }),
    },
    from: (table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        };
      }
      if (table === "vault_documents") {
        let mode: "duplicate" | "slot" | "insert" = "duplicate";
        const chain = {
          select: (columns: string) => {
            if (columns === "slot_key") mode = "slot";
            return chain;
          },
          eq: (column: string, value: unknown) => {
            if (mode === "duplicate") state.eqCalls.push([column, value]);
            return chain;
          },
          limit: async () => ({ data: state.duplicateRows, error: state.duplicateError }),
          maybeSingle: async () => ({ data: null, error: null }),
          insert: (values: unknown) => {
            state.insert(values);
            return chain;
          },
          single: async () => ({ data: null, error: null }),
        };
        return chain;
      }
      throw new Error(`Unexpected table: ${table}`);
    },
  };
  return { userId: USER_ID, supabase, size };
}

function callSave() {
  const ctx = context();
  return {
    size: ctx.size,
    promise: (saveVaultIntake as unknown as (arg: unknown) => Promise<unknown>)({
      data: {
        storagePath: STAGING_PATH,
        fileName: FILE_NAME,
        description: DESCRIPTION,
        slotKey: "business_plan",
        categoryTag: "financial",
      },
      context: ctx,
    }),
  };
}

describe("Vault duplicate blocking", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.duplicateRows = [];
    state.duplicateError = null;
    state.eqCalls = [];
    state.remove.mockResolvedValue({ error: null });
    state.upload.mockResolvedValue({ error: null });
    state.insert.mockResolvedValue({ error: null });
  });

  it("blocks a repeated file by saved name and byte size, then removes the staged copy", async () => {
    state.duplicateRows = [{ id: "existing-document" }];
    const { promise, size } = callSave();

    await expect(promise).rejects.toThrow(duplicateVaultMessage(FILE_NAME));
    expect(state.eqCalls).toContainEqual(["user_id", USER_ID]);
    expect(state.eqCalls).toContainEqual(["file_name", FILE_NAME]);
    expect(state.eqCalls).toContainEqual(["size_bytes", size]);
    expect(state.remove).toHaveBeenCalledWith([STAGING_PATH]);
    expect(state.upload).not.toHaveBeenCalled();
    expect(state.insert).not.toHaveBeenCalled();
  });

  it("blocks the save when the duplicate check itself fails", async () => {
    state.duplicateError = { message: "database unavailable" };
    const { promise } = callSave();

    await expect(promise).rejects.toThrow("Could not check the Vault for a duplicate file.");
    expect(state.remove).toHaveBeenCalledWith([STAGING_PATH]);
    expect(state.upload).not.toHaveBeenCalled();
    expect(state.insert).not.toHaveBeenCalled();
  });

  it("matches client-side duplicates without regard to name case, but requires the same size", () => {
    const documents = [
      { id: "a", name: "Business Plan.PDF", size: 1200 },
      { id: "b", name: "Tax Return.pdf", size: 900 },
    ];

    expect(duplicateVaultDocument(documents, { name: " business plan.pdf ", size: 1200 })).toEqual(
      documents[0],
    );
    expect(
      duplicateVaultDocument(documents, { name: "Business Plan.PDF", size: 1201 }),
    ).toBeUndefined();
    expect(duplicateVaultMessage("Business Plan.PDF")).toBe(
      '"Business Plan.PDF" is already in your Vault. Delete the old copy first or rename this file.',
    );
  });
});
