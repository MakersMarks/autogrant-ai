import { describe, expect, it, vi } from "vitest";

const noticeSource = vi.hoisted(() => ({
  text: "Scoring criteria\nBusiness need\nImpact\nUse of funds",
}));

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const builder = {
      middleware: () => builder,
      inputValidator: () => builder,
      handler: (handler: unknown) => handler,
    };
    return builder;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({
  requireSupabaseAuth: {},
}));
vi.mock("@/lib/grants/saved-requirements.server", () => ({
  loadSavedRequirements: vi.fn(async () => null),
  pastedPortalCriteria: vi.fn(() => []),
  pastedPortalQuestions: vi.fn(() => []),
  saveGrantRequirementsToVault: vi.fn(async () => undefined),
}));
vi.mock("@/lib/grants/shared-portal-library.server", () => ({
  applySharedPortalLibraryToUser: vi.fn(async () => ({ fromShared: false })),
  publishSharedPortalLibraryFromSnapshot: vi.fn(async () => undefined),
}));
vi.mock("@/lib/grants/portal-run.server", () => ({
  tryPortalBrowserForUrl: vi.fn(async () => ({ status: "none" })),
}));
vi.mock("@/lib/ai/grant-source.server", () => ({
  readGrantDocumentFromUrl: vi.fn(async () => ({
    documents: [
      {
        id: "doc-1",
        label: "Program page",
        url: "https://fund.org/grant",
        kind: "html",
        characters: noticeSource.text.length,
        text: noticeSource.text,
      },
    ],
    text: noticeSource.text,
    characters: noticeSource.text.length,
    truncated: false,
    notes: [],
    limits: {},
  })),
  readGrantsGovOpportunity: vi.fn(async () => {
    throw new Error("not used");
  }),
}));

import { previewGrantRequirements } from "@/lib/grants-gov/grants.functions";
import type { GrantApplicationPreview } from "@/lib/grants/step2-verdict";

const runPreview = previewGrantRequirements as unknown as (input: {
  data: { id: string; title: string; officialUrl?: string };
  context: unknown;
}) => Promise<GrantApplicationPreview>;

function fakeContext(grantId: string) {
  const supabase = {
    from: (table: string) => {
      let filter = "";
      const query = {
        select: () => query,
        eq: (column: string, value: string) => {
          filter = `${column}=${value}`;
          return query;
        },
        limit: () => query,
        maybeSingle: async () => {
          if (table === "site_grants" && filter === `id=${grantId}`) {
            return {
              data: {
                rubric_criteria: [
                  { criterion: "Business need", weightPercent: 30, evidenceQuote: "Need 30%" },
                  { criterion: "Impact", weightPercent: 40, evidenceQuote: "Impact 40%" },
                  { criterion: "Use of funds", weightPercent: 30, evidenceQuote: "Use 30%" },
                ],
              },
              error: null,
            };
          }
          return { data: null, error: null };
        },
      };
      return query;
    },
  };
  return { userId: "user-1", supabase };
}

describe("previewGrantRequirements saved scan rubric", () => {
  it("shows the saved rubric on a gated grant with a partial status and honest note", async () => {
    const result = await runPreview({
      data: { id: "gated-grant", title: "Gated small business grant" },
      context: fakeContext("gated-grant"),
    });
    expect(result.readStatus).toBe("partial");
    expect(result.criteria.map((item) => [item.criterion, item.weightPercent])).toEqual([
      ["Business need", 30],
      ["Impact", 40],
      ["Use of funds", 30],
    ]);
    expect(result.notes.some((note) => /saved portal scan read/u.test(note))).toBe(true);
    expect(result.playbook?.criteria.map((item) => item.criterion)).toEqual([
      "Business need",
      "Impact",
      "Use of funds",
    ]);
  });

  it("fills missing public rubric weights from the saved scan and rebuilds the playbook", async () => {
    const result = await runPreview({
      data: {
        id: "public-grant",
        title: "Public small business grant",
        officialUrl: "https://fund.org/grant",
      },
      context: fakeContext("public-grant"),
    });
    expect(result.readStatus).toBe("read");
    expect(result.criteria.map((item) => [item.criterion, item.weightPercent])).toEqual([
      ["Business need", 30],
      ["Impact", 40],
      ["Use of funds", 30],
    ]);
    expect(result.notes.some((note) => /saved portal scan read/u.test(note))).toBe(true);
  });
});
