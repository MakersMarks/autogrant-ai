import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (serverFn: unknown) => serverFn,
}));

vi.mock("@/lib/location/location.functions", () => ({
  reverseGeocodeDevice: vi.fn(),
}));

vi.mock("@/lib/ai/ai.functions", () => ({
  saveIntake: vi.fn(),
  saveEligibilityFacts: vi.fn(),
}));

import { IntakeStudio } from "@/components/autogrant/IntakeStudio";
import { saveEligibilityFacts, saveIntake } from "@/lib/ai/ai.functions";
import { reverseGeocodeDevice } from "@/lib/location/location.functions";

const initial = {
  project_name: "AutoGrant AI",
  industry: "Software",
  lifecycle_stage: "Idea / Pre-Launch",
  sector_code: "BC",
  entity_type: "Sole Proprietor / Creator",
  funding_goal: "$10,000",
  demographics: [],
  location: "Ames, IA",
  funding_purpose: "Working prototype",
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.mocked(reverseGeocodeDevice).mockReset();
  window.sessionStorage.clear();
});

describe("IntakeStudio", () => {
  it("keeps Save off until the saved profile has loaded", () => {
    render(<IntakeStudio initial={initial} ready={false} onSaved={vi.fn()} onError={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Save intake" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent(/Loading your saved profile/);
  });

  it("offers the five official sectors", () => {
    render(<IntakeStudio initial={initial} onSaved={vi.fn()} onError={vi.fn()} />);
    const sector = screen.getByLabelText("Sector");
    expect(sector).toHaveValue("BC");
    expect(screen.getByRole("option", { name: /ST - Science & Technology/ })).toBeInTheDocument();
  });

  it("fills an empty location automatically from the device", async () => {
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: (
          success: (position: { coords: { latitude: number; longitude: number } }) => void,
        ) => success({ coords: { latitude: 41.52, longitude: -90.58 } }),
      },
    });
    vi.mocked(reverseGeocodeDevice).mockResolvedValue({
      city: "Davenport",
      county: "Scott County",
      stateName: "Iowa",
      stateCode: "IA",
    });

    render(
      <IntakeStudio initial={{ ...initial, location: "" }} onSaved={vi.fn()} onError={vi.fn()} />,
    );

    await screen.findByText(/Filled in Davenport, Iowa/);
    expect(screen.getByLabelText("City")).toHaveValue("Davenport");
    expect(screen.getByLabelText("State")).toHaveValue("IA");
  });

  it("saves the legal entity unchanged when the intake form is saved", async () => {
    vi.mocked(saveIntake).mockResolvedValue(
      initial as unknown as Awaited<ReturnType<typeof saveIntake>>,
    );
    render(<IntakeStudio initial={initial} onSaved={vi.fn()} onError={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("Project / venture name"), {
      target: { value: "AutoGrant AI v2" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save intake" }));

    await vi.waitFor(() => expect(saveIntake).toHaveBeenCalledOnce());
    expect(vi.mocked(saveIntake).mock.calls[0]?.[0]).toMatchObject({
      data: {
        project_name: "AutoGrant AI v2",
        entity_type: "Sole Proprietor / Creator",
        lifecycle_stage: "Idea / Pre-Launch",
      },
    });
  });

  it("clears the city when the state is changed by hand", () => {
    render(<IntakeStudio initial={initial} onSaved={vi.fn()} onError={vi.fn()} />);

    expect(screen.getByLabelText("City")).toHaveValue("Ames");
    fireEvent.change(screen.getByLabelText("State"), { target: { value: "TN" } });
    expect(screen.getByLabelText("City")).toHaveValue("");
    expect(screen.getByLabelText("State")).toHaveValue("TN");
  });

  it("keeps a city typed before any state was chosen", () => {
    render(
      <IntakeStudio initial={{ ...initial, location: "" }} onSaved={vi.fn()} onError={vi.fn()} />,
    );

    fireEvent.change(screen.getByLabelText("City"), { target: { value: "Ames" } });
    fireEvent.change(screen.getByLabelText("State"), { target: { value: "IA" } });
    expect(screen.getByLabelText("City")).toHaveValue("Ames");
    expect(screen.getByLabelText("State")).toHaveValue("IA");

    // Once a state is saved, moving to another one still drops its city.
    fireEvent.change(screen.getByLabelText("State"), { target: { value: "IL" } });
    expect(screen.getByLabelText("City")).toHaveValue("");
  });

  it("reads a bare state name typed as a city as that state", () => {
    // Shared field model: the saved location is the source of truth, so a
    // city-only entry that matches a state name parses as the state. The city
    // is typed again after the intended state is chosen.
    render(
      <IntakeStudio initial={{ ...initial, location: "" }} onSaved={vi.fn()} onError={vi.fn()} />,
    );

    fireEvent.change(screen.getByLabelText("City"), { target: { value: "Washington" } });
    expect(screen.getByLabelText("City")).toHaveValue("");
    expect(screen.getByLabelText("State")).toHaveValue("WA");
  });

  it("clears a foreign city when a U.S. state is chosen", () => {
    render(
      <IntakeStudio
        initial={{ ...initial, location: "Monrovia, Liberia" }}
        onSaved={vi.fn()}
        onError={vi.fn()}
      />,
    );

    expect(screen.getByLabelText("City")).toHaveValue("Monrovia");
    fireEvent.change(screen.getByLabelText("State"), { target: { value: "IA" } });
    expect(screen.getByLabelText("City")).toHaveValue("");
    expect(screen.getByLabelText("State")).toHaveValue("IA");
  });

  it("keeps a lifecycle value saved by the older list and saves it unchanged", async () => {
    const legacy = { ...initial, lifecycle_stage: "Operating business" };
    vi.mocked(saveIntake).mockResolvedValue(
      legacy as unknown as Awaited<ReturnType<typeof saveIntake>>,
    );
    render(<IntakeStudio initial={legacy} onSaved={vi.fn()} onError={vi.fn()} />);

    expect(screen.getByLabelText("Lifecycle stage")).toHaveValue("Operating business");
    expect(screen.getByRole("option", { name: "Established Business (1+ Years)" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Save intake" }));

    await vi.waitFor(() => expect(saveIntake).toHaveBeenCalledOnce());
    expect(vi.mocked(saveIntake).mock.calls[0]?.[0]).toMatchObject({
      data: { lifecycle_stage: "Operating business" },
    });
  });

  it("does not ask for a summary before the budget is built", () => {
    render(<IntakeStudio initial={initial} onSaved={vi.fn()} onError={vi.fn()} />);

    expect(screen.queryByRole("button", { name: /executive summary/i })).toBeNull();
    expect(screen.queryByLabelText("Core Problem Statement")).toBeNull();
  });

  it("hides the business facts until the profile row has those columns", () => {
    render(<IntakeStudio initial={initial} onSaved={vi.fn()} onError={vi.fn()} />);

    expect(screen.queryByLabelText("Employees")).toBeNull();
  });

  it("saves the business facts with the intake when the columns exist", async () => {
    vi.mocked(saveIntake).mockResolvedValue(
      initial as unknown as Awaited<ReturnType<typeof saveIntake>>,
    );
    vi.mocked(saveEligibilityFacts).mockResolvedValue({
      employeeCount: 4,
      monthsInBusiness: 10,
      annualRevenue: 25000,
      incomeBand: "",
    });
    const onFactsSaved = vi.fn();
    render(
      <IntakeStudio
        initial={initial}
        factsSupported
        facts={{
          employeeCount: null,
          monthsInBusiness: null,
          annualRevenue: null,
          incomeBand: "",
        }}
        onFactsSaved={onFactsSaved}
        onSaved={vi.fn()}
        onError={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText("Employees"), { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText("Months in business"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Annual revenue (USD)"), {
      target: { value: "25000" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save intake" }));

    await vi.waitFor(() => expect(saveEligibilityFacts).toHaveBeenCalledOnce());
    expect(vi.mocked(saveEligibilityFacts).mock.calls[0]?.[0]).toMatchObject({
      data: { employeeCount: 4, monthsInBusiness: 10, annualRevenue: 25000, incomeBand: "" },
    });
    await vi.waitFor(() => expect(onFactsSaved).toHaveBeenCalledOnce());
  });
});
