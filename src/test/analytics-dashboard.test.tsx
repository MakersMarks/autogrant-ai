import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  LOVABLE_SITE_HOST,
  LOVABLE_SITE_LABEL,
  OUR_SITE_LABEL,
  PREVIEW_SITE_LABEL,
  ourSiteHost,
  type AnalyticsEvent,
} from "@/lib/analytics/events";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getSession } },
}));

vi.mock("@/lib/analytics/analytics.functions", () => ({
  loadAnalytics: vi.fn(),
  acknowledgeOwnerAlerts: vi.fn(),
}));

vi.mock("@/lib/analytics/learning.functions", () => ({
  loadLearning: vi.fn(async () => ({ ok: true, approvedIds: [], reason: "" })),
  setLearningRule: vi.fn(async () => ({ ok: true, approvedIds: [], reason: "" })),
}));

vi.mock("@/lib/research/weekly-brief.functions", () => ({
  loadWeeklyBrief: vi.fn(async () => ({
    ok: true,
    configured: false,
    reason: "",
    brief: null,
    attemptedAt: null,
    ran: false,
  })),
}));

vi.mock("@/lib/site-audit/site-audit.functions", () => ({
  loadSiteAudit: vi.fn(async () => ({
    ok: true,
    reason: "",
    report: null,
    previousAt: null,
    firstRun: false,
    newIssues: [],
    fixedIssues: [],
    runs: [],
    ran: false,
    inProgress: false,
    pagesChecked: 0,
    pagesTotal: 0,
    nextRunAt: null,
  })),
}));

import { acknowledgeOwnerAlerts, loadAnalytics } from "@/lib/analytics/analytics.functions";
import { OwnerAnalytics } from "@/components/analytics/OwnerAnalytics";

type LoadResult = {
  ok: boolean;
  configured: boolean;
  status?: number;
  reason: string;
  events: AnalyticsEvent[];
  siteVisits?: Array<{
    host: string;
    label: string;
    sessions: number;
    counted: boolean;
  }>;
  siteHosts?: string[];
  visitors?: {
    visitors: number;
    newVisitors: number;
    returningVisitors: number;
    newVisits: number;
    returningVisits: number;
    unknownVisits: number;
  } | null;
  founders?: {
    total: number;
    newInWindow: number;
    onboarded: number;
    withDemographics: number;
    entityTypes: Array<{ key: string; count: number }>;
    sectors: Array<{ key: string; count: number }>;
    goals: Array<{ key: string; count: number }>;
    readiness: {
      withEin: number;
      withUei: number;
      withFormationDate: number;
      withAddress: number;
      withNaics: number;
      withoutAnyOfEinFormationAddress: number;
    };
  } | null;
  applications?: {
    started: number;
    withNarrative: number;
    foundersWithApplication: number;
    foundersWithNarrative: number;
    byStatus: Array<{ key: string; count: number }>;
  } | null;
  directory?: { programs: number; largestAward: number | null; programsWithAward: number } | null;
  security?: {
    flagged: boolean;
    flaggedEmail: string;
    alertSent: boolean;
    alertReason: string;
  } | null;
  inbox?: {
    available: boolean;
    alerts: Array<{
      at: string;
      email: string;
      userId: string;
      path: string;
      reason: string;
      readAt: string | null;
    }>;
  } | null;
  ownerEmail?: string;
  emailAlerts?: boolean;
};

const load = loadAnalytics as unknown as { mockResolvedValue: (value: LoadResult) => void };
const acknowledge = acknowledgeOwnerAlerts as unknown as {
  mockResolvedValue: (value: { cleared: number }) => void;
};

let seq = 0;

function event(
  sessionId: string,
  eventName: string,
  over: Partial<AnalyticsEvent> = {},
): AnalyticsEvent {
  seq += 1;
  return {
    id: `event-${seq}`,
    sessionId,
    eventType: eventName === "page_view" ? "pageview" : "funnel_step",
    eventName,
    path: "/",
    createdAt: new Date().toISOString(),
    properties: {},
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  getSession.mockResolvedValue({
    data: { session: { user: { email: "owner@example.com" } } },
  });
});

