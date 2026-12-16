import { beforeEach, describe, expect, it, vi } from "vitest";

type SearchDocument = {
  documentId?: string;
  fileName?: string;
  slotKey?: string;
  categoryTag?: string | null;
  categoryLabel?: string;
  origin?: string;
  grantId?: string | null;
  matchedBy?: string;
  matchSnippet?: string | null;
  text?: string | null;
  readError?: string;
};

type SearchTool = {
  execute?: (args: Record<string, unknown>) => Promise<{
    documents: SearchDocument[];
    matchedBy?: string;
    note?: string;
    query?: string;
  }>;
};

const state = vi.hoisted(() => ({
  tools: {} as Record<string, SearchTool>,
  downloads: [] as string[],
  contents: new Map<string, string>(),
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

vi.mock("@tanstack/react-start/server", () => ({
  getRequest: () => new Request("https://example.com"),
}));

vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));

vi.mock("@/lib/ai/ai.server", () => ({
  generateCopilotWithTools: vi.fn(
    async (
      _system: string,
      _messages: unknown,
      tools: Record<string, SearchTool>,
    ) => {
      state.tools = tools;
      return JSON.stringify({ reply: "I checked your Vault.", action: { type: "none" } });
    },
  ),
  generateWithGemini: vi.fn(),
}));

import { copilotChat } from "@/lib/ai/ai.functions";

const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PLAN_ID = "11111111-1111-4111-8111-111111111111";
const DRAFT_ID = "22222222-2222-4222-8222-222222222222";
const REF_ID = "33333333-3333-4333-8333-333333333333";
const QUOTE_ID = "44444444-4444-4444-8444-444444444444";

const documents = [
  {
    id: PLAN_ID,
    file_name: "QA Business Plan.txt",
    slot_key: "business_plan",
    category_tag: "financial",
    mime_type: "text/plain",
    size_bytes: 80,
    grant_id: "grant-1",
    created_at: "2026-12-01T10:00:00.000Z",
    storage_path: `${USER_ID}/plan.txt`,
  },
  {
    id: DRAFT_ID,
    file_name: "Pilot Draft.txt",
    slot_key: `draft-${DRAFT_ID}`,
    category_tag: null,
    mime_type: "text/plain",
    size_bytes: 80,
    grant_id: null,
    created_at: "2026-12-03T10:00:00.000Z",
    storage_path: `${USER_ID}/draft.txt`,
  },
  {
    id: REF_ID,
    file_name: "Guidelines Checklist.txt",
    slot_key: "grant-requirements-abc123",
    category_tag: "grant_reference",
    mime_type: "text/plain",
    size_bytes: 80,
    grant_id: "grant-1",
    created_at: "2026-12-04T10:00:00.000Z",
    storage_path: `${USER_ID}/ref.txt`,
  },
  {
    id: QUOTE_ID,
    file_name: "Vendor Quote.txt",
    slot_key: "vendor_quote--ab12cd34",
    category_tag: "legal_tax",
    mime_type: "text/plain",
    size_bytes: 80,
    grant_id: null,
    created_at: "2026-12-02T10:00:00.000Z",
    storage_path: `${USER_ID}/quote.txt`,
  },
];

const contents = new Map<string, string>([
  [`${USER_ID}/plan.txt`, "Business plan for AutoGrant.ai. We serve small business owners."],
  [`${USER_ID}/draft.txt`, "Internal draft notes: alpha launch milestone for the pilot."],
  [`${USER_ID}/ref.txt`, "Notice of funding opportunity with NOFO instructions."],
  [`${USER_ID}/quote.txt`, "Vendor estimate for equipment: $1,200."],
]);

function context() {
  const supabase = {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: null, error: null }),
          order: async () => {
            if (table === "applications") return { data: [], error: null };
            if (table === "vault_documents") return { data: documents, error: null };
            return { data: [], error: null };
          },
        }),
      }),
    }),
    auth: {
      getUser: async () => ({ data: { user: { user_metadata: {} } } }),
    },
    storage: {
      from: () => ({
        download: async (path: string) => {
          state.downloads.push(path);
          const content = state.contents.get(path);
          if (content === undefined) return { data: null, error: { message: "missing" } };
          const bytes = new TextEncoder().encode(content);
          return {
            data: { size: bytes.byteLength, arrayBuffer: async () => bytes.buffer },
            error: null,
          };
        },
      }),
    },
  };
  return { userId: USER_ID, supabase };
}

