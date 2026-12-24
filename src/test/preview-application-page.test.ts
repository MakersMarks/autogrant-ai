import { beforeEach, describe, expect, it, vi } from "vitest";

const readGrantDocumentFromUrl = vi.hoisted(() => vi.fn());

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
  readGrantDocumentFromUrl,
  readGrantsGovOpportunity: vi.fn(async () => {
    throw new Error("not used");
  }),
}));

import { previewGrantRequirements } from "@/lib/grants-gov/grants.functions";
import type { GrantApplicationPreview } from "@/lib/grants/step2-verdict";

const runPreview = previewGrantRequirements as unknown as (input: {
  data: { id: string; title: string; officialUrl?: string; applyUrl?: string };
  context: unknown;
}) => Promise<GrantApplicationPreview>;

function packageFor(url: string, text: string) {
  return {
    documents: [
      {
        id: url,
        label: url,
        url,
        kind: "html",
        characters: text.length,
        text,
      },
    ],
    text,
    characters: text.length,
    truncated: false,
    notes: [],
    limits: {},
  };
}

function fakeContext() {
  const query = {
    select: () => query,
    eq: () => query,
    limit: () => query,
    maybeSingle: async () => ({ data: null, error: null }),
  };
  return { userId: "user-1", supabase: { from: () => query } };
}

const NOTICE_ONLY =
  "Up to $15,000 for Southeast Michigan startups. Applications close January 7, 2027.";

const APPLY_FORM = `Application questions
Describe the need for your project and the population you serve. No more than 500 words.
How will you measure outcomes for participants? (maximum 300 words)

Scoring criteria
Business need 40%
Impact 60%`;

beforeEach(() => {
  readGrantDocumentFromUrl.mockReset();
});

describe("previewGrantRequirements application page read", () => {
  it("also reads the funder's application page when the notice states no question or rubric", async () => {
    readGrantDocumentFromUrl.mockImplementation(async (url: string) =>
      url === "https://apply.fund.org/form"
        ? packageFor(url, APPLY_FORM)
        : packageFor(url, NOTICE_ONLY),
    );

    const result = await runPreview({
      data: {
        id: "apply-page-grant",
        title: "Southeast Michigan pre-accelerator",
        officialUrl: "https://fund.org/pre-accelerator",
        applyUrl: "https://apply.fund.org/form",
      },
      context: fakeContext(),
    });

    expect(readGrantDocumentFromUrl).toHaveBeenCalledWith("https://fund.org/pre-accelerator");
    expect(readGrantDocumentFromUrl).toHaveBeenCalledWith("https://apply.fund.org/form");
    expect(result.prompts.length).toBeGreaterThan(0);
    expect(result.notes.some((note) => /also read the application page/u.test(note))).toBe(true);
  });

  it("keeps the notice alone when it already states the questions", async () => {
    readGrantDocumentFromUrl.mockImplementation(async (url: string) =>
      packageFor(
        url,
        `Program rules\nDescribe the need for your project and the population you serve. No more than 500 words.\nHow will you measure outcomes for participants? (maximum 300 words)`,
      ),
    );

    const result = await runPreview({
      data: {
        id: "notice-questions-grant",
        title: "Grant with written questions",
        officialUrl: "https://fund.org/notice",
        applyUrl: "https://apply.fund.org/other-form",
      },
      context: fakeContext(),
    });

    expect(result.prompts.length).toBeGreaterThan(0);
    expect(readGrantDocumentFromUrl).toHaveBeenCalledTimes(1);
    expect(readGrantDocumentFromUrl).toHaveBeenCalledWith("https://fund.org/notice");
  });
});
