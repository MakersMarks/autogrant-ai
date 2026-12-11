import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const lookup = vi.hoisted(() => vi.fn());

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (fn: unknown) => fn,
}));

vi.mock("@/lib/grants/census-need.functions", () => ({
  lookupCensusNeedServer: lookup,
}));

import { LocalNeedDataPanel } from "@/components/autogrant/LocalNeedDataPanel";

const ok = {
  status: "ok" as const,
  place: "Linn County, IA",
  countyMatched: true,
  releaseName: "ACS 2024 1-year",
  releaseYears: "2024",
  povertyRate: 9.2,
  povertyCount: 20_968,
  povertyUniverse: 226_923,
  medianHouseholdIncome: 74_709,
  statePovertyRate: 11.3,
  stateMedianHouseholdIncome: 75_501,
  sourceUrl: "https://data.census.gov/",
  checkedOn: "2026-12-11",
};

afterEach(() => {
  vi.clearAllMocks();
});

describe("LocalNeedDataPanel", () => {
  it("shows real county figures and saves one cited fact", async () => {
    lookup.mockResolvedValue(ok);
    const onSaveFact = vi.fn();
    render(<LocalNeedDataPanel state="IA" county="Linn County" onSaveFact={onSaveFact} />);

    expect(await screen.findByText("Linn County, IA")).toBeInTheDocument();
    expect(screen.getByText(/9\.2%/)).toBeInTheDocument();
    expect(screen.getByText("$74,709")).toBeInTheDocument();
    expect(screen.getByText(/ACS 2024 1-year/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Add these figures as a fact" }));

    expect(onSaveFact).toHaveBeenCalledTimes(1);
    const [label, value] = onSaveFact.mock.calls[0] as [string, string];
    expect(label).toBe("Local need evidence");
    expect(value).toContain("9.2%");
    expect(value).toContain("$74,709");
    expect(value).toContain("U.S. Census Bureau ACS 2024 1-year (2024)");
  });

  it("does not guess when there is no state", () => {
    render(<LocalNeedDataPanel state="" county="" onSaveFact={vi.fn()} />);
    expect(screen.getByText(/Add your state and county/)).toBeInTheDocument();
    expect(lookup).not.toHaveBeenCalled();
  });

  it("shows a plain reason when the Census lookup cannot answer", async () => {
    lookup.mockResolvedValue({
      status: "unavailable",
      reason: "The Census data service is not answering right now.",
    });
    render(<LocalNeedDataPanel state="IA" county="Linn" onSaveFact={vi.fn()} />);
    expect(await screen.findByText(/not answering right now/)).toBeInTheDocument();
  });

  it("labels statewide figures when the county does not match", async () => {
    lookup.mockResolvedValue({ ...ok, place: "Iowa", countyMatched: false });
    render(<LocalNeedDataPanel state="IA" county="Example County" onSaveFact={vi.fn()} />);

    expect(await screen.findByText(/Iowa \(county not matched\)/)).toBeInTheDocument();
    expect(screen.queryByText(/Statewide: 11\.3%/)).toBeNull();
  });
});