async function loadTools() {
  state.tools = {};
  await (copilotChat as unknown as (arg: unknown) => Promise<unknown>)({
    data: {
      message: "List my Vault files.",
      messages: [{ role: "user", content: "List my Vault files." }],
      activePage: "Vault",
    },
    context: context(),
  });
  const tool = state.tools["search_vault"];
  if (!tool?.execute) throw new Error("search_vault tool was not registered.");
  return tool.execute;
}

describe("Stark search_vault", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.downloads = [];
    state.tools = {};
    state.contents = new Map(contents);
  });

  it("answers metadata searches without downloading files and hides grant references by default", async () => {
    const search = await loadTools();
    expect(state.downloads).toEqual([]);

    const metadata = await search({ query: "business plan" });
    expect(metadata.matchedBy).toBe("filename and labels");
    expect(metadata.documents).toHaveLength(1);
    expect(metadata.documents[0]).toMatchObject({
      documentId: PLAN_ID,
      fileName: "QA Business Plan.txt",
      slotKey: "business_plan",
      categoryTag: "financial",
      categoryLabel: "Financial",
      origin: "upload",
      grantId: "grant-1",
    });
    expect(state.downloads).toEqual([]);

    const hiddenReference = await search({ query: "Guidelines" });
    expect(hiddenReference.documents).toEqual([]);
    expect(state.downloads).toEqual([]);

    const reference = await search({ query: "Guidelines", includeReference: true });
    expect(reference.documents.map((doc) => doc.documentId)).toEqual([REF_ID]);
    expect(reference.documents[0]).toMatchObject({
      origin: "grant_reference",
      categoryTag: "grant_reference",
    });
    expect(state.downloads).toEqual([]);
  });

  it("filters by origin labels, type, category, linked grant, and document ids", async () => {
    const search = await loadTools();

    const generated = await search({ query: "AutoGrant file" });
    expect(generated.documents.map((doc) => doc.documentId)).toEqual([DRAFT_ID]);
    expect(generated.documents[0]).toMatchObject({
      origin: "generated",
      categoryTag: "generated",
      categoryLabel: "AutoGrant draft",
    });

    const uploads = await search({ origin: "upload", limit: 10 });
    expect(uploads.documents.map((doc) => doc.documentId)).toEqual([QUOTE_ID, PLAN_ID]);

    const byType = await search({ slotKey: "vendor_quote" });
    expect(byType.documents.map((doc) => doc.documentId)).toEqual([QUOTE_ID]);
    expect(byType.documents[0]).toMatchObject({
      slotKey: "vendor_quote",
      categoryTag: "vendor_quote",
    });

    const byCategory = await search({ categoryTag: "vendor_quote" });
    expect(byCategory.documents.map((doc) => doc.documentId)).toEqual([QUOTE_ID]);

    const byLabelCategory = await search({ query: "Financial", origin: "upload" });
    expect(byLabelCategory.documents.map((doc) => doc.documentId)).toEqual([PLAN_ID]);

    const byGrant = await search({ grantId: "grant-1" });
    expect(byGrant.documents.map((doc) => doc.documentId)).toEqual([PLAN_ID]);

    const byIds = await search({ documentIds: [DRAFT_ID] });
    expect(byIds.documents.map((doc) => doc.documentId)).toEqual([DRAFT_ID]);
    expect(state.downloads).toEqual([]);
  });

  it("reads file text only when includeContents is true and returns a content match", async () => {
    const search = await loadTools();

    const metadataOnly = await search({ query: "alpha" });
    expect(metadataOnly.documents).toEqual([]);
    expect(state.downloads).toEqual([]);

    const contentMatch = await search({ query: "alpha", includeContents: true, limit: 1 });
    expect(contentMatch.documents).toHaveLength(1);
    expect(contentMatch.documents[0]).toMatchObject({
      documentId: DRAFT_ID,
      matchedBy: "contents",
      origin: "generated",
    });
    expect(contentMatch.documents[0]?.matchSnippet).toContain("alpha");
    expect(contentMatch.documents[0]?.text).toContain("alpha launch milestone");
    expect(state.downloads).toEqual([`${USER_ID}/draft.txt`]);
    expect(state.downloads).not.toContain(`${USER_ID}/ref.txt`);
  });

  it("reports an unreadable selected file without hiding it", async () => {
    state.contents.delete(`${USER_ID}/plan.txt`);
    const search = await loadTools();

    const result = await search({ documentIds: [PLAN_ID], includeContents: true });

    expect(result.documents).toHaveLength(1);
    expect(result.documents[0]).toMatchObject({ documentId: PLAN_ID });
    expect(result.documents[0]?.readError).toContain("could not be downloaded");
  });
});
