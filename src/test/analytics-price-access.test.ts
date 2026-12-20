import { beforeEach, describe, expect, it, vi } from "vitest";

const OWNER_ID = "owner-account";
const SECOND_OWNER_ID = "owner-account-two";
const state = vi.hoisted(() => ({
  request: new Request("https://example.com"),
  insert: vi.fn(),
  update: vi.fn(),
  getUser: vi.fn(),
  from: vi.fn(),
  page: vi.fn(),
  callerFrom: vi.fn(),
  getUserById: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let protectedCall = false;
    const builder = {
      middleware: () => {
        protectedCall = true;
        return builder;
      },
      inputValidator: () => builder,
      handler:
        (handler: (arg: { context?: { userId?: string }; data: unknown }) => Promise<unknown>) =>
        async (arg: { context?: { userId?: string }; data: unknown }) => {
          if (protectedCall && !arg.context?.userId) throw new Error("Unauthorized");
          return handler(arg);
        },
    };
    return builder;
  },
}));
vi.mock("@tanstack/react-start/server", () => ({ getRequest: () => state.request }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: state.from,
    auth: { getUser: state.getUser, admin: { getUserById: state.getUserById } },
  },
}));
import { recordAnalytics, loadAnalytics, ownerAccess } from "@/lib/analytics/analytics.functions";
import { LOVABLE_SITE_HOST, ourSiteHost } from "@/lib/analytics/events";
import { findEquipmentPrice, getSearchBudget } from "@/lib/prices/price.functions";

// Handler tests supply already-verified middleware context; real role grants
// and unsigned/other-account access are checked against the running app.
type TestResponse = {
  events: { id: string }[];
  siteVisits?: Array<{ host: string; label: string; sessions: number; counted: boolean }>;
  visitors?: {
    visitors: number;
    newVisitors: number;
    returningVisitors: number;
    newVisits: number;
    returningVisits: number;
    unknownVisits: number;
  };
  reason?: string;
  security?: unknown;
  ok?: boolean;
  used?: number;
};
const call = (fn: unknown, data: unknown, context?: unknown): Promise<TestResponse> =>
  (fn as (arg: unknown) => Promise<TestResponse>)({ data, context });
const context = (email: string) => ({
  userId: "verified-user",
  claims: { email },
  supabase: { from: state.callerFrom },
});
const input = {
  sessionId: "session-0001",
  eventType: "pageview",
  eventName: "page_view",
  path: "/",
};

beforeEach(() => {
  vi.clearAllMocks();
  state.request = new Request("https://example.com");
  state.insert.mockResolvedValue({ error: null });
  state.getUser.mockResolvedValue({ data: { user: { id: "verified-user" } } });
  state.getUserById.mockResolvedValue({ data: { user: { email: "other@example.com" } } });
  const chain = {
    insert: state.insert,
    update: state.update,
    select: () => chain,
    gte: () => chain,
    lt: () => chain,
    order: () => chain,
    in: () => chain,
    limit: async () => ({
      data: [
        { id: OWNER_ID, email: "magoneesupport@gmail.com" },
        { id: SECOND_OWNER_ID, email: "jeremiahdaniels95@gmail.com" },
      ],
      error: null,
    }),
    range: state.page,
    eq: async () => ({ count: 3, error: null }),
  };
  state.from.mockReturnValue(chain);
  state.page.mockResolvedValue({ data: [], error: null });
});

