import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AnalyticsEvent } from "@/lib/analytics/events";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getSession } },
}));

vi.mock("@/lib/analytics/analytics.functions", () => ({
  loadAnalytics: vi.fn(),
  acknowledgeOwnerAlerts: vi.fn(),
}));

import { acknowledgeOwnerAlerts, loadAnalytics } from "@/lib/analytics/analytics.functions";
import { OwnerAnalytics } from "@/components/analytics/OwnerAnalytics";

type LoadResult = {
  ok: boolean;
  configured: boolean;
  status?: number;
  reason: string;
  events: AnalyticsEvent[];
  founders?: {
    total: number;
    newInWindow: number;
    onboarded: number;
    withDemographics: number;
    entityTypes: Array<{ key: string; count: number }>;
    sectors: Array<{ key: string; count: number }>;
    goals: Array<{ key: string; count: number }>;
  } | null;
  applications?: {
    started: number;
    withNarrative: number;
    foundersWithApplication: number;
    foundersWithNarrative: number;
    byStatus: Array<{ key: string; count: number }>;
  } | null;
  directory?: { programs: number; largestAward: number | null; programsWithAward: number } | null;
  security?: { flagged: boolean; flaggedEmail: string; alertSent: boolean; alertReason: string } | null;
  inbox?: { available: boolean; alerts: Array<{ at: string; email: string; userId: string; path: string; reason: string; readAt: string | null }> } | null;
  ownerEmail?: string;
  emailAlerts?: boolean;
};

const load = loadAnalytics as unknown as { mockResolvedValue: (value: LoadResult) => void };
const acknowledge = acknowledgeOwnerAlerts as unknown as { mockResolvedValue: (value: { cleared: number }) => void };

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
  it("shows a real zero and the honest not-enough-data line for an empty table", async () => {
    load.mockResolvedValue({ ok: true, configured: true, reason: "", events: [] });
    render(<OwnerAnalytics />);

    await waitFor(() => expect(screen.getByTestId("stat-visits")).toHaveTextContent("0"));
    expect(screen.getByTestId("stat-founders")).toHaveTextContent("Not tracked");
    expect(screen.getByText(/Pageviews: 0/)).toBeInTheDocument();
    expect(screen.getByText(/Only 0 visits in this window/)).toBeInTheDocument();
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
    expect(screen.getByTestId("stat-ready")).toHaveTextContent("25%");
    expect(screen.getByTestId("stat-equity")).toHaveTextContent("25%");
    expect(screen.getByTestId("velocity-visited")).toHaveTextContent("3");
    expect(screen.getByTestId("velocity-studio")).toHaveTextContent("1");
    expect(screen.getByText(/115 checked programs/)).toBeInTheDocument();
    expect(screen.getByText(/Largest single published award: \$25,000 \(never a sum\)/)).toBeInTheDocument();
    expect(screen.getByText("Sole Proprietorship")).toBeInTheDocument();
  });

  it("tells a refused account the dashboard is private and reads nothing", async () => {
    load.mockResolvedValue({
      ok: false,
      configured: true,
      status: 403,
      reason: "This dashboard is private. Your account was flagged and the owner was notified.",
      events: [],
      security: { flagged: true, flaggedEmail: "other@example.com", alertSent: true, alertReason: "" },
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

    await waitFor(() => expect(screen.getByTestId("owner-email")).toHaveTextContent("magoneesupport@gmail.com"));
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

    await waitFor(() => expect(screen.getByTestId("owner-alert-count")).toHaveTextContent("1 blocked access attempt"));
    expect(screen.getByText(/other@example\.com tried \/admin\/analytics/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Mark as read" }));

    await waitFor(() => expect(acknowledge).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByTestId("owner-alert-count")).not.toBeInTheDocument());
    expect(screen.getByTestId("owner-alert-none")).toHaveTextContent("No blocked access attempts");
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
