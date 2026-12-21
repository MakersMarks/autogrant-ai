import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const serverFns = vi.hoisted(() => ({
  searchLiveGrants: vi.fn(async () => ({ grants: [], total: 0 })),
  searchSbirSolicitations: vi.fn(async () => ({ solicitations: [] })),
  getGrantDetail: vi.fn(),
  summarizeGrant: vi.fn(),
  auditGrantFit: vi.fn(),
  previewGrantRequirements: vi.fn(async () => ({
    grantId: "test-fixed-award-grant",
    readStatus: "read" as const,
    prompts: [
      {
        question: "Describe how you will use the grant funds.",
        maxWords: 500,
      },
    ],
    criteria: [{ criterion: "Need", weightPercent: 30 }],
    administrativeItems: [],
    notes: [],
  })),
  siteGrantRows: [] as unknown[],
  getMultiPoolRegistry: vi.fn(async (): Promise<{ pools: Record<string, UnifiedGrant[]> }> => ({
    pools: { State: [], Local: [], Corporate: [], Foundation: [] },
  })),
}));

vi.mock("@/integrations/supabase/client", () => {
  // The feed now prefilter in SQL, so the mock has to answer the whole chain
  // (select/eq/or/order/range) and resolve as a thenable like PostgREST does.
  const page = () => ({ data: serverFns.siteGrantRows, error: null });
  const chain: Record<string, unknown> = {};
  for (const method of ["select", "eq", "contains", "or", "gte", "order", "range"])
    chain[method] = () => chain;
  chain["then"] = (resolve: (value: unknown) => unknown) => Promise.resolve(page()).then(resolve);
  return { supabase: { from: vi.fn(() => chain) } };
});

vi.mock("@/lib/grants-gov/grants.functions", () => serverFns);

const fitSignalFn = vi.hoisted(() => vi.fn(async () => ({ ok: true, signals: [] as unknown[] })));
vi.mock("@/lib/grants/fit-feedback.functions", () => ({
  getGrantFitSignals: fitSignalFn,
}));

vi.mock("@/components/autogrant/SamRegistrationCheck", () => ({
  SamRegistrationCheck: () => null,
}));

// The 990 panel calls an auth-protected server function; its own behaviour is
// covered in funder-intel.test.ts, so the feed test only needs it to render.
vi.mock("@/components/autogrant/FunderIntelPanel", () => ({
  FunderIntelPanel: () => null,
}));

// The paste box imports a server function module; its own behaviour is covered
// in portal-questions-paste.test.tsx, so the feed test only needs it to render.
vi.mock("@/components/autogrant/PortalQuestionsPaste", () => ({
  PortalQuestionsPaste: () => null,
}));

vi.mock("@tanstack/react-start", () => ({
  useServerFn:
    (serverFn: (...args: unknown[]) => unknown) =>
    (...args: unknown[]) =>
      serverFn(...args),
}));

import { LiveGrantsFeed } from "@/components/autogrant/LiveGrantsFeed";
import { mapSiteGrantToUnified } from "@/lib/grants/site-grant-mapping";
import { HIDDEN_GRANTS_STORAGE_KEY } from "@/lib/grants/hidden";
import { SAVED_GRANTS_STORAGE_KEY } from "@/lib/grants/watchlist";
import { saveQuizAnswers, scopeQuizStorage } from "@/lib/quiz/storage";
import { createGrantIssueUrl } from "@/lib/grant-feedback";
import type { UnifiedGrant } from "@/lib/grants";

const fixedAwardGrant: UnifiedGrant = {
  id: "test-fixed-award-grant",
  directoryOnly: false,
  status: "open",
  grantTier: "Foundation",
  poolTier: "foundation",
  title: "Fixed Amount Test Grant",
  funderName: "Test Funder",
  funderType: "nonprofit",
  awardFloor: 2500,
  awardCeiling: 2500,
  deadline: "Monthly",
  isRolling: true,
  costSharingRequired: false,
  eligibleEntityTypes: ["for_profit"],
  demographicSetAsides: [],
  geographicScope: { level: "national" },
  applicationMethod: "online_portal",
  directApplyUrl: "https://example.org/apply",
  isFreeToApply: true,
  summaryText: "A fixed microgrant.",
  prerequisites: ["Complete the profile.", "Upload a budget."],
};

