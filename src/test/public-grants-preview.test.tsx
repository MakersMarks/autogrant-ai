import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const serverFns = vi.hoisted(() => ({
  getLiveFederalPreview: vi.fn(async () => ({ rows: [] })),
  getPublicDirectory: vi.fn(async () => ({
    checkedDate: "2026-12-01",
    rows: [
      {
        id: "rubric-grant",
        title: "Small business equipment grant",
        funder_name: "Test funder",
        funder: "Test funder",
        funder_identity: {
          name: "Test funder",
          role: "funder",
          sponsorType: "private_foundation",
          source: "record",
        },
        amount_max: 5000,
        close_date: "2027-05-01",
        is_rolling: false,
        states: ["ALL"],
        summary_text: "For small businesses.",
        deadline_text: null,
        origin: "live",
        eligibility_line: "Open to for-profit small businesses.",
        eligible_entity_types: ["for_profit"],
        region: { scope: "nationwide", states: [] },
        match_required: false,
        rubric_criteria: [
          { criterion: "Business need", weightPercent: 30 },
          { criterion: "Impact", weightPercent: 40 },
          { criterion: "Team", weightPercent: 30 },
        ],
        maxAnnualRevenue: 250000,
        maxEmployees: 5,
        award_count: 5,
        applicant_count: 200,
      },
      {
        id: "no-rubric-grant",
        title: "Small business growth grant",
        funder_name: "Test funder",
        funder: "Test funder",
        amount_max: 8000,
        close_date: "2027-06-01",
        is_rolling: false,
        states: ["ALL"],
        summary_text: "For small businesses.",
        deadline_text: "Applications close June 1, 2027 at 5 p.m. Central; repeats annually.",
        origin: "live",
        eligibility_line: "Open to for-profit small businesses.",
        eligible_entity_types: ["for_profit"],
        region: { scope: "nationwide", states: [] },
        match_required: false,
      },
    ],
  })),
  getPublicStarterPack: vi.fn(async () => ({ items: [], label: "Test pack", matched: true })),
}));

vi.mock("@/lib/grants-gov/public-federal", () => ({
  getLiveFederalPreview: serverFns.getLiveFederalPreview,
}));
vi.mock("@/lib/grants/public-directory.functions", () => ({
  getPublicDirectory: serverFns.getPublicDirectory,
}));
vi.mock("@/lib/prices/public-pack.functions", () => ({
  getPublicStarterPack: serverFns.getPublicStarterPack,
}));
vi.mock("@/integrations/supabase/client", () => {
  const query: Record<string, unknown> = {};
  for (const method of ["from", "select", "gte", "lt", "eq", "limit"]) query[method] = () => query;
  query["then"] = (resolve: (value: unknown) => unknown) =>
    Promise.resolve({ data: [], error: null }).then(resolve);
  return { supabase: query };
});
vi.mock("@tanstack/react-start", () => ({
  useServerFn: (serverFn: (...args: unknown[]) => unknown) => serverFn,
}));

import { PublicGrantsPreview } from "@/components/marketing/PublicGrantsPreview";

describe("PublicGrantsPreview scoring criteria row", () => {
  it("shows saved criteria with weights and the honest fallback when none are listed", async () => {
    render(<PublicGrantsPreview onClose={() => undefined} onSignIn={() => undefined} />);
    await waitFor(() => {
      expect(
        screen.getByRole("complementary", { name: /Grant timing for / }),
      ).toHaveTextContent(/grant cycle/);
      expect(
        screen.getByText("Business need (30%) · Impact (40%) · Team (30%)"),
      ).toBeInTheDocument();
      expect(screen.getAllByText("Not listed — check the funder page").length).toBeGreaterThan(0);
      expect(screen.getByText(/Annual revenue capped at \$250,000/)).toBeInTheDocument();
      expect(screen.getByText(/5 employees or fewer/)).toBeInTheDocument();
      expect(
        screen.getByText(/5 awards · 2\.5% from reported counts \(5 awards \/ 200 applicants\)/),
      ).toBeInTheDocument();
      expect(screen.getAllByText(/Test funder \(private foundation\)/).length).toBeGreaterThan(0);
      expect(screen.getByText(/5 p\.m\. Central/)).toBeInTheDocument();
      expect(screen.queryByText("Deadline time:")).not.toBeInTheDocument();
      expect(screen.getByText(/Repeats annually/)).toBeInTheDocument();
      expect(screen.getByText(/next expected Jun 1, 2028/)).toBeInTheDocument();
    });
  });

  it("shows a plain message instead of '0 of 0' when the directory has no data", async () => {
    serverFns.getPublicDirectory.mockImplementationOnce(async () => undefined as never);
    render(<PublicGrantsPreview onClose={() => undefined} onSignIn={() => undefined} />);
    await waitFor(() => {
      expect(screen.getAllByText(/The checked directory could not be read just now/).length).toBeGreaterThan(0);
    });
    expect(screen.queryByText(/0 of 0 programs match/)).not.toBeInTheDocument();
  });

  it("shows the same message when the directory request fails", async () => {
    serverFns.getPublicDirectory.mockImplementationOnce(async () => {
      throw new Error("offline");
    });
    render(<PublicGrantsPreview onClose={() => undefined} onSignIn={() => undefined} />);
    await waitFor(() => {
      expect(screen.getAllByText(/The checked directory could not be read just now/).length).toBeGreaterThan(0);
    });
    expect(screen.queryByText(/0 of 0 programs match/)).not.toBeInTheDocument();
  });
});