describe("private analytics", () => {
  it("refuses another account, flags it, and reads no analytics rows", async () => {
    const result = await call(loadAnalytics, { days: 30 }, context("other@example.com"));
    expect(result).toMatchObject({ ok: false, status: 403, events: [] });
    expect(result.reason).toContain("private");
    expect(result.security).toBeTruthy();
    // The refusal happens before any analytics table read.
    expect(state.from).not.toHaveBeenCalled();
  });
  it("tells the rail the owner flag only from a verified owner email", async () => {
    expect(await call(ownerAccess, {}, context("magoneesupport@gmail.com"))).toEqual({
      owner: true,
    });
    expect(await call(ownerAccess, {}, context("jeremiahdaniels95@gmail.com"))).toEqual({
      owner: true,
    });
    expect(await call(ownerAccess, {}, context("other@example.com"))).toEqual({ owner: false });
  });
  it("refuses an unsigned report request", async () => {
    await expect(call(loadAnalytics, { days: 30 })).rejects.toThrow("Unauthorized");
  });
  it("does not accept client identity or reassign historical visits", async () => {
    state.request = new Request("https://example.com", {
      headers: { authorization: "Bearer test" },
    });
    await call(recordAnalytics, {
      events: [{ ...input, userId: "someone-else" }],
      sessionId: input.sessionId,
    });
    expect(state.insert.mock.calls[0]?.[0]?.[0]?.user_id).toBe("verified-user");
    expect(state.update).not.toHaveBeenCalled();
  });
  it("drops the owner's own events instead of storing them", async () => {
    state.request = new Request("https://example.com", {
      headers: { authorization: "Bearer test" },
    });
    for (const email of ["magoneesupport@gmail.com", "jeremiahdaniels95@gmail.com"]) {
      state.getUserById.mockResolvedValue({ data: { user: { email } } });
      const result = await call(recordAnalytics, { events: [input] });
      expect(result).toEqual({ recorded: 0, reason: "" });
    }
    expect(state.insert).not.toHaveBeenCalled();
  });
  it("leaves the owner's stored rows out of the report", async () => {
    const row = (id: string, userId: string) => ({
      id,
      user_id: userId,
      session_id: `session-${id}`,
      event_type: "pageview",
      event_name: "page_view",
      path: "/",
      created_at: new Date().toISOString(),
      properties: { site: ourSiteHost() },
    });
    state.page.mockResolvedValue({
      data: [row("a", OWNER_ID), row("a2", SECOND_OWNER_ID), row("b", "someone-else")],
      error: null,
    });
    const result = await call(loadAnalytics, { days: 30 }, context("magoneesupport@gmail.com"));
    expect(result.ok).toBe(true);
    expect(result.events.map((event: { id: string }) => event.id)).toEqual(["b"]);
  });
  it("drops a stored owner row whose account has no profile row", async () => {
    const row = {
      id: "a3",
      user_id: "owner-without-profile",
      session_id: "session-a3",
      event_type: "pageview",
      event_name: "page_view",
      path: "/",
      created_at: new Date().toISOString(),
    };
    state.page.mockResolvedValue({ data: [row], error: null });
    state.getUserById.mockResolvedValue({
      data: { user: { email: "jeremiahdaniels95@gmail.com" } },
    });
    const result = await call(loadAnalytics, { days: 30 }, context("magoneesupport@gmail.com"));
    expect(result.events).toEqual([]);
  });
  it("keeps unsigned traffic anonymous", async () => {
    await call(recordAnalytics, { events: [{ ...input, userId: "someone-else" }] });
    expect(state.insert.mock.calls[0]?.[0]?.[0]?.user_id).toBeNull();
  });
  it("counts only rows served by our two live sites and lists the rest as not counted", async () => {
    const real = ourSiteHost();
    const row = (id: string, site?: string) => ({
      id,
      session_id: `session-${id}`,
      event_type: "pageview",
      event_name: "page_view",
      path: "/",
      created_at: new Date().toISOString(),
      properties: site ? { site } : {},
    });
    state.page.mockResolvedValue({
      data: [
        row("a", real),
        row("b", LOVABLE_SITE_HOST),
        row("c", "id-preview--abc.lovable.app"),
        row("d"),
        row("e", "preview--autograntai.lovable.app"),
      ],
      error: null,
    });
    const result = await call(loadAnalytics, { days: 30 }, context("magoneesupport@gmail.com"));
    expect(result.ok).toBe(true);
    expect(result.events.map((event: { id: string }) => event.id)).toEqual(["a", "b"]);
    const visits = result.siteVisits ?? [];
    expect(visits.filter((row) => row.counted)).toHaveLength(2);
    expect(visits.find((row) => row.host === real)).toMatchObject({ sessions: 1, counted: true });
    expect(visits.find((row) => row.host === LOVABLE_SITE_HOST)).toMatchObject({
      sessions: 1,
      counted: true,
    });
    expect(visits.find((row) => row.label === "Not recorded")).toMatchObject({
      sessions: 1,
      counted: false,
    });
    expect(visits.filter((row) => !row.counted).reduce((sum, row) => sum + row.sessions, 0)).toBe(
      3,
    );
  });
  it("tells new visitors from returning ones using earlier stored browser ids", async () => {
    const real = ourSiteHost();
    const now = new Date().toISOString();
    const row = (id: string, visitorId?: string) => ({
      id,
      session_id: `session-${id}`,
      event_type: "pageview",
      event_name: "page_view",
      path: "/",
      created_at: now,
      properties: { site: real, ...(visitorId ? { visitorId } : {}) },
    });
    state.page
      .mockResolvedValueOnce({
        data: [row("a", "visitor-aaa"), row("b", "visitor-bbb"), row("c", "visitor-bbb"), row("d")],
        error: null,
      })
      .mockResolvedValueOnce({ data: [row("old", "visitor-aaa")], error: null });
    const result = await call(loadAnalytics, { days: 30 }, context("magoneesupport@gmail.com"));
    expect(result.ok).toBe(true);
    expect(result.visitors).toEqual({
      visitors: 2,
      newVisitors: 1,
      returningVisitors: 1,
      newVisits: 2,
      returningVisits: 1,
      unknownVisits: 1,
    });
  });
  it("stores a browser visitor id with the event", async () => {
    await call(recordAnalytics, { events: [{ ...input, visitorId: "visitor-abc" }] });
    expect(state.insert.mock.calls[0]?.[0]?.[0]?.properties).toMatchObject({
      visitorId: "visitor-abc",
    });
  });
  it("drops preview build events at the door instead of storing them", async () => {
    state.request = new Request("https://id-preview--abc.lovable.app", {
      headers: { host: "id-preview--abc.lovable.app" },
    });
    const result = await call(recordAnalytics, { events: [input] });
    expect(result).toEqual({ recorded: 0, reason: "" });
    expect(state.insert).not.toHaveBeenCalled();
  });
  it("reads beyond the first 1000 rows", async () => {
    const row = {
      id: "event",
      session_id: input.sessionId,
      event_type: "pageview",
      event_name: "page_view",
      path: "/",
      created_at: new Date().toISOString(),
      properties: { site: ourSiteHost() },
    };
    state.page.mockResolvedValueOnce({
      data: Array.from({ length: 1000 }, () => row),
      error: null,
    });
    state.page.mockResolvedValueOnce({ data: [row], error: null });
    const result = await call(loadAnalytics, { days: 30 }, context("magoneesupport@gmail.com"));
    expect(result.events).toHaveLength(1001);
    expect(state.page).toHaveBeenNthCalledWith(2, 1000, 1999);
  });
  it("refuses oversized reports instead of showing truncated totals", async () => {
    state.page.mockResolvedValue({ data: Array.from({ length: 1000 }, () => ({})), error: null });
    const result = await call(loadAnalytics, { days: 30 }, context("magoneesupport@gmail.com"));
    expect(result).toMatchObject({ ok: false, configured: true, events: [] });
    expect(result.reason).toContain("Choose a shorter date range");
  });
});

