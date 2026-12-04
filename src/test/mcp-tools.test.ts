import { beforeEach, describe, expect, it, vi } from "vitest";

const { from } = vi.hoisted(() => ({ from: vi.fn() }));

vi.mock("@/lib/mcp/supabase", () => ({
  callerId: () => "user-1",
  supabaseForUser: () => ({ from }),
}));

import listApplications from "@/lib/mcp/tools/list-applications";
import listVaultDocuments from "@/lib/mcp/tools/list-vault-documents";
import readProfile from "@/lib/mcp/tools/read-profile";

type Chain = Record<string, ReturnType<typeof vi.fn>> & { then: unknown };

function query(result: { data: unknown; error: unknown }) {
  const chain = {} as Chain;
  for (const method of ["select", "eq", "order", "limit"]) {
    chain[method] = vi.fn(() => chain);
  }
  chain["maybeSingle"] = vi.fn(async () => result);
  (chain as { then: unknown }).then = (
    resolve: (value: { data: unknown; error: unknown }) => unknown,
  ) => Promise.resolve(result).then(resolve);
  from.mockReturnValue(chain);
  return chain;
}

const ctx = {} as never;

function textOf(result: unknown) {
  const content = (result as { content?: Array<{ text?: string }> }).content;
  return content?.[0]?.text ?? "";
}

describe("MCP read tools", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns only the caller's applications, newest first, and never writes", async () => {
    const chain = query({
      data: [{ id: "app-1", name: "Main Street Grant", status: "draft" }],
      error: null,
    });

    const result = await listApplications.handler({ limit: 5 }, ctx);

    expect(from).toHaveBeenCalledWith("applications");
    expect(chain["eq"]).toHaveBeenCalledWith("user_id", "user-1");
    expect(chain["order"]).toHaveBeenCalledWith("created_at", { ascending: false });
    expect(chain["limit"]).toHaveBeenCalledWith(5);
    expect(textOf(result)).toContain("Main Street Grant");
  });

  it("returns Vault labels without contents, storage paths or downloads", async () => {
    const chain = query({
      data: [{ id: "doc-1", file_name: "Budget.xlsx" }],
      error: null,
    });

    const result = await listVaultDocuments.handler({ limit: 50 }, ctx);

    expect(from).toHaveBeenCalledWith("vault_documents");
    expect(chain["eq"]).toHaveBeenCalledWith("user_id", "user-1");
    const selected = chain["select"]?.mock.calls[0]?.[0] as string;
    expect(selected).not.toMatch(/storage_path|content|download/i);
    expect(textOf(result)).toContain("Budget.xlsx");
  });

  it("reads the profile without contact details or account settings", async () => {
    const chain = query({ data: { project_name: "Marks Mining" }, error: null });

    const result = await readProfile.handler({}, ctx);

    expect(from).toHaveBeenCalledWith("profiles");
    expect(chain["eq"]).toHaveBeenCalledWith("id", "user-1");
    const selected = chain["select"]?.mock.calls[0]?.[0] as string;
    expect(selected).not.toMatch(/email|phone|notification/i);
    expect(textOf(result)).toContain("Marks Mining");
  });

  it("reports a read failure instead of returning an empty list", async () => {
    query({ data: null, error: { message: "permission denied" } });

    await expect(listApplications.handler({ limit: 5 }, ctx)).rejects.toThrow(
      "Could not read your applications.",
    );
  });
});
