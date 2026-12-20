import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (serverFn: unknown) => serverFn,
}));

vi.mock("@/lib/location/location.functions", () => ({
  reverseGeocodeDevice: vi.fn(),
}));

import {
  Onboarding,
  mergeOnboardingDraft,
  type ProfileInput,
} from "@/components/autogrant/Onboarding";
import { reverseGeocodeDevice } from "@/lib/location/location.functions";

const initial: ProfileInput = {
  entity_type: "LLC / Corporation",
  sector_code: "BC",
  funding_goal: "General Working Capital",
  demographics: ["Existing Certification", "Women-Owned"],
  lifecycle_stage: "Established >2 yrs",
  industry: "Business services",
  location: "Nashville, TN",
  funding_purpose: "",
  voice_sample:
    "I run a small catering business in Nashville and need equipment to serve more customers.",
};

// The wizard must not certify a profile without a stage and a capital need, so
// tests that exercise the later guards start from an answered profile.
const answeredStageAndNeed: Pick<ProfileInput, "lifecycle_stage" | "funding_purpose"> = {
  lifecycle_stage: "Established Business (1+ Years)",
  funding_purpose: "Equipment & Machinery",
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.mocked(reverseGeocodeDevice).mockReset();
  window.sessionStorage.clear();
});

describe("Priority 5 onboarding qualifier", () => {
  it("reopens on the step the founder reached", () => {
    window.localStorage.setItem("autogrant.onboardingStep:user-1", "3");
    render(<Onboarding initial={initial} onComplete={vi.fn()} userId="user-1" />);
    expect(screen.getByText(/Step 3 of 6/)).toBeInTheDocument();
    window.localStorage.clear();
  });

  it("fills a blank profile field from the unfinished wizard draft", () => {
    window.localStorage.setItem(
      "autogrant.onboardingDraft:user-2",
      JSON.stringify({ funding_purpose: "Equipment & Machinery" }),
    );
    const blank = mergeOnboardingDraft({ ...initial, funding_purpose: "" }, "user-2");
    expect(blank.funding_purpose).toBe("Equipment & Machinery");
    const saved = mergeOnboardingDraft({ ...initial, funding_purpose: "Payroll" }, "user-2");
    expect(saved.funding_purpose).toBe("Payroll");
    window.localStorage.clear();
  });

  it("explains what every answer means next to the option", () => {
    render(<Onboarding initial={initial} onComplete={vi.fn()} />);

    expect(screen.getByText(/without an LLC, corporation or nonprofit/)).toBeInTheDocument();
  });

  it("fills a blank industry from the trade the quiz saved", () => {
    window.sessionStorage.setItem(
      "autogrant.quizBusiness.v1",
      JSON.stringify({ key: "bakery", description: "", state: "IA", city: "Cedar Rapids" }),
    );
    render(
      <Onboarding initial={{ ...initial, industry: "", location: "" }} onComplete={vi.fn()} />,
    );

    // Walk to the Industry card; the wizard order can change without breaking this.
    for (let i = 0; i < 8 && !screen.queryByLabelText("Industry / niche"); i += 1) {
      const skip = screen.queryByRole("button", { name: "Skip these questions" });
      if (skip) fireEvent.click(skip);
      const next = screen.queryByRole("button", { name: "Continue" });
      if (next && !(next as HTMLButtonElement).disabled) fireEvent.click(next);
    }

    expect(screen.getByLabelText("Industry / niche")).toHaveValue("Bakery or cafe");
  });

  it("fills a blank city and state from the quiz answers", () => {
    window.sessionStorage.setItem(
      "autogrant.quizBusiness.v1",
      JSON.stringify({ key: "bakery", description: "", state: "IA", city: "Cedar Rapids" }),
    );
    render(
      <Onboarding initial={{ ...initial, industry: "", location: "" }} onComplete={vi.fn()} />,
    );
    for (let i = 0; i < 3; i += 1) {
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    }
    fireEvent.click(screen.getByRole("button", { name: "Skip these questions" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(screen.getByLabelText("City")).toHaveValue("Cedar Rapids");
    expect(screen.getByLabelText("US State")).toHaveValue("IA");
  });

  it("does not pair an old city with a new state when the Census has no city", async () => {
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: (
          success: (position: { coords: { latitude: number; longitude: number } }) => void,
        ) => success({ coords: { latitude: 41.0, longitude: -92.0 } }),
      },
    });
    vi.mocked(reverseGeocodeDevice).mockResolvedValue({
      city: "",
      county: "Jefferson County",
      stateName: "Iowa",
      stateCode: "IA",
    });

    render(<Onboarding initial={initial} onComplete={vi.fn()} />);
    for (let i = 0; i < 3; i += 1) {
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    }
    // The adaptive intake is skipped here; it is covered by the quiz tests.
    fireEvent.click(screen.getByRole("button", { name: "Skip these questions" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: "Use my current location" }));

    await screen.findByText(/Found Jefferson County, Iowa/);
    expect(screen.getByLabelText("City")).toHaveValue("");
    expect(screen.getByLabelText("US State")).toHaveValue("IA");
  });

  it("clears the city when the state is changed by hand", () => {
    render(<Onboarding initial={initial} onComplete={vi.fn()} />);
    for (let i = 0; i < 3; i += 1) {
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    }
    // The adaptive intake is skipped here; it is covered by the quiz tests.
    fireEvent.click(screen.getByRole("button", { name: "Skip these questions" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(screen.getByLabelText("City")).toHaveValue("Nashville");
    fireEvent.change(screen.getByLabelText("US State"), { target: { value: "IA" } });
    expect(screen.getByLabelText("City")).toHaveValue("");
    expect(screen.getByLabelText("US State")).toHaveValue("IA");
  });

  it("fills city and state from the device location", async () => {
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

    render(<Onboarding initial={{ ...initial, location: "" }} onComplete={vi.fn()} />);
    // No click: an empty location fills itself when the browser allows it. The
    // fields live on the location card, so open it after the lookup ran.
    for (let i = 0; i < 3; i += 1) {
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    }
    // The adaptive intake is skipped here; it is covered by the quiz tests.
    fireEvent.click(screen.getByRole("button", { name: "Skip these questions" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    await screen.findByText(/Filled in Davenport, Iowa/);
    expect(screen.getByLabelText("City")).toHaveValue("Davenport");
    expect(screen.getByLabelText("US State")).toHaveValue("IA");
  });

  it("does not ask the device for a location that is already saved", async () => {
    const getCurrentPosition = vi.fn();
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });

    render(<Onboarding initial={initial} onComplete={vi.fn()} />);
    await Promise.resolve();

    expect(getCurrentPosition).not.toHaveBeenCalled();
    expect(reverseGeocodeDevice).not.toHaveBeenCalled();
  });

  it("opens the adaptive intake before the sliding cards and can be skipped", () => {
    render(<Onboarding initial={initial} onComplete={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(
      screen.getByRole("heading", { name: "A few questions that change your matches" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Skip these questions" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    // Step 5 is linear: every qualifier section renders on one scrollable page,
    // so a required answer cannot be hidden behind a card the founder skipped.
    expect(screen.queryByText(/^Card \d of 5$/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next" })).not.toBeInTheDocument();
    expect(screen.getByText("Location & Geography")).toBeInTheDocument();
    expect(screen.getByText(/Unique Identifiers/)).toBeInTheDocument();
    // No build or schema wording reaches the founder.
    expect(screen.queryByText(/profile schema/)).not.toBeInTheDocument();
    expect(screen.getAllByLabelText(/^Section \d of 4:/)).toHaveLength(4);
  }, 15_000);

  it("starts with a business story and asks food follow-ups after the story", () => {
    render(<Onboarding initial={{ ...initial, industry: "catering" }} onComplete={vi.fn()} />);

    expect(screen.getByLabelText("Tell us about your business")).toHaveValue(initial.voice_sample);
    for (let i = 0; i < 3; i += 1) {
      fireEvent.click(screen.getAllByRole("button", { name: "Continue" })[0]!);
    }
    fireEvent.click(screen.getByRole("button", { name: "Skip these questions" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Continue" })[0]!);

    expect(screen.getByLabelText(/Which food-service license/)).toBeInTheDocument();
    expect(screen.getByLabelText(/licensed commercial kitchen/)).toBeInTheDocument();
  });

  it("offers legal entity types on step 1, not lifecycle stages", () => {
    render(<Onboarding initial={initial} onComplete={vi.fn()} />);

    expect(screen.getByRole("button", { name: "Sole Proprietor / Creator" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Idea / Pre-Launch Founder" }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Sole Proprietor / Creator" }));
    expect(screen.getByRole("button", { name: "Sole Proprietor / Creator" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("blocks the step that collects a stage and a capital need", async () => {
    const onComplete = vi.fn();
    render(<Onboarding initial={initial} onComplete={onComplete} />);
    for (let i = 0; i < 3; i += 1) {
      fireEvent.click(screen.getAllByRole("button", { name: "Continue" })[0]!);
    }
    fireEvent.click(screen.getByRole("button", { name: "Skip these questions" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Continue" })[0]!);
    fireEvent.click(screen.getAllByRole("button", { name: "Continue" })[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Launch Web Platform" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("primary capital need");
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("blocks the step that collects an industry", async () => {
    const onComplete = vi.fn();
    render(
      <Onboarding
        initial={{ ...initial, industry: "", ...answeredStageAndNeed }}
        onComplete={onComplete}
      />,
    );
    for (let i = 0; i < 3; i += 1) {
      fireEvent.click(screen.getAllByRole("button", { name: "Continue" })[0]!);
    }
    fireEvent.click(screen.getByRole("button", { name: "Skip these questions" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Continue" })[0]!);
    fireEvent.click(screen.getAllByRole("button", { name: "Continue" })[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Launch Web Platform" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/industry/);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("requires a city and state before saving the profile", async () => {
    const onComplete = vi.fn();
    render(
      <Onboarding
        initial={{ ...initial, location: "TN", ...answeredStageAndNeed }}
        onComplete={onComplete}
      />,
    );
    for (let i = 0; i < 3; i += 1) {
      fireEvent.click(screen.getAllByRole("button", { name: "Continue" })[0]!);
    }
    fireEvent.click(screen.getByRole("button", { name: "Skip these questions" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Continue" })[0]!);
    fireEvent.click(screen.getAllByRole("button", { name: "Continue" })[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Launch Web Platform" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Add your city and state");
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("submits an error without falsely completing and reports save failures", async () => {
    const onComplete = vi.fn().mockRejectedValue(new Error("Save failed"));
    render(
      <Onboarding initial={{ ...initial, ...answeredStageAndNeed }} onComplete={onComplete} />,
    );
    for (let i = 0; i < 3; i += 1) {
      fireEvent.click(screen.getAllByRole("button", { name: "Continue" })[0]!);
    }
    fireEvent.click(screen.getByRole("button", { name: "Skip these questions" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Continue" })[0]!);
    fireEvent.click(screen.getAllByRole("button", { name: "Continue" })[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Launch Web Platform" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Save failed");
  });

  it("offers client support access inside the wizard instead of over the page", () => {
    const onRequestSupport = vi.fn();
    render(
      <Onboarding initial={initial} onComplete={vi.fn()} onRequestSupport={onRequestSupport} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Client support access" }));
    expect(onRequestSupport).toHaveBeenCalledOnce();
  });

  it("prefills a guest legal setup into a new account's first step", () => {
    window.sessionStorage.setItem(
      "autogrant.smartQuizSitting.v1",
      JSON.stringify({
        owner: "guest",
        answers: {},
        tags: ["entity_not_registered", "women_owned"],
      }),
    );
    render(
      <Onboarding
        initial={{ ...initial, entity_type: "", demographics: [] }}
        onComplete={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "Not registered yet" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    // A sole proprietor and an unregistered business stay separate choices.
    expect(
      screen.getByRole("button", { name: "Sole Proprietor / Creator" }),
    ).toBeInTheDocument();
  });
});