describe("OwnerAnalytics", () => {
  it("shows the trade and state mix picked before the quiz questions", async () => {
    load.mockResolvedValue({
      ok: true,
      configured: true,
      reason: "",
      events: [
        event("a", "quiz_setup_complete", {
          properties: { business_label: "Bakery or cafe", state: "IA" },
        }),
        event("b", "quiz_setup_complete", {
          properties: { business_label: "Bakery or cafe", state: "IA" },
        }),
        event("c", "quiz_setup_complete", {
          properties: { business_label: "Retail shop", state: "TX" },
        }),
      ],
    });
    render(<OwnerAnalytics />);

    expect(await screen.findByText("Who starts the quiz")).toBeTruthy();
    expect(screen.getByText(/Trade · 3 sessions/)).toBeTruthy();
    expect(screen.getByText("Bakery or cafe")).toBeTruthy();
    expect(screen.getByText("Iowa")).toBeTruthy();
  });

  it("shows different browsers and new vs returning visitors, and says what is unknown", async () => {
    load.mockResolvedValue({
      ok: true,
      configured: true,
      reason: "",
      events: [event("a", "page_view"), event("b", "page_view")],
      visitors: {
        visitors: 3,
        newVisitors: 2,
        returningVisitors: 1,
        newVisits: 2,
        returningVisits: 1,
        unknownVisits: 4,
      },
    });
    render(<OwnerAnalytics />);

    await waitFor(() => expect(screen.getByTestId("stat-people")).toHaveTextContent("3"));
    expect(screen.getByTestId("stat-new-visitors")).toHaveTextContent("2");
    expect(screen.getByTestId("stat-returning-visitors")).toHaveTextContent("1");
    expect(screen.getByTestId("stat-new-visitors").closest("div")).toHaveTextContent(
      "first seen in the last 30 days · 2 visits",
    );
    expect(screen.getByTestId("stat-returning-visitors").closest("div")).toHaveTextContent(
      "seen before this window · 1 visit",
    );
    expect(screen.getByTestId("visitor-note")).toHaveTextContent(
      "4 visits in this window have no browser id",
    );
    expect(screen.getByTestId("visitor-note")).toHaveTextContent(
      "No IP address and no device location are stored.",
    );
  });

  it("shows a real zero and the honest not-enough-data line for an empty table", async () => {
    load.mockResolvedValue({ ok: true, configured: true, reason: "", events: [] });
    render(<OwnerAnalytics />);

    await waitFor(() => expect(screen.getByTestId("stat-visits")).toHaveTextContent("0"));
    expect(screen.getByTestId("stat-founders")).toHaveTextContent("Not tracked");
    expect(screen.getByTestId("stat-quiz")).toHaveTextContent("Not tracked");
    expect(screen.getByTestId("stat-export")).toHaveTextContent("0");
    expect(screen.getByText(/Pageviews: 0/)).toBeInTheDocument();
    expect(screen.getByText(/Only 0 visits in this window/)).toBeInTheDocument();
    expect(screen.getByTestId("health-database")).toHaveTextContent("Database: OK");
    expect(screen.getByText("AI usage: Not tracked")).toBeInTheDocument();
  });

  it("shows the Lovable setup line when the table is missing, with no made-up numbers", async () => {
    load.mockResolvedValue({
      ok: false,
      configured: false,
      reason: "The analytics table is not created yet.",
      events: [],
    });
    render(<OwnerAnalytics />);

    await waitFor(() =>
      expect(screen.getByText(/docs\/analytics-schema\.sql/)).toBeInTheDocument(),
    );
    expect(screen.getByText("The analytics table is not created yet.")).toBeInTheDocument();
    expect(screen.queryByTestId("stat-visits")).not.toBeInTheDocument();
    expect(screen.queryByText("Bounce rate")).not.toBeInTheDocument();
  });

  it("counts export quality from the stored counts and proposes one rule", async () => {
    load.mockResolvedValue({
      ok: true,
      configured: true,
      reason: "",
      events: [
        event("a", "application_package_exported", {
          properties: { audit_problems: 0, weak_criteria: 0 },
        }),
        event("b", "application_package_exported", {
          properties: {
            audit_problems: 4,
            weak_criteria: 1,
            review_codes: "paragraphs_without_detail",
          },
        }),
      ],
    });
    render(<OwnerAnalytics />);

    const panel = await screen.findByRole("region", { name: "Draft quality at export" });
    expect(within(panel).getByText("Packages exported")).toBeTruthy();
    expect(within(panel).getByText("Had an audit problem")).toBeTruthy();
    expect(screen.getByText(/Average audit problems per package: 2\./)).toBeTruthy();
    expect(screen.getByText("A paragraph with no detail")).toBeTruthy();
  });

  it("shows what it learned and applies a rule only on yes", async () => {
    const { setLearningRule } = await import("@/lib/analytics/learning.functions");
    load.mockResolvedValue({
      ok: true,
      configured: true,
      reason: "",
      events: ["a", "b", "c"].map((id) =>
        event(id, "application_package_exported", {
          properties: { review_codes: "paragraphs_without_detail" },
        }),
      ),
    });
    render(<OwnerAnalytics />);

    expect(await screen.findByText("Owner-approved writing rules")).toBeTruthy();
    expect(await screen.findByText("Waiting for your yes")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Yes, apply this rule" }));

    await waitFor(() =>
      expect(vi.mocked(setLearningRule)).toHaveBeenCalledWith({
        data: { ruleId: "paragraphs_without_detail", approved: true },
      }),
    );
  });

  it("shows what the market said and how this site compares", async () => {
    const { loadWeeklyBrief } = await import("@/lib/research/weekly-brief.functions");
    vi.mocked(loadWeeklyBrief).mockResolvedValue({
      ok: true,
      configured: true,
      reason: "",
      attemptedAt: "2026-12-13T10:00:00.000Z",
      themes: [],
      ran: false,
      brief: {
        generatedAt: "2026-12-13T10:00:00.000Z",
        queries: ["small business grant complaints"],
        summary: "Founders lose time on deadlines and unclear eligibility.",
        items: [
          {
            id: "deadline-alerts",
            kind: "user_voice" as const,
            theme: "Deadline alerts",
            quote: "I missed a deadline because the site never emailed me.",
            sources: [{ title: "Reddit", url: "https://www.reddit.com/r/smallbusiness/x" }],
            evidence: "The tracker records deadlines, but no email is sent.",
            verdict: "partial" as const,
            proposal: "Send one deadline email a week before a program closes.",
            effort: "small" as const,
          },
        ],
      },
    });
    load.mockResolvedValue({ ok: true, configured: true, reason: "", events: [] });
    render(<OwnerAnalytics />);

    const panel = await screen.findByRole("region", { name: "What the market is saying" });
    expect(await within(panel).findByText("Deadline alerts")).toBeTruthy();
    expect(within(panel).getByText("Partly covered")).toBeTruthy();
    expect(within(panel).getByText(/deadline email/)).toBeTruthy();
    expect(within(panel).getByRole("link", { name: "Reddit" })).toBeTruthy();
  });

  it("names why founders stop from the stored cause codes", async () => {
    load.mockResolvedValue({
      ok: true,
      configured: true,
      reason: "",
      events: [
        event("a", "draft_blocked", { properties: { reason_code: "needs_uei" } }),
        event("b", "draft_blocked", { properties: { reason_code: "needs_uei" } }),
        event("c", "package_export_refused", { properties: { reason: "scaffold_text" } }),
      ],
    });
    render(<OwnerAnalytics />);

    const panel = await screen.findByRole("region", { name: "Why founders stop" });
    expect(within(panel).getByText(/SAM\.gov/)).toBeTruthy();
    expect(within(panel).getByText(/template prompt/)).toBeTruthy();
    expect(within(panel).getByText("Blocked draft starts")).toBeTruthy();
  });

  it("counts each funnel step from the session events", async () => {
    const events: AnalyticsEvent[] = [
      event("session-a", "page_view"),
      event("session-a", "grant_directory_opened"),
      event("session-a", "smart_match_quiz_started"),
      event("session-a", "smart_match_quiz_completed"),
      event("session-a", "profile_saved"),
      event("session-a", "grant_proposal_started"),
      event("session-a", "application_package_exported"),
      event("session-b", "page_view"),
      event("session-b", "grant_directory_opened"),
      event("session-c", "page_view"),
    ];
    load.mockResolvedValue({ ok: true, configured: true, reason: "", events });
    render(<OwnerAnalytics />);

    await waitFor(() =>
      expect(screen.getByTestId("funnel-visited")).toHaveTextContent("3 sessions"),
    );
    expect(screen.getByTestId("funnel-explore_grants")).toHaveTextContent("2 sessions");
    expect(screen.getByTestId("funnel-quiz_start")).toHaveTextContent("1 sessions");
    expect(screen.getByTestId("funnel-quiz_done")).toHaveTextContent("1 sessions");
    expect(screen.getByTestId("funnel-zip_export")).toHaveTextContent("1 sessions");
    expect(screen.getByTestId("funnel-explore_grants")).toHaveTextContent("66.7% kept");
  });

  it("shows the quiz drop-off stages and opens the question detail", async () => {
    const events: AnalyticsEvent[] = [
      event("session-a", "quiz_started"),
      event("session-b", "quiz_started"),
      event("session-c", "quiz_started"),
      event("session-a", "quiz_step_complete", { properties: { question: "starter-1" } }),
      event("session-a", "quiz_step_complete", { properties: { question: "starter-2" } }),
      event("session-b", "quiz_step_complete", { properties: { question: "starter-1" } }),
      event("session-a", "quiz_finished"),
      event("session-d", "page_view"),
      event("session-e", "page_view"),
    ];
    load.mockResolvedValue({ ok: true, configured: true, reason: "", events });
    render(<OwnerAnalytics />);

    await waitFor(() =>
      expect(screen.getByTestId("quiz-stage-opened")).toHaveTextContent("3 · 100%"),
    );
    expect(screen.getByTestId("quiz-stage-answered_first")).toHaveTextContent("2 · 66.7%");
    expect(screen.getByTestId("quiz-stage-finished")).toHaveTextContent("1 · 33.3%");
    expect(screen.getAllByText("1 lost before this stage").length).toBeGreaterThan(0);
    expect(screen.getByText(/3 sessions opened the quiz/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Answered a main question/ }));
    expect(screen.getByText("Question 1")).toBeInTheDocument();
    expect(screen.getByText("Question 2")).toBeInTheDocument();
  });

  it("shows the board tiers from stored records, with the directory facts labelled", async () => {
    const events: AnalyticsEvent[] = [
      event("a", "page_view"),
      event("a", "smart_match_quiz_completed"),
      event("a", "grant_proposal_started"),
      event("b", "page_view"),
      event("c", "page_view"),
    ];
    load.mockResolvedValue({
      ok: true,
      configured: true,
      reason: "",
      events,
      founders: {
        total: 4,
        newInWindow: 2,
        onboarded: 3,
        withDemographics: 1,
        entityTypes: [{ key: "Sole Proprietorship", count: 3 }],
        sectors: [{ key: "BC", count: 4 }],
        goals: [{ key: "Equipment & Buildout", count: 2 }],
        readiness: {
          withEin: 1,
          withUei: 0,
          withFormationDate: 2,
          withAddress: 3,
          withNaics: 0,
          withoutAnyOfEinFormationAddress: 1,
        },
      },
      applications: {
        started: 2,
        withNarrative: 1,
        foundersWithApplication: 2,
        foundersWithNarrative: 1,
        byStatus: [{ key: "Drafting", count: 2 }],
      },
      directory: { programs: 115, largestAward: 25000, programsWithAward: 60 },
    });
    render(<OwnerAnalytics />);

    await waitFor(() => expect(screen.getByTestId("stat-founders")).toHaveTextContent("4"));
    expect(screen.getByTestId("stat-quiz")).toHaveTextContent("33.3%");
    expect(screen.getByTestId("stat-export")).toHaveTextContent("0");
    expect(screen.getByText("EIN")).toBeInTheDocument();
    expect(screen.getAllByText("1 of 4").length).toBeGreaterThan(0);
    expect(screen.getByText(/Vault evidence: Not tracked/)).toBeInTheDocument();
    expect(screen.getByTestId("velocity-visited")).toHaveTextContent("3");
    expect(screen.getByTestId("velocity-studio")).toHaveTextContent("1");
    expect(screen.getAllByText(/115 checked programs/).length).toBeGreaterThan(0);
    expect(
      screen.getByText(/Largest single published award: \$25,000 \(never a sum\)/),
    ).toBeInTheDocument();
    expect(screen.getByText("Sole Proprietorship")).toBeInTheDocument();
  });

  it("tells a refused account the dashboard is private and reads nothing", async () => {
    load.mockResolvedValue({
      ok: false,
      configured: true,
      status: 403,
      reason: "This dashboard is private. Your account was flagged and the owner was notified.",
      events: [],
      security: {
        flagged: true,
        flaggedEmail: "other@example.com",
        alertSent: true,
        alertReason: "",
      },
    });
    render(<OwnerAnalytics />);

    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: "This dashboard is private" }),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText(/The account was flagged\./)).toBeInTheDocument();
    expect(screen.queryByTestId("stat-visits")).not.toBeInTheDocument();
  });

  it("names the signed-in owner and reminds about the missing email key", async () => {
    load.mockResolvedValue({
      ok: true,
      configured: true,
      reason: "",
      events: [],
      ownerEmail: "magoneesupport@gmail.com",
      emailAlerts: false,
      inbox: { available: true, alerts: [] },
    });
    render(<OwnerAnalytics />);

    await waitFor(() =>
      expect(screen.getByTestId("owner-email")).toHaveTextContent("magoneesupport@gmail.com"),
    );
    expect(screen.getByText(/Add RESEND_API_KEY when you get it/)).toBeInTheDocument();
    expect(screen.getByTestId("owner-alert-none")).toHaveTextContent("No blocked access attempts");
  });

  it("shows blocked attempts on the tab and marks them read", async () => {
    acknowledge.mockResolvedValue({ cleared: 1 });
    load.mockResolvedValue({
      ok: true,
      configured: true,
      reason: "",
      events: [],
      ownerEmail: "magoneesupport@gmail.com",
      emailAlerts: true,
      inbox: {
        available: true,
        alerts: [
          {
            at: "2026-12-10T10:00:00.000Z",
            email: "other@example.com",
            userId: "other-1",
            path: "/admin/analytics",
            reason: "Unauthorized attempt to access /admin/analytics",
            readAt: null,
          },
        ],
      },
    });
    render(<OwnerAnalytics />);

    await waitFor(() =>
      expect(screen.getByTestId("owner-alert-count")).toHaveTextContent("1 blocked access attempt"),
    );
    expect(screen.getByText(/other@example\.com tried \/admin\/analytics/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Mark as read" }));

    await waitFor(() => expect(acknowledge).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByTestId("owner-alert-count")).not.toBeInTheDocument());
    expect(screen.getByTestId("owner-alert-none")).toHaveTextContent("No blocked access attempts");
  });

  it("shows the automatic SEO site audit with new and fixed issues in the owner tab", async () => {
    const { loadSiteAudit } = await import("@/lib/site-audit/site-audit.functions");
    vi.mocked(loadSiteAudit).mockResolvedValue({
      ok: true,
      reason: "",
      report: {
        auditedAt: "2026-12-17T12:00:00.000Z",
        siteUrl: "https://www.autogrant.ai",
        pagesCrawled: 55,
        sitemapUrls: 52,
        internalLinks: 2085,
        complete: true,
        counts: { critical: 0, warning: 1, info: 1 },
        issues: [
          {
            key: "duplicate-meta-description|/platform",
            type: "duplicate-meta-description",
            page: "/platform",
            detail: "Shares this meta description with /.",
          },
          {
            key: "title-too-long|/resources",
            type: "title-too-long",
            page: "/resources",
            detail: "Title is 61 characters (keep it at 60 or fewer).",
          },
        ],
      },
      previousAt: "2026-12-10T12:00:00.000Z",
      firstRun: false,
      newIssues: [
        {
          key: "duplicate-meta-description|/platform",
          type: "duplicate-meta-description",
          page: "/platform",
          detail: "Shares this meta description with /.",
        },
      ],
      fixedIssues: [{ key: "missing-title|/old", type: "missing-title", page: "/old", detail: "" }],
      runs: [
        {
          at: "2026-12-17T12:00:00.000Z",
          pages: 55,
          critical: 0,
          warning: 1,
          info: 1,
          complete: true,
        },
      ],
      ran: false,
      inProgress: false,
      pagesChecked: 55,
      pagesTotal: 55,
      nextRunAt: "2026-12-24T12:00:00.000Z",
    });
    load.mockResolvedValue({ ok: true, configured: true, reason: "", events: [] });
    render(<OwnerAnalytics />);

    const panel = await screen.findByRole("region", { name: "SEO site audit" });
    await waitFor(() =>
      expect(within(panel).getByTestId("site-audit-warning")).toHaveTextContent("Warnings: 1"),
    );
    expect(within(panel).getByText("New since the last audit")).toBeInTheDocument();
    expect(within(panel).getAllByText("Duplicate meta description").length).toBeGreaterThan(0);
    expect(within(panel).getByText("Fixed since the last audit")).toBeInTheDocument();
    expect(within(panel).getByText("Missing title tag")).toBeInTheDocument();
    expect(within(panel).getByText(/55 pages checked/)).toBeInTheDocument();
  });

  it("ties the board to both live sites and lists visits that are not counted", async () => {
    const real = ourSiteHost();
    load.mockResolvedValue({
      ok: true,
      configured: true,
      reason: "",
      events: [
        event("a", "page_view", { properties: { site: real } }),
        event("b", "page_view", { properties: { site: real } }),
        event("c", "page_view", { properties: { site: LOVABLE_SITE_HOST } }),
      ],
      siteVisits: [
        { host: real, label: OUR_SITE_LABEL, sessions: 2, counted: true },
        { host: LOVABLE_SITE_HOST, label: LOVABLE_SITE_LABEL, sessions: 1, counted: true },
        { host: "", label: PREVIEW_SITE_LABEL, sessions: 5, counted: false },
        { host: "", label: "Not recorded", sessions: 3, counted: false },
      ],
    });
    render(<OwnerAnalytics />);

    await waitFor(() => expect(screen.getByTestId("stat-visits")).toHaveTextContent("3"));
    expect(screen.getByTestId("board-site")).toHaveTextContent(`${real} + ${LOVABLE_SITE_HOST}`);
    expect(screen.getByTestId("health-site")).toHaveTextContent(
      "Traffic: live sites only · previews not counted",
    );
    const bySite = screen.getByTestId("traffic-by-site");
    expect(within(bySite).getByText(/2 sessions · counted/)).toBeTruthy();
    expect(within(bySite).getByText(/1 session · counted/)).toBeTruthy();
    expect(within(bySite).getByText(/5 sessions · not counted/)).toBeTruthy();
    expect(within(bySite).getByText(/3 sessions · not counted/)).toBeTruthy();
    expect(within(bySite).getByText(LOVABLE_SITE_LABEL)).toBeTruthy();
    expect(within(bySite).getByText(PREVIEW_SITE_LABEL)).toBeTruthy();
    expect(screen.getByTestId("site-counted-total")).toHaveTextContent(
      "Total counted: 3 visits across our two live sites.",
    );
    expect(
      within(bySite).getByText(/counts only visits served by our two live sites/),
    ).toBeTruthy();
  });

  it("shows the main journey, clicks, time on page, and change impact", async () => {
    const now = new Date().toISOString();
    load.mockResolvedValue({
      ok: true,
      configured: true,
      reason: "",
      events: [
        event("a", "page_view", { createdAt: now }),
        event("a", "quiz_started", { createdAt: now }),
        event("a", "quiz_finished", { createdAt: now }),
        event("a", "auth_modal_opened", { createdAt: now }),
        event("a", "ui_click", {
          createdAt: now,
          path: "/discover-profile",
          properties: {
            label: "Save my matches",
            page: "/discover-profile",
            area: "Your matches",
            kind: "link",
          },
        }),
        event("a", "time_on_page", {
          createdAt: now,
          properties: { seconds: 25, page: "/discover-profile" },
        }),
        event("b", "page_view", { createdAt: now }),
      ],
    });
    render(<OwnerAnalytics />);

    await waitFor(() => expect(screen.getByTestId("main-journey")).toBeTruthy());
    expect(screen.getByTestId("journey-quiz_started")).toHaveTextContent("1 session");
    expect(screen.getByTestId("journey-matches_seen")).toHaveTextContent("100% continued");
    expect(screen.getByTestId("journey-account_form_opened")).toHaveTextContent("1 session");
    expect(screen.getByTestId("click-usage")).toHaveTextContent("Save my matches");
    expect(screen.getByTestId("time-usage")).toHaveTextContent("25s");
    expect(screen.getByTestId("change-impact")).toHaveTextContent(
      "Quiz, sign-up, and tracking update",
    );
  });

  it("shows the empty click and time notes before any usage is recorded", async () => {
    load.mockResolvedValue({
      ok: true,
      configured: true,
      reason: "",
      events: [event("a", "page_view")],
    });
    render(<OwnerAnalytics />);

    await waitFor(() => expect(screen.getByTestId("click-usage-empty")).toBeInTheDocument());
    expect(screen.getByTestId("time-usage-empty")).toBeInTheDocument();
    expect(screen.getByTestId("change-not-live")).toHaveTextContent(
      "The first one sets the real start time",
    );
  });

  it("asks a signed-out visitor to sign in first", async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    render(<OwnerAnalytics />);

    await waitFor(() =>
      expect(screen.getByText(/Sign in on the main app first/)).toBeInTheDocument(),
    );
    expect(load).not.toHaveBeenCalled();
  });
});
