import { createElement } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (serverFn: unknown) => serverFn,
}));

vi.mock("@/lib/ai/ai.functions", () => ({
  copilotChat: vi.fn(),
  executeCopilotAction: vi.fn(),
  reportCopilotDiagnostic: vi.fn(),
}));

import { CopilotDrawer } from "@/components/autogrant/CopilotDrawer";
import { BusinessStoryField } from "@/components/autogrant/BusinessInterview";
import { copilotChat, executeCopilotAction, reportCopilotDiagnostic } from "@/lib/ai/ai.functions";
import {
  BUSINESS_STORY_GUIDE,
  extractBusinessSemanticProfile,
} from "@/lib/grants/business-semantic-profile";
import {
  explainGrantFitForListing,
  formatScoutMatch,
  scoutMatchesFromListings,
  type SemanticScoutListing,
} from "@/lib/grants/semantic-scout";

const AI_STORY =
  "We build AI software that helps small businesses automate grant paperwork. We serve other businesses, work fully online, and need funding for software R&D and technical hiring.";

function drawer(onActionComplete = vi.fn()) {
  return render(
    createElement(CopilotDrawer, {
      isAuthenticated: true,
      onSignIn: vi.fn(),
      onUploadFile: vi.fn(),
      onActionComplete,
    }),
  );
}

describe("Stark business story integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    vi.mocked(reportCopilotDiagnostic).mockResolvedValue({ recorded: true });
    vi.mocked(executeCopilotAction).mockResolvedValue({
      message: "Updated your business story. We will use this for grant matching.",
    });
  });

  it("sends the founder's story to Stark and saves it only after one-tap confirmation", async () => {
    const action = { type: "update_business_story" as const, story: AI_STORY };
    const reply = {
      reply:
        "Got it! I have prepared your profile update. Confirm it and I will save it, then scout grants for B2B AI software.",
      action,
    };
    vi.mocked(copilotChat).mockResolvedValue(reply);
    const onActionComplete = vi.fn();
    drawer(onActionComplete);

    fireEvent.click(screen.getByRole("button", { name: "Chat with Stark" }));
    fireEvent.change(screen.getByLabelText("Message Stark"), {
      target: { value: AI_STORY },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await vi.waitFor(() =>
      expect(copilotChat).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            messages: expect.arrayContaining([
              expect.objectContaining({ role: "user", content: AI_STORY }),
            ]),
          }),
        }),
      ),
    );
    expect(await screen.findByText(/B2B AI software/)).toBeInTheDocument();
    expect(screen.getAllByText(AI_STORY).length).toBeGreaterThan(0);
    expect(executeCopilotAction).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Confirm & Update business story" }));
    await vi.waitFor(() => expect(executeCopilotAction).toHaveBeenCalledWith({ data: action }));
    await vi.waitFor(() => expect(onActionComplete).toHaveBeenCalledWith(action));
    expect(screen.getByText(/Updated your business story/)).toBeInTheDocument();
  });

  it("renders a confirmed start_grant_playbook action with the matched grant details", async () => {
    const action = {
      type: "start_grant_playbook" as const,
      grantId: "ai-software-rnd",
      title: "AI Software R&D Grant",
      funder: "Federal Innovation Fund",
      amount: "Up to $75,000",
      guidelinesUrl: "https://example.org/ai-rnd/guidelines",
    };
    vi.mocked(copilotChat).mockResolvedValue({
      reply:
        "Here is your top match. Confirm and I will add it to your tracker and open its playbook.",
      action,
    });
    const onActionComplete = vi.fn();
    drawer(onActionComplete);

    fireEvent.click(screen.getByRole("button", { name: "Chat with Stark" }));
    fireEvent.change(screen.getByLabelText("Message Stark"), {
      target: { value: "Start the playbook for the AI Software R&D Grant." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(
      await screen.findByText(/AI Software R&D Grant · Federal Innovation Fund/),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Confirm & Add to tracker and open playbook" }),
    );

    await vi.waitFor(() => expect(executeCopilotAction).toHaveBeenCalledWith({ data: action }));
    await vi.waitFor(() => expect(onActionComplete).toHaveBeenCalledWith(action));
  });

  it("shows the extracted reflection under the story field and lets the founder confirm it", () => {
    render(createElement(BusinessStoryField, { value: AI_STORY, onChange: vi.fn() }));

    expect(screen.getByText(/Here's what we extracted:/)).toBeInTheDocument();
    expect(screen.getByText(/B2B AI software/)).toBeInTheDocument();
    expect(screen.getByText(/exclude salon or cosmetology/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirm profile" }));
    expect(screen.getByText(/Profile confirmed/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refine story" })).toBeInTheDocument();
  });

  it("turns the chat story into extracted profile fields and grounded recommendations", () => {
    const semantic = extractBusinessSemanticProfile({
      story: AI_STORY,
      industry: "Software",
      fundingPurpose: "Product development",
    });
    expect(semantic.reflectionSummary).toContain("B2B AI software");
    expect(semantic.excludedTrades).toContain("cosmetology_salon");
    expect(BUSINESS_STORY_GUIDE).toContain("what you make");

    const sources: SemanticScoutListing[] = [
      {
        id: "ai-software-rnd",
        title: "AI Software R&D Grant",
        funder: "Federal Innovation Fund",
        summary:
          "Non-dilutive funding for small businesses developing artificial intelligence software, workflow automation, and SaaS products.",
        awardCeiling: 75000,
        deadline: "2027-03-01",
        url: "https://example.org/ai-rnd",
        source: "Grants.gov",
        eligibility: ["for_profit"],
      },
      {
        id: "galaxy-growth",
        title: "Small Business Growth Grant",
        funder: "Galaxy Foundation",
        summary: "Unrestricted working capital for small business growth. Zero cost share.",
        awardCeiling: 3750,
        deadline: "2027-04-15",
        url: "https://example.org/galaxy",
        source: "AutoGrant curated directory",
        eligibility: ["for_profit"],
      },
      {
        id: "farm-irrigation",
        title: "Farm Irrigation Equipment Grant for Small Businesses",
        funder: "State Agriculture Office",
        summary: "Cost-share for agricultural irrigation and livestock fencing.",
        awardCeiling: 25000,
        deadline: "2027-02-01",
        url: "https://example.org/farm",
        source: "State registry",
        eligibility: ["for_profit"],
      },
    ];
    const matches = scoutMatchesFromListings(sources, {
      profile: { story: AI_STORY, industry: "Software", fundingPurpose: "Product development" },
      entityType: "LLC",
      lifecycleStage: "Established business",
      monthsInBusiness: 24,
      limit: 3,
    });

    expect(matches.map((match) => match.id)).toEqual(["ai-software-rnd", "galaxy-growth"]);
    expect(matches[0]?.fitReason).toMatch(/artificial intelligence|software|innovation/i);
    expect(formatScoutMatch(matches[0]!, 0)).toContain("$75,000");
    expect(formatScoutMatch(matches[0]!, 0)).toContain("Grant ID: ai-software-rnd");
    expect(formatScoutMatch(matches[1]!, 1)).toContain("$3,750");

    const farmFit = explainGrantFitForListing(
      {
        id: "farm-irrigation",
        title: "Farm Irrigation Equipment Grant for Small Businesses",
        summary: "Cost-share for agricultural irrigation and livestock fencing.",
      },
      {
        profile: { story: AI_STORY, industry: "Software" },
        entityType: "LLC",
        lifecycleStage: "Established business",
      },
    );
    expect(farmFit.verdict).toBe("NO_GO");
    expect(farmFit.reason).toMatch(/Incompatible Trade/);
  });
});