describe("Live grants feed effects", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    serverFns.auditGrantFit.mockReset();
    window.localStorage.clear();
    serverFns.siteGrantRows = [];
  });

  it("does not rerun searches or pool loading when async results update state", async () => {
    render(
      <LiveGrantsFeed
        signedIn
        drafting={false}
        onDraft={() => {}}
        profile={{
          projectName: "Example business",
          sector: "BC",
          industry: "Manufacturing",
          lifecycleStage: "Established Business",
          fundingPurpose: "Equipment",
          fundingGoal: "25000",
          location: "Des Moines, Iowa",
          entityType: "LLC / Corporation",
          demographics: [],
        }}
      />,
    );

    await waitFor(() => {
      expect(serverFns.searchLiveGrants).toHaveBeenCalledTimes(1);
      expect(serverFns.getMultiPoolRegistry).toHaveBeenCalledTimes(1);
    });
    expect(serverFns.searchLiveGrants).toHaveBeenCalledWith({
      data: expect.objectContaining({ includeFederal: true }),
    });
  });

  it("shows a combined sector choice for a tech profile instead of falling back", async () => {
    render(
      <LiveGrantsFeed
        signedIn
        drafting={false}
        onDraft={() => {}}
        profile={{
          projectName: "Software studio",
          sector: "BC",
          industry: "Software",
          lifecycleStage: "Established Business",
          fundingPurpose: "Working capital",
          fundingGoal: "25000",
          location: "Des Moines, Iowa",
          entityType: "LLC / Corporation",
          demographics: [],
        }}
      />,
    );

    const sector = (await screen.findByLabelText("Sector")) as HTMLSelectElement;
    await waitFor(() => expect(sector.value).toBe("BC|ST"));
    expect(
      within(sector).getByRole("option", {
        name: "Business and Commerce + Science & Technology (SBIR/STTR)",
      }),
    ).toBeTruthy();

    fireEvent.change(sector, { target: { value: "BC" } });
    expect(sector.value).toBe("BC");
  });

  it("drops a neutral-titled federal loan from the live results", async () => {
    serverFns.searchLiveGrants.mockResolvedValueOnce({
      total: 1,
      grants: [
        {
          id: "fed-rmap",
          number: "USDA-RMAP-1",
          title: "Rural Microentrepreneur Assistance Program",
          agency: "USDA",
          openDate: "",
          closeDate: "",
          daysLeft: 30,
          awardCeiling: 50_000,
          awardFloor: 0,
          numberOfAwards: 1,
          eligibility: ["small_business"],
          categories: [],
          url: "https://example.gov/rmap",
          grantTier: "Federal",
          geographicRestriction: "national",
          costSharePercentage: 0,
          prerequisites: [],
          description: "The program provides loans and loan guarantees to rural microenterprises.",
          eligibilityNotes: "",
        },
      ],
    } as never);

    render(
      <LiveGrantsFeed
        signedIn
        drafting={false}
        onDraft={() => {}}
        profile={{
          projectName: "Example business",
          sector: "BC",
          industry: "Manufacturing",
          lifecycleStage: "Established Business",
          fundingPurpose: "Equipment",
          fundingGoal: "25000",
          location: "Des Moines, Iowa",
          entityType: "LLC / Corporation",
          demographics: [],
        }}
      />,
    );

    await waitFor(() => expect(serverFns.searchLiveGrants).toHaveBeenCalled());
    expect(
      screen.queryByText("Rural Microentrepreneur Assistance Program"),
    ).not.toBeInTheDocument();
  });

  it("drops a neutral-titled guarantee program from the live results", async () => {
    serverFns.searchLiveGrants.mockResolvedValueOnce({
      total: 1,
      grants: [
        {
          id: "fed-guarantee",
          number: "SBA-GUARANTEE-1",
          title: "Small Business Guarantee Program",
          agency: "SBA",
          openDate: "",
          closeDate: "",
          daysLeft: 30,
          awardCeiling: 50_000,
          awardFloor: 0,
          numberOfAwards: 1,
          eligibility: ["small_business"],
          categories: [],
          url: "https://example.gov/guarantee",
          grantTier: "Federal",
          geographicRestriction: "national",
          costSharePercentage: 0,
          prerequisites: [],
          description: "The program provides guarantees to participating lenders.",
          eligibilityNotes: "",
        },
      ],
    } as never);

    render(
      <LiveGrantsFeed
        signedIn
        drafting={false}
        onDraft={() => {}}
        profile={{
          projectName: "Example business",
          sector: "BC",
          industry: "Manufacturing",
          lifecycleStage: "Established Business",
          fundingPurpose: "Equipment",
          fundingGoal: "25000",
          location: "Des Moines, Iowa",
          entityType: "LLC / Corporation",
          demographics: [],
        }}
      />,
    );

    await waitFor(() => expect(serverFns.searchLiveGrants).toHaveBeenCalled());
    expect(screen.queryByText("Small Business Guarantee Program")).not.toBeInTheDocument();
  });

  it("adds saved founder demographics to discovery keywords", async () => {
    render(
      <LiveGrantsFeed
        signedIn
        drafting={false}
        onDraft={() => {}}
        profile={{
          projectName: "Example business",
          sector: "BC",
          industry: "AI and GovTech",
          lifecycleStage: "Established Business",
          fundingPurpose: "Product development",
          fundingGoal: "25000",
          location: "Des Moines, Iowa",
          entityType: "LLC / Corporation",
          demographics: ["black_owned"],
        }}
      />,
    );

    await waitFor(() => {
      expect(serverFns.searchLiveGrants).toHaveBeenCalledWith({
        data: expect.objectContaining({
          keywords: expect.arrayContaining([
            "black-owned small business grants",
            "minority business grants",
            "sbir",
          ]),
        }),
      });
    });
    const searchSignals = await screen.findByText(/Search signals from your profile/);
    expect(searchSignals.closest("details")).not.toHaveAttribute("open");
  });

  it("keeps portal directories distinct from confirmed open opportunities", () => {
    const mapped = mapSiteGrantToUnified({
      id: "program-directory",
      title: "Funder Directory",
      pool_tier: "state_territory",
      grant_tier: "State",
      funder_name: "Example Funder",
      funder_type: "government",
      award_floor: 0,
      award_ceiling: 0,
      min_months_in_business: 0,
      eligible_states: ["ALL"],
      application_time_minutes: null,
      deadline: "Check Current Cycle",
      open_date: null,
      close_date: null,
      is_rolling: false,
      cost_sharing_required: false,
      cost_sharing_percentage: null,
      eligible_entity_types: ["for_profit"],
      demographic_set_asides: [],
      geographic_restriction: "national",
      geographic_scope: null,
      application_method: "online_portal",
      direct_apply_url: "https://example.org/programs",
      official_application_url: "https://example.org/programs",
      portal_url: "https://example.org/programs",
      source_solicitation_url: null,
      is_free_to_apply: true,
      directory_only: true,
      summary_text: "Browse the current programs.",
      prerequisites: [],
      status: "open",
    });

    expect(mapped).toMatchObject({ status: "unknown", directoryOnly: true });
  });

  it("never renders a repayable Iowa program from the shared site-grants table", async () => {
    const baseRow = {
      pool_tier: "state_territory" as const,
      grant_tier: "State" as const,
      funder_name: "Iowa Economic Development Authority (IEDA)",
      funder_type: "government" as const,
      award_floor: 5_000,
      award_ceiling: 50_000,
      min_months_in_business: 0,
      eligible_states: ["IA"],
      application_time_minutes: 60,
      deadline: "Rolling",
      open_date: null,
      close_date: null,
      is_rolling: true,
      cost_sharing_required: false,
      cost_sharing_percentage: null,
      eligible_entity_types: ["for_profit"],
      demographic_set_asides: ["woman_owned", "minority_owned"],
      geographic_restriction: "state",
      geographic_scope: { level: "state_specific", allowedStates: ["IA"] },
      application_method: "online_portal",
      direct_apply_url: "https://example.org/tsb",
      official_application_url: "https://example.org/tsb",
      portal_url: "https://example.org/tsb",
      source_solicitation_url: null,
      is_free_to_apply: true,
      summary_text: "Loans and loan guarantees for women- and minority-owned businesses.",
      prerequisites: [],
      status: "open" as const,
    };
    serverFns.siteGrantRows = [
      {
        ...baseRow,
        id: "ia-ieda-targeted-small-business",
        title: "Iowa Targeted Small Business (TSB) Sole Source & Financing Program",
        directory_only: false,
      },
      {
        ...baseRow,
        id: "iowagrants-iowa-energy-saving-loans",
        title: "Iowa Energy Saving Loans",
        directory_only: false,
      },
      {
        ...baseRow,
        id: "cedar-rapids-program-directory",
        title: "Cedar Rapids Program Directory",
        summary_text: "A directory of Cedar Rapids business programs.",
        demographic_set_asides: [],
        award_floor: 0,
        award_ceiling: 0,
        directory_only: true,
        status: "closed",
      },
    ];

    render(
      <LiveGrantsFeed
        signedIn
        drafting={false}
        onDraft={() => {}}
        profile={{
          projectName: "Nimba Gold Recovery",
          sector: "BC",
          industry: "Gold mining",
          lifecycleStage: "Established Business",
          fundingPurpose: "Equipment",
          fundingGoal: "2500000",
          location: "Cedar Rapids, IA",
          entityType: "LLC / Corporation",
          demographics: ["woman_owned", "minority_owned"],
        }}
      />,
    );

    await waitFor(() =>
      expect(screen.queryByText(/Loading live grant sources/)).not.toBeInTheDocument(),
    );
    expect(screen.queryByText(/Resource directories/)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Iowa Targeted Small Business \(TSB\) Sole Source/),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Iowa Energy Saving Loans")).not.toBeInTheDocument();
  });

  it("keeps a resource directory out of the feed and out of drafts", async () => {
    serverFns.siteGrantRows = [
      {
        id: "program-directory",
        title: "Funder Directory",
        pool_tier: "state_territory",
        grant_tier: "State",
        funder_name: "Example Funder",
        funder_type: "government",
        award_floor: 0,
        award_ceiling: 0,
        min_months_in_business: 0,
        eligible_states: ["ALL"],
        application_time_minutes: null,
        deadline: "Check Current Cycle",
        open_date: null,
        close_date: null,
        is_rolling: false,
        cost_sharing_required: false,
        cost_sharing_percentage: null,
        eligible_entity_types: ["for_profit"],
        demographic_set_asides: [],
        geographic_restriction: "national",
        geographic_scope: null,
        application_method: "online_portal",
        direct_apply_url: "https://example.org/programs",
        official_application_url: "https://example.org/programs",
        portal_url: "https://example.org/programs",
        source_solicitation_url: null,
        is_free_to_apply: true,
        directory_only: true,
        summary_text: "Browse the current programs.",
        prerequisites: ["Be a for-profit business.", "Provide a use-of-funds budget."],
        status: "closed",
      },
    ];

    render(
      <LiveGrantsFeed
        signedIn
        drafting={false}
        onDraft={() => {}}
        profile={{
          projectName: "Example business",
          sector: "BC",
          industry: "Manufacturing",
          lifecycleStage: "Established Business",
          fundingPurpose: "Equipment",
          fundingGoal: "25000",
          location: "Des Moines, Iowa",
          entityType: "LLC / Corporation",
          demographics: [],
        }}
      />,
    );

    await waitFor(() =>
      expect(screen.queryByText(/Loading live grant sources/)).not.toBeInTheDocument(),
    );
    expect(screen.queryByText(/Resource directories/)).not.toBeInTheDocument();
    expect(screen.queryByText("Funder Directory")).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText("Program directory: Funder Directory", { selector: "article" }),
    ).not.toBeInTheDocument();
  });

  it("keeps a future-cycle program out of the live feed until it opens", async () => {
    serverFns.getMultiPoolRegistry.mockResolvedValueOnce({
      pools: {
        State: [],
        Local: [],
        Corporate: [],
        Foundation: [
          {
            ...fixedAwardGrant,
            id: "future-watchlist-grant",
            title: "Future Cycle Test Grant",
            status: "open",
            openDate: "2099-01-15",
            closeDate: "2099-02-15",
            deadline: "2099-02-15",
            isRolling: false,
            awardFloor: 20000,
            awardCeiling: 20000,
          },
        ],
      },
    });

    render(
      <LiveGrantsFeed
        signedIn
        drafting={false}
        onDraft={() => {}}
        profile={{
          projectName: "Example business",
          sector: "BC",
          industry: "Manufacturing",
          lifecycleStage: "Established Business",
          fundingPurpose: "Equipment",
          fundingGoal: "25000",
          location: "Des Moines, Iowa",
          entityType: "LLC / Corporation",
          demographics: [],
        }}
      />,
    );

    await waitFor(() =>
      expect(screen.queryByText(/Loading live grant sources/)).not.toBeInTheDocument(),
    );
    expect(screen.queryByText(/Watchlist and future cycles/)).not.toBeInTheDocument();
    expect(screen.queryByText("Future Cycle Test Grant")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Notify me when open" })).not.toBeInTheDocument();
  });

  it("hides a cost-share grant until the founder says they can match", async () => {
    serverFns.getMultiPoolRegistry.mockResolvedValueOnce({
      pools: {
        State: [],
        Local: [],
        Corporate: [],
        Foundation: [
          {
            ...fixedAwardGrant,
            id: "cost-share-hidden-grant",
            title: "Cost Share Hidden Grant",
            costSharingRequired: true,
            costSharingPercentage: 20,
          },
        ],
      },
    });

    render(
      <LiveGrantsFeed
        signedIn
        drafting={false}
        onDraft={() => {}}
        profile={{
          projectName: "Example business",
          sector: "BC",
          industry: "Manufacturing",
          lifecycleStage: "Pre-Launch",
          fundingPurpose: "Equipment",
          fundingGoal: "25000",
          location: "Des Moines, Iowa",
          entityType: "LLC / Corporation",
          demographics: [],
        }}
      />,
    );

    await waitFor(() =>
      expect(screen.queryByText(/Loading live grant sources/)).not.toBeInTheDocument(),
    );
    expect(screen.queryByText("Cost Share Hidden Grant")).not.toBeInTheDocument();
  });

  it("shows the verdict, cost share, effort, and requirement preview on an open card", async () => {
    scopeQuizStorage("cost-share-user");
    saveQuizAnswers({ c_cost_share: true });
    serverFns.getMultiPoolRegistry.mockResolvedValueOnce({
      pools: {
        State: [],
        Local: [],
        Corporate: [],
        Foundation: [
          {
            ...fixedAwardGrant,
            id: "cost-share-preview-grant",
            title: "Cost Share Preview Grant",
            costSharingRequired: true,
            costSharingPercentage: 20,
            awardFloor: 15000,
            awardCeiling: 15000,
            deadline: "Monthly",
            isRolling: true,
          },
        ],
      },
    });

    render(
      <LiveGrantsFeed
        signedIn
        drafting={false}
        onDraft={() => {}}
        profile={{
          projectName: "Example business",
          sector: "BC",
          industry: "Manufacturing",
          lifecycleStage: "Established Business",
          fundingPurpose: "Equipment",
          fundingGoal: "25000",
          location: "Des Moines, Iowa",
          entityType: "LLC / Corporation",
          demographics: [],
        }}
      />,
    );

    expect(await screen.findByText("Cost Share Preview Grant")).toBeInTheDocument();
    expect(screen.getByText(/Active open grants \(\d+\)/)).toBeInTheDocument();
    expect(screen.getByText(/Caution — cost share required/)).toBeInTheDocument();
    expect(screen.getAllByText(/about \$3,000 on a \$15,000 award/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Standard grant — full narrative and budget/).length).toBeGreaterThan(
      0,
    );
    fireEvent.click(screen.getAllByRole("button", { name: "Inspect application requirements" })[0]!);
    expect(await screen.findByText(/Describe how you will use the grant funds/)).toBeInTheDocument();
    expect(screen.getByText(/Limit: 500 words/)).toBeInTheDocument();
    expect(screen.getByText(/Need — 30%/)).toBeInTheDocument();
    expect(serverFns.previewGrantRequirements).toHaveBeenCalled();
  });

  it("shows exact fixed awards and in-app requirements on an open catalog card", async () => {
    serverFns.getMultiPoolRegistry.mockResolvedValueOnce({
      pools: { State: [], Local: [], Corporate: [], Foundation: [fixedAwardGrant] },
    });

    render(
      <LiveGrantsFeed
        signedIn
        drafting={false}
        onDraft={() => {}}
        profile={{
          projectName: "Example business",
          sector: "BC",
          industry: "Manufacturing",
          lifecycleStage: "Established Business",
          fundingPurpose: "Equipment",
          fundingGoal: "25000",
          location: "Des Moines, Iowa",
          entityType: "LLC / Corporation",
          demographics: [],
        }}
      />,
    );

    expect(await screen.findByText("Fixed Amount Test Grant")).toBeInTheDocument();
    expect(screen.getAllByText("$2,500").length).toBeGreaterThan(0);
    expect(screen.queryByText("Up to $2,500")).not.toBeInTheDocument();
    expect(screen.getAllByText("What they require:").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Complete the profile.").length).toBeGreaterThan(0);
    // The card's single next step is starting the proposal, not guessing which of
    // save / draft / track applies.
    expect(screen.getAllByRole("button", { name: "Start proposal" })[0]).toBeEnabled();
    expect(screen.getAllByText(/Match evidence:|Verify before applying:/).length).toBeGreaterThan(
      0,
    );
    // A card names the documents still to add and how the owner gets them.
    expect(
      screen.getAllByText(/You are \d documents? away|documents to add/).length,
    ).toBeGreaterThan(0);
  });

  it("hides a grant whose notice audit says a cost share is required", async () => {
    serverFns.getMultiPoolRegistry.mockResolvedValueOnce({
      pools: {
        State: [],
        Local: [],
        Corporate: [],
        Foundation: [
          {
            ...fixedAwardGrant,
            id: "notice-cost-share-grant",
            title: "Notice Cost Share Grant",
          },
        ],
      },
    });
    serverFns.auditGrantFit.mockImplementation(async ({ data }: { data: { id: string } }) =>
      data.id === "notice-cost-share-grant"
        ? {
            costSharing: false,
            playbook: {
              noticeRead: true,
              documents: 0,
              uploads: 0,
              steps: 0,
              constraints: ["cost share"],
            },
            playbookEvaluation: {
              blockers: [],
              cautions: ["Cost share is required by the notice. Confirm the match before you write."],
              missingUploads: [],
            },
          }
        : undefined,
    );

    render(
      <LiveGrantsFeed
        signedIn
        drafting={false}
        onDraft={() => {}}
        profile={{
          projectName: "Example business",
          sector: "BC",
          industry: "Manufacturing",
          lifecycleStage: "Pre-Launch",
          fundingPurpose: "Equipment",
          fundingGoal: "25000",
          location: "Des Moines, Iowa",
          entityType: "LLC / Corporation",
          demographics: [],
        }}
      />,
    );

    await waitFor(() =>
      expect(serverFns.auditGrantFit).toHaveBeenCalledWith({
        data: { id: "notice-cost-share-grant", title: "Notice Cost Share Grant" },
      }),
    );
    await waitFor(() =>
      expect(screen.queryByText("Notice Cost Share Grant")).not.toBeInTheDocument(),
    );
  });

  it("hides a grant whose notice audit says the founder is not eligible", async () => {
    serverFns.getMultiPoolRegistry.mockResolvedValueOnce({
      pools: {
        State: [],
        Local: [],
        Corporate: [],
        Foundation: [
          {
            ...fixedAwardGrant,
            id: "notice-blocked-grant",
            title: "Notice Blocked Grant",
            summaryText: "A grant for an existing operating business.",
          },
        ],
      },
    });
    serverFns.auditGrantFit.mockImplementation(async ({ data }: { data: { id: string } }) =>
      data.id === "notice-blocked-grant"
        ? {
            playbookEvaluation: {
              blockers: [
                "This grant requires an existing operating business. Your profile is pre-launch.",
              ],
              cautions: [],
              missingUploads: [],
            },
          }
        : undefined,
    );

    render(
      <LiveGrantsFeed
        signedIn
        drafting={false}
        onDraft={() => {}}
        profile={{
          projectName: "Example business",
          sector: "BC",
          industry: "Manufacturing",
          lifecycleStage: "Established Business",
          fundingPurpose: "Equipment",
          fundingGoal: "25000",
          location: "Des Moines, Iowa",
          entityType: "LLC / Corporation",
          demographics: [],
        }}
      />,
    );

    await waitFor(() =>
      expect(serverFns.auditGrantFit).toHaveBeenCalledWith({
        data: { id: "notice-blocked-grant", title: "Notice Blocked Grant" },
      }),
    );
    await waitFor(() =>
      expect(screen.queryByText("Notice Blocked Grant")).not.toBeInTheDocument(),
    );
  });

  it("tells the founder which one document is missing on a visible card", async () => {
    serverFns.getMultiPoolRegistry.mockResolvedValueOnce({
      pools: {
        State: [],
        Local: [],
        Corporate: [],
        Foundation: [
          {
            ...fixedAwardGrant,
            id: "one-document-grant",
            title: "One Document Grant",
            requiredDocuments: ["w9"],
          },
        ],
      },
    });

    render(
      <LiveGrantsFeed
        signedIn
        drafting={false}
        onDraft={() => {}}
        profile={{
          projectName: "Example business",
          sector: "BC",
          industry: "Manufacturing",
          lifecycleStage: "Established Business",
          fundingPurpose: "Equipment",
          fundingGoal: "25000",
          location: "Des Moines, Iowa",
          entityType: "LLC / Corporation",
          demographics: [],
        }}
      />,
    );

    expect(await screen.findByText("One Document Grant")).toBeInTheDocument();
    expect(
      screen.getByText(/You are 1 document away from a complete application: W-9/),
    ).toBeInTheDocument();
  });

  it("hides a dismissed grant and restores it from hidden matches", async () => {
    serverFns.getMultiPoolRegistry.mockResolvedValueOnce({
      pools: { State: [], Local: [], Corporate: [], Foundation: [fixedAwardGrant] },
    });

    render(
      <LiveGrantsFeed
        signedIn
        drafting={false}
        onDraft={() => {}}
        profile={{
          projectName: "Example business",
          sector: "BC",
          industry: "Manufacturing",
          lifecycleStage: "Established Business",
          fundingPurpose: "Equipment",
          fundingGoal: "25000",
          location: "Des Moines, Iowa",
          entityType: "LLC / Corporation",
          demographics: [],
        }}
      />,
    );

    expect(await screen.findByText("Fixed Amount Test Grant")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Hide Fixed Amount Test Grant — not a fit" }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Hide Fixed Amount Test Grant — not a fit" }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByText("Hidden from matches (1)")).toBeInTheDocument();
    expect(screen.getByText(/Not a fit ·/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Restore Fixed Amount Test Grant" }));
    expect(
      await screen.findByRole("button", { name: "Hide Fixed Amount Test Grant — not a fit" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Hidden from matches (1)")).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Hide Fixed Amount Test Grant — applied elsewhere" }),
    );
    await waitFor(() => expect(screen.getByText("Hidden from matches (1)")).toBeInTheDocument());
    expect(screen.getByText(/Applied elsewhere ·/)).toBeInTheDocument();
  });

  it("hides a grant already applied to in the tracker without hiding others", async () => {
    const appliedGrant = {
      ...fixedAwardGrant,
      id: "test-applied-grant",
      title: "Applied Test Grant",
    };
    const visibleGrant = {
      ...fixedAwardGrant,
      id: "test-visible-grant",
      title: "Visible Test Grant",
    };
    window.localStorage.setItem(
      HIDDEN_GRANTS_STORAGE_KEY,
      JSON.stringify([
        {
          id: "test-applied-grant",
          title: "Applied Test Grant",
          reason: "not_a_fit",
          at: "2026-11-02T00:00:00.000Z",
        },
      ]),
    );
    serverFns.getMultiPoolRegistry.mockResolvedValueOnce({
      pools: { State: [], Local: [], Corporate: [], Foundation: [appliedGrant, visibleGrant] },
    });

    render(
      <LiveGrantsFeed
        signedIn
        drafting={false}
        onDraft={() => {}}
        appliedGrants={[
          {
            id: "test-applied-grant",
            title: "Applied Test Grant",
            at: "2026-11-01T00:00:00.000Z",
          },
        ]}
        profile={{
          projectName: "Example business",
          sector: "BC",
          industry: "Manufacturing",
          lifecycleStage: "Established Business",
          fundingPurpose: "Equipment",
          fundingGoal: "25000",
          location: "Des Moines, Iowa",
          entityType: "LLC / Corporation",
          demographics: [],
        }}
      />,
    );

    expect(await screen.findByText("Visible Test Grant")).toBeInTheDocument();
    expect(screen.getByText("Hidden from matches (1)")).toBeInTheDocument();
    expect(screen.getByText("Already applied (from your tracker)")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Hide Applied Test Grant — not a fit" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Restore Applied Test Grant" }),
    ).not.toBeInTheDocument();
  });

  it("adds a grant to the deadline calendar without adding a saved list to the grants page", async () => {
    serverFns.getMultiPoolRegistry.mockResolvedValueOnce({
      pools: { State: [], Local: [], Corporate: [], Foundation: [fixedAwardGrant] },
    });

    render(
      <LiveGrantsFeed
        signedIn
        drafting={false}
        onDraft={() => {}}
        profile={{
          projectName: "Example business",
          sector: "BC",
          industry: "Manufacturing",
          lifecycleStage: "Established Business",
          fundingPurpose: "Equipment",
          fundingGoal: "25000",
          location: "Des Moines, Iowa",
          entityType: "LLC / Corporation",
          demographics: [],
        }}
      />,
    );

    expect(await screen.findByText("Fixed Amount Test Grant")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show saved only" })).not.toBeInTheDocument();
    expect(screen.queryByText(/saved opportunit/iu)).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Add Fixed Amount Test Grant to your deadline calendar",
      }),
    );

    expect(
      screen.getByRole("button", {
        name: "Remove Fixed Amount Test Grant from your deadline calendar",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show saved only" })).not.toBeInTheDocument();

    const stored = JSON.parse(
      window.localStorage.getItem(SAVED_GRANTS_STORAGE_KEY) ?? "[]",
    ) as Array<{ id: string; title: string }>;
    expect(stored).toHaveLength(1);
    expect(stored[0]?.id).toBe("test-fixed-award-grant");
    expect(stored[0]?.title).toBe("Fixed Amount Test Grant");
  });

  it("prefills a GitHub issue with public grant listing details", () => {
    const issueUrl = new URL(
      createGrantIssueUrl({
        id: "sample-grant",
        title: "Sample Grant & Awards",
        sourceUrl: "https://example.org/apply",
      }),
    );

    expect(issueUrl.origin + issueUrl.pathname).toBe(
      "https://github.com/MakersMarks/autogrant-ai/issues/new",
    );
    expect(issueUrl.searchParams.get("title")).toBe("Grant listing issue: Sample Grant & Awards");
    expect(issueUrl.searchParams.get("body")).toContain("Grant ID: sample-grant");
    expect(issueUrl.searchParams.get("body")).toContain("https://example.org/apply");
  });

  it("asks why a grant was not a fit and stores the reason", async () => {
    serverFns.getMultiPoolRegistry.mockResolvedValueOnce({
      pools: { State: [], Local: [], Corporate: [], Foundation: [fixedAwardGrant] },
    });

    render(
      <LiveGrantsFeed
        signedIn
        drafting={false}
        onDraft={() => {}}
        profile={{
          projectName: "Example business",
          sector: "BC",
          industry: "Manufacturing",
          lifecycleStage: "Established Business",
          fundingPurpose: "Equipment",
          fundingGoal: "25000",
          location: "Des Moines, Iowa",
          entityType: "LLC / Corporation",
          demographics: [],
        }}
      />,
    );

    expect(await screen.findByText("Fixed Amount Test Grant")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Hide Fixed Amount Test Grant — not a fit" }),
    );
    expect(
      screen.getByRole("region", { name: "Why this grant was not a fit" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Not my type of work" }));
    expect(
      screen.queryByRole("region", { name: "Why this grant was not a fit" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/Not a fit · Not my type of work/)).toBeInTheDocument();
    const stored = JSON.parse(
      window.localStorage.getItem(HIDDEN_GRANTS_STORAGE_KEY) ?? "[]",
    ) as Array<{ id: string; feedback?: string }>;
    expect(stored[0]?.id).toBe("test-fixed-award-grant");
    expect(stored[0]?.feedback).toBe("trade");
  });

  it("narrows pool cards with every visible filter", async () => {
    serverFns.getMultiPoolRegistry.mockResolvedValueOnce({
      pools: { State: [], Local: [], Corporate: [], Foundation: [fixedAwardGrant] },
    });

    render(
      <LiveGrantsFeed
        signedIn
        drafting={false}
        onDraft={() => {}}
        profile={{
          projectName: "Example business",
          sector: "BC",
          industry: "Manufacturing",
          lifecycleStage: "Established Business",
          fundingPurpose: "Equipment",
          fundingGoal: "25000",
          location: "Des Moines, Iowa",
          entityType: "LLC / Corporation",
          demographics: [],
        }}
      />,
    );

    expect(await screen.findByText("Fixed Amount Test Grant")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search grants"), { target: { value: "Grant" } });
    expect(await screen.findByText("Fixed Amount Test Grant")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search grants"), { target: { value: "zzzz" } });
    await waitFor(() =>
      expect(screen.queryByText("Fixed Amount Test Grant")).not.toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    fireEvent.change(screen.getByLabelText("Sector"), { target: { value: "HL" } });
    expect(await screen.findByText("No grants match these filters")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Sector"), { target: { value: "BC" } });
    expect(await screen.findByText("Fixed Amount Test Grant")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Eligibility"), {
      target: { value: "12|13|99|25" },
    });
    await waitFor(() =>
      expect(screen.queryByText("Fixed Amount Test Grant")).not.toBeInTheDocument(),
    );

    fireEvent.change(screen.getByLabelText("Eligibility"), {
      target: { value: "23|22|99|25" },
    });
    expect(await screen.findByText("Fixed Amount Test Grant")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Under $25k" }));
    expect(screen.getByText("Fixed Amount Test Grant")).toBeInTheDocument();
  });
});
