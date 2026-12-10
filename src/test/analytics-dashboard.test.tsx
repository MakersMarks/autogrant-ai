import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AnalyticsEvent } from "@/lib/analytics/events";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getSession } },
}));

vi.mock("@/lib/analytics/analytics.functions", () => ({
  loadAnalytics: vi.fn(),
}));

import { loadAnalytics } from "@/lib/analytics/analytics.functions";
import { OwnerAnalytics } from "@/components/analytics/OwnerAnalytics";

type LoadResult = {
  ok: boolean;
  configured: boolean;
  reason: string;
  events: AnalyticsEvent[];
};

const load = loadAnalytics as unknown as { mockResolvedValue: (value: LoadResult) => void };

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
    expect(screen.getByTestId("stat-pageviews")).toHaveTextContent("0");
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

  it("asks a signed-out visitor to sign in first", async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    render(<OwnerAnalytics />);

    await waitFor(() =>
      expect(screen.getByText(/Sign in on the main app first/)).toBeInTheDocument(),
    );
    expect(load).not.toHaveBeenCalled();
  });
});