describe("protected price operations", () => {
  it("returns only aggregate usage through the server client", async () => {
    const result = await call(getSearchBudget, {}, context("other@example.com"));
    expect(result.used).toBe(3);
    expect(state.from).toHaveBeenCalledWith("price_searches");
    expect(state.callerFrom).not.toHaveBeenCalled();
  });
  it("keeps shared price lookup working through the server", async () => {
    const row = {
      id: "price",
      product_key: "styling-chair",
      product_name: "Styling chair",
      industry: "salon",
      store_name: "Shop",
      product_url: "https://example.com/chair",
      price_cents: 10000,
      currency: "USD",
      variant: "",
      checked_on: "2026-12-10",
    };
    const rows = [
      row,
      {
        ...row,
        id: "price-2",
        store_name: "Shop Two",
        product_url: "https://example.com/chair-2",
        price_cents: 12000,
      },
      {
        ...row,
        id: "price-3",
        store_name: "Shop Three",
        product_url: "https://example.com/chair-3",
        price_cents: 14000,
      },
    ];
    state.from.mockImplementation((table: string) => {
      if (table === "product_prices") {
        return { select: () => ({ limit: async () => ({ data: rows, error: null }) }) };
      }
      if (table === "price_searches") {
        return {
          select: () => ({ eq: async () => ({ count: 0, data: null, error: null }) }),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    });
    const result = await call(
      findEquipmentPrice,
      { query: "styling chair", industry: "salon" },
      context("other@example.com"),
    );
    expect(result).toMatchObject({ status: "saved", price: { priceCents: 10000 } });
    expect(state.callerFrom).not.toHaveBeenCalled();
  });
  it("requires authentication for search and usage", async () => {
    await expect(call(findEquipmentPrice, { query: "chair", industry: "salon" })).rejects.toThrow(
      "Unauthorized",
    );
    await expect(call(getSearchBudget, {})).rejects.toThrow("Unauthorized");
  });
});
