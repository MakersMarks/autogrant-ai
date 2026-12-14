import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const serverFns = vi.hoisted(() => ({
  analyzeGrantRequirements: vi.fn(),
  checkDraftReadiness: vi.fn(),
  draftDocumentStep: vi.fn(),
  generateGrantDocument: vi.fn(),
  generateExecutiveSummary: vi.fn(),
  loadGrantNoticeText: vi.fn(),
  loadGrantRequirements: vi.fn(),
  saveProposalDraft: vi.fn(),
  lookupFunderHistory: vi.fn(),
  lookupCensusNeedServer: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({
  useServerFn:
    (serverFn: (...args: unknown[]) => unknown) =>
    (...args: unknown[]) =>
      serverFn(...args),
}));

vi.mock("@/lib/ai/ai.functions", () => serverFns);

vi.mock("@/lib/grants-gov/grants.functions", () => ({
  summarizeGrantListing: vi.fn(),
}));

vi.mock("@/lib/grants/funder-history.functions", () => ({
  lookupFunderHistory: serverFns.lookupFunderHistory,
}));

vi.mock("@/lib/grants/census-need.functions", () => ({
  lookupCensusNeedServer: serverFns.lookupCensusNeedServer,
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() },
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: vi.fn(async () => ({ data: { user: null }, error: null })) },
    storage: { from: vi.fn() },
  },
}));

vi.mock("@/components/autogrant/BudgetBuilder", () => ({
  BudgetBuilder: () => null,
}));

vi.mock("@/lib/lovable-error-reporting", () => ({ trackLovableEvent: vi.fn() }));
vi.mock("@/lib/analytics/tracker", () => ({ trackEvent: vi.fn() }));

import { ProposalStudio } from "@/components/autogrant/ProposalStudio";
import { toast } from "sonner";
import type { Grant } from "@/lib/grants";

const grant: Grant = {
  id: "test-grant",
  title: "Community Small Business Grant",
  funder: "Example Foundation",
  amount: "$25,000",
  fit: "Strong",
  tier: "[Foundation]",
  categoryCode: "BC",
  eligibilityReason: "For-profit small businesses in Iowa.",
  deadline: "2027-03-01",
  summaryText: "A non-dilutive grant for small businesses.",
  officialUrl: "https://example.org/program",
};

const noticeBom = {
  grantId: grant.id,
  grantTitle: grant.title,
  guidelinesUrl: "https://example.org/program",
  extractionStatus: "partial" as const,
  formatting: { submissionMedium: "pdf_upload" as const },
  aiDraftableDocuments: [
    {
      documentType: "statement_of_need" as const,
      requiredHeadings: [
        "Community & Market Need",
        "Target Population & Local Geography",
        "Evidence & Data",
        "Consequences of Inaction",
      ],
      evidenceQuote: "Submit a statement of need with these four sections.",
    },
    {
      documentType: "project_narrative" as const,
      requiredHeadings: ["Statement of Need", "Approach"],
      evidenceQuote: "Submit a project narrative covering the need and approach.",
    },
  ],
  userRequiredEvidence: [],
  coverage: {
    documents: 1,
    characters: 4_200,
    sections: 8,
    chunks: 1,
    aiChunks: 1,
    fullyRead: true,
    truncatedCharacters: 0,
    notes: [],
  },
};

const body = (label: string) =>
  Array.from({ length: 40 }, (_, index) => `${label}${index}`).join(" ");

/** The studio will not draft until Stark has the pass/fail legal answer. */
const seedLegalFact = () => {
  window.localStorage.setItem(
    "autogrant:draft-proof-notes",
    JSON.stringify({
      "test-grant": ["Legal status and EIN: Iowa LLC, registered May 2026"],
    }),
  );
};

describe("Proposal studio document selection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    serverFns.analyzeGrantRequirements.mockResolvedValue(noticeBom);
    // The pre-draft audit is advice only; these tests are about document selection.
    serverFns.checkDraftReadiness.mockResolvedValue({ ready: true, warnings: [] });
    serverFns.loadGrantRequirements.mockResolvedValue(null);
    serverFns.loadGrantNoticeText.mockResolvedValue(null);
    // The studio now asks for one section per call; finishing on the first call
    // keeps these tests about document selection rather than pacing.
    serverFns.draftDocumentStep.mockImplementation(async ({ data }: { data: { type: string } }) => {
      const requirements = noticeBom.aiDraftableDocuments;
      const document =
        data.type === "statement_of_need"
          ? requirements[0]!
          : (requirements[1] ?? requirements[0]!);
      const sections = document.requiredHeadings.map((title) => ({ title, body: body(title) }));
      return {
        done: true,
        total: sections.length,
        drafted: sections,
        applicationId: "app-1",
        fileName: data.type === "statement_of_need" ? "Statement of Need" : "Project Narrative",
      };
    });
    serverFns.saveProposalDraft.mockResolvedValue({ applicationId: "app-1" });
    serverFns.lookupFunderHistory.mockResolvedValue({
      status: "ok",
      grants: [
        {
          funder: "Example Foundation",
          recipient: "Iowa Makers LLC",
          amountUsd: 50_000,
          year: "2024",
          purpose: "Equipment for a maker space",
        },
      ],
      totalMatched: 1,
      checkedOn: "2026-12-11",
      source: "irs_990pf",
      funderName: "Example Foundation",
    });
  });

  it("opens at the step the application path sends it to", async () => {
    render(
      <ProposalStudio
        grant={grant}
        voiceCalibrated
        initialView="summary"
        onClose={() => {}}
        onSaved={() => {}}
      />,
    );

    expect(await screen.findByText("Executive summary comes last")).toBeInTheDocument();
    await waitFor(() => expect(serverFns.loadGrantRequirements).toHaveBeenCalled());
  });

  it("shows a grant summary and the official page for every grant", async () => {
    render(<ProposalStudio grant={grant} voiceCalibrated onClose={() => {}} onSaved={() => {}} />);

    expect(
      await screen.findByRole("button", { name: "Summarize this grant" }),
    ).toBeInTheDocument();
    expect(screen.getByText("What the listing says")).toBeInTheDocument();
    expect(screen.getByText("$25,000")).toBeInTheDocument();

    const links = screen.getAllByRole("link", { name: "Open the funder's official page" });
    expect(links.length).toBeGreaterThanOrEqual(2);
    expect(links[0]).toHaveAttribute("href", "https://example.org/program");

    fireEvent.click(screen.getByRole("button", { name: "Grant summary" }));
    expect(screen.getByRole("button", { name: "Summarize this grant" })).toBeInTheDocument();
  });

  it("loads public funder history automatically without applicant links or forms", async () => {
    render(<ProposalStudio grant={grant} voiceCalibrated onClose={() => {}} onSaved={() => {}} />);
    await waitFor(() => expect(serverFns.loadGrantRequirements).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: "Funder History" }));
    await waitFor(() => expect(serverFns.lookupFunderHistory).toHaveBeenCalled());

    expect(
      await screen.findByText("Grant history from IRS Form 990-PF filings"),
    ).toBeInTheDocument();
    expect(screen.getByText("Iowa Makers LLC")).toBeInTheDocument();
    expect(screen.queryByText("Candid Foundation Directory")).toBeNull();
    expect(screen.queryByLabelText(/I checked Candid/)).toBeNull();
  });

  it("explains why a corporate program has no 990-PF history", async () => {
    serverFns.lookupFunderHistory.mockResolvedValue({
      status: "not_applicable",
      reason:
        "This is a corporate program, not a private foundation. Companies do not file IRS Form 990-PF private-foundation returns, so there is no 990-PF grant list to show. This is a legal difference, not a failed search. Check the company's own program page for past winners.",
    });
    render(
      <ProposalStudio
        grant={{ ...grant, tier: "[Corporate]" }}
        voiceCalibrated
        onClose={() => {}}
        onSaved={() => {}}
      />,
    );
    await waitFor(() => expect(serverFns.loadGrantRequirements).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: "Funder History" }));

    expect(await screen.findByText("No 990-PF grant list for this funder")).toBeInTheDocument();
    expect(screen.getByText(/corporate program/)).toBeInTheDocument();
    expect(serverFns.lookupFunderHistory).toHaveBeenCalledWith({
      data: { funderName: grant.funder, funderType: "corporate" },
    });
  });

  it("adds real local Census figures as a fact", async () => {
    serverFns.lookupCensusNeedServer.mockResolvedValue({
      status: "ok",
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
    });
    render(
      <ProposalStudio
        grant={grant}
        voiceCalibrated
        applicant={{ state: "IA", county: "Linn County" }}
        onClose={() => {}}
        onSaved={() => {}}
      />,
    );

    expect(await screen.findByText("Linn County, IA")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add these figures as a fact" }));

    const facts = screen.getByLabelText(
      "Facts and proof to use in this draft",
    ) as HTMLTextAreaElement;
    expect(facts.value).toContain("Local need evidence:");
    expect(facts.value).toContain("9.2%");
    expect(serverFns.lookupCensusNeedServer).toHaveBeenCalledWith({
      data: { state: "IA", county: "Linn County" },
    });
  });

  it("tells you what this grant needs from you before you draft", async () => {
    render(<ProposalStudio grant={grant} voiceCalibrated onClose={() => {}} onSaved={() => {}} />);

    expect(screen.getByText("What this grant needs from you")).toBeInTheDocument();
    // Nothing has been read or typed yet, so the first step is still open.
    expect(
      screen.getAllByRole("button", { name: "Read the official notice" }).length,
    ).toBeGreaterThan(0);
    expect(screen.getByText(/standard outline/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Facts and proof to use in this draft"), {
      target: { value: "$18,400 equipment quote from Iowa Machinery" },
    });

    expect(await screen.findByText(/1 fact saved for this grant/)).toBeInTheDocument();
  });

  it("asks for the exact facts a draft left as brackets and saves the answers", async () => {
    seedLegalFact();
    serverFns.draftDocumentStep.mockImplementation(async () => ({
      done: true,
      total: 1,
      drafted: [
        {
          title: "Community & Market Need",
          body: "We serve [City] families and will buy equipment for [$X,XXX].",
        },
      ],
      applicationId: "app-1",
      fileName: "Statement of Need",
    }));
    render(<ProposalStudio grant={grant} voiceCalibrated onClose={() => {}} onSaved={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Grant Requirements" }));
    fireEvent.click(screen.getByRole("button", { name: "Fetch and extract" }));
    await screen.findByText("Required documents");
    fireEvent.click(screen.getByRole("button", { name: "Open Statement of Need" }));
    fireEvent.click(screen.getByRole("button", { name: /^Generate/ }));

    expect(await screen.findByText("Questions this draft still needs")).toBeInTheDocument();
    expect(screen.getByText("Which city and state?")).toBeInTheDocument();
    expect(screen.getByText("What dollar amount?")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Which city and state?"), {
      target: { value: "Cedar Rapids, Iowa" },
    });
    fireEvent.change(screen.getByLabelText("What dollar amount?"), {
      target: { value: "$18,400" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save answers to facts" }));

    const facts = screen.getByLabelText(
      "Facts and proof to use in this draft",
    ) as HTMLTextAreaElement;
    expect(facts.value).toContain("City: Cedar Rapids, Iowa");
    expect(facts.value).toContain("Amount: $18,400");
    // A saved answer is not asked a second time.
    expect(screen.queryByText("Which city and state?")).toBeNull();
  });

  it("locks download while a bracketed placeholder remains", async () => {
    seedLegalFact();
    serverFns.draftDocumentStep.mockImplementation(async () => ({
      done: true,
      total: 1,
      drafted: [
        {
          title: "Community & Market Need",
          body: "We serve [City] families and will buy equipment for [$X,XXX].",
        },
      ],
      applicationId: "app-1",
      fileName: "Statement of Need",
    }));
    render(<ProposalStudio grant={grant} voiceCalibrated onClose={() => {}} onSaved={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Grant Requirements" }));
    fireEvent.click(screen.getByRole("button", { name: "Fetch and extract" }));
    await screen.findByText("Required documents");
    fireEvent.click(screen.getByRole("button", { name: "Open Statement of Need" }));
    fireEvent.click(screen.getByRole("button", { name: /^Generate/ }));

    expect(await screen.findByText(/2 bracketed placeholders are not filled/)).toBeVisible();
    const clicked = vi.spyOn(HTMLAnchorElement.prototype, "click");
    fireEvent.click(screen.getByRole("button", { name: "Download" }));

    expect(clicked).not.toHaveBeenCalled();
    expect(vi.mocked(toast.error)).toHaveBeenCalledWith(expect.stringContaining("[City]"));
    clicked.mockRestore();
  });

  it("records a regenerate as counts, never the draft text", async () => {
    const { trackEvent } = await import("@/lib/analytics/tracker");
    seedLegalFact();
    serverFns.draftDocumentStep.mockImplementation(async () => ({
      done: true,
      total: 1,
      drafted: [
        {
          title: "Community & Market Need",
          body: "We serve 96 families in Cedar Rapids, Iowa and will buy one oven for $18,400.",
        },
      ],
      applicationId: "app-1",
      fileName: "Statement of Need",
    }));
    render(<ProposalStudio grant={grant} voiceCalibrated onClose={() => {}} onSaved={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Grant Requirements" }));
    fireEvent.click(screen.getByRole("button", { name: "Fetch and extract" }));
    await screen.findByText("Required documents");
    fireEvent.click(screen.getByRole("button", { name: "Open Statement of Need" }));
    fireEvent.click(screen.getByRole("button", { name: /^Generate/ }));
    fireEvent.click(await screen.findByRole("button", { name: /^Regenerate/ }));

    await vi.waitFor(() => {
      expect(vi.mocked(trackEvent)).toHaveBeenCalledWith(
        "proposal_section_regenerated",
        expect.anything(),
      );
    });
    expect(JSON.stringify(vi.mocked(trackEvent).mock.calls)).not.toContain("Cedar Rapids");
  });

  it("keeps the founder's own sentence as a voice sample after Save", async () => {
    seedLegalFact();
    serverFns.draftDocumentStep.mockImplementation(async () => ({
      done: true,
      total: 1,
      drafted: [
        {
          title: "Community & Market Need",
          body: "We serve 96 families in Cedar Rapids, Iowa and will buy one oven for $18,400.",
        },
      ],
      applicationId: "app-1",
      fileName: "Statement of Need",
    }));
    render(<ProposalStudio grant={grant} voiceCalibrated onClose={() => {}} onSaved={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Grant Requirements" }));
    fireEvent.click(screen.getByRole("button", { name: "Fetch and extract" }));
    await screen.findByText("Required documents");
    fireEvent.click(screen.getByRole("button", { name: "Open Statement of Need" }));
    fireEvent.click(screen.getByRole("button", { name: /^Generate/ }));
    await screen.findAllByDisplayValue(/96 families/u);

    const editor = screen
      .getAllByRole("textbox")
      .find(
        (box) =>
          !box.getAttribute("aria-label") &&
          (box as HTMLTextAreaElement).value.includes("96 families"),
      )!;
    const founder = " Our back room is already full in March and families wait outside.";
    fireEvent.change(editor, {
      target: { value: `${(editor as HTMLTextAreaElement).value}${founder}` },
    });
    const save = screen
      .getAllByRole("button")
      .find((button) => /^Save( Edits)?$/u.test(button.textContent ?? ""))!;
    fireEvent.click(save);

    fireEvent.click(await screen.findByRole("button", { name: /^Regenerate/ }));

    await waitFor(() => expect(serverFns.draftDocumentStep).toHaveBeenCalledTimes(2));
    const input = serverFns.draftDocumentStep.mock.calls.at(-1)?.[0] as {
      data: { toneSample?: string };
    };
    expect(input.data.toneSample).toContain("Our back room is already full in March");
    expect(input.data.toneSample).not.toContain("96 families");
  });

  it("sends the facts typed in the studio to the writer", async () => {
    seedLegalFact();
    render(<ProposalStudio grant={grant} voiceCalibrated onClose={() => {}} onSaved={() => {}} />);

    fireEvent.change(screen.getByLabelText("Facts and proof to use in this draft"), {
      target: {
        value:
          "Legal status and EIN: Iowa LLC, registered May 2026\n$18,400 equipment quote from Iowa Machinery, valid to March 2027",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Generate/ }));

    await waitFor(() => expect(serverFns.draftDocumentStep).toHaveBeenCalled());
    const input = serverFns.draftDocumentStep.mock.calls.at(-1)?.[0] as {
      data: { selfReportedFacts?: string[] };
    };
    expect(input.data.selfReportedFacts).toContain(
      "$18,400 equipment quote from Iowa Machinery, valid to March 2027",
    );
  });

  it("turns the notice into the required document set without asking the applicant to choose", async () => {
    render(<ProposalStudio grant={grant} voiceCalibrated onClose={() => {}} onSaved={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Grant Requirements" }));
    fireEvent.click(screen.getByRole("button", { name: "Fetch and extract" }));

    expect(await screen.findByText("Required documents")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open Statement of Need" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Open Institutional Proposal (Kiritz 8-Part)" }),
    ).toBeInTheDocument();
    // The studio picked the set; the applicant only starts the drafting.
    expect(screen.getByText(/0 of 2 drafted/)).toBeInTheDocument();
    expect(screen.getByText(/Draft all required \(2 left\)/)).toBeInTheDocument();
  });

  it("puts the funder rubric first and shows the 5 Cs review", async () => {
    seedLegalFact();
    render(<ProposalStudio grant={grant} voiceCalibrated onClose={() => {}} onSaved={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Grant Requirements" }));
    fireEvent.click(screen.getByRole("button", { name: "Fetch and extract" }));
    await screen.findByText("Required documents");
    fireEvent.click(screen.getByRole("button", { name: "Open Statement of Need" }));
    fireEvent.click(screen.getByRole("button", { name: /^Generate/ }));
    await screen.findByText(/Saved to Vault as/);

    fireEvent.click(screen.getByRole("button", { name: "Audit & readiness" }));

    expect(await screen.findByText("Funder rubric score")).toBeInTheDocument();
    expect(screen.getByText("AutoGrant readiness check")).toBeInTheDocument();
    expect(screen.getByText("AutoGrant readiness modules")).toBeInTheDocument();
    expect(screen.getByText("5 Cs rapid review")).toBeInTheDocument();
    expect(screen.getByText(/funder-specific check is unavailable/)).toBeInTheDocument();
  });

  it("shows the private pre-draft audit in the studio, not in the document", async () => {
    serverFns.checkDraftReadiness.mockResolvedValue({
      ready: true,
      outline: { source: "notice-headings", sections: ["Community Need", "Approach"] },
      warnings: [
        {
          id: "identity-numbers",
          severity: "check",
          title: "ID numbers were kept out of the draft",
          detail: "1 Vault file (ein-letter.pdf) contains a raw EIN, SSN or ID number.",
        },
        {
          id: "funder-prompts",
          severity: "check",
          title: "The funder's prompts are unverified",
          detail:
            "Verify exact prompt wording and rubric weights directly in the funder's official guidelines before submitting.",
        },
      ],
    });
    render(<ProposalStudio grant={grant} voiceCalibrated onClose={() => {}} onSaved={() => {}} />);

    expect(await screen.findByText("Before you draft")).toBeInTheDocument();
    expect(screen.getByText(/Outline: the notice's required headings/)).toBeInTheDocument();
    expect(screen.getByText(/Community Need · Approach/)).toBeInTheDocument();
    expect(screen.getByText(/kept out of the draft/)).toBeInTheDocument();
    expect(screen.getByText(/never included in the document/)).toBeInTheDocument();
    expect(screen.getByText(/Verify exact prompt wording/)).toBeInTheDocument();
  });

  it("shows the funder's published rubric and weights before any draft", async () => {
    serverFns.analyzeGrantRequirements.mockResolvedValue({
      ...noticeBom,
      extractionStatus: "full",
      rubricCriteria: [
        {
          criterion: "Nature of the venture",
          weightPercent: 30,
          evidenceQuote: "Nature of the venture (30 points)",
        },
        {
          criterion: "Key personnel and qualifications",
          weightPercent: 20,
          evidenceQuote: "Key personnel and qualifications (20 points)",
        },
      ],
    });
    render(<ProposalStudio grant={grant} voiceCalibrated onClose={() => {}} onSaved={() => {}} />);

    expect(screen.getByText("What you're judged on")).toBeInTheDocument();
    expect(screen.getByText(/No rubric has been read for this grant yet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Read the notice and show the rubric" }));

    expect(await screen.findByText("Nature of the venture")).toBeInTheDocument();
    expect(screen.getByText("30%")).toBeInTheDocument();
    expect(screen.getByText(/Weights total 50% across these criteria/)).toBeInTheDocument();
    expect(
      screen.getByText(/These are the funder's own criteria; AutoGrant did not invent them/),
    ).toBeInTheDocument();
  });

  it("says when the notice published no rubric instead of inventing one", async () => {
    serverFns.analyzeGrantRequirements.mockResolvedValue({
      ...noticeBom,
      extractionStatus: "full",
      rubricCriteria: [],
    });
    render(<ProposalStudio grant={grant} voiceCalibrated onClose={() => {}} onSaved={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Read the notice and show the rubric" }));

    expect(
      await screen.findByText(/The notice AutoGrant read published no list of scored criteria/),
    ).toBeInTheDocument();
    expect(screen.getByText("No published rubric found")).toBeInTheDocument();
  });

  it("shows which planned section answers each criterion", async () => {
    serverFns.checkDraftReadiness.mockResolvedValue({
      ready: true,
      warnings: [],
      outline: { source: "notice-criteria", sections: ["Community Need", "Approach"] },
    });
    serverFns.analyzeGrantRequirements.mockResolvedValue({
      ...noticeBom,
      extractionStatus: "full",
      rubricCriteria: [
        {
          criterion: "Community need",
          weightPercent: 40,
          evidenceQuote: "Community need (40 points)",
        },
      ],
    });
    render(<ProposalStudio grant={grant} voiceCalibrated onClose={() => {}} onSaved={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Read the notice and show the rubric" }));

    expect(await screen.findByText(/Answered in “Community Need”/)).toBeInTheDocument();
  });

  it("shows the notice text AutoGrant read, not only quotes", async () => {
    serverFns.loadGrantNoticeText.mockResolvedValue({
      text: "SOURCE: https://example.org/program\n\nApplicants must describe the community need.",
    });
    render(<ProposalStudio grant={grant} voiceCalibrated onClose={() => {}} onSaved={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Grant Requirements" }));
    fireEvent.click(screen.getByRole("button", { name: "Read the notice and show the rubric" }));

    expect(await screen.findByText("The notice AutoGrant read")).toBeInTheDocument();
    expect(screen.getByText(/Applicants must describe the community need/)).toBeInTheDocument();
  });

  it("brings back the saved rubric when the studio is opened again", async () => {
    serverFns.loadGrantRequirements.mockResolvedValue({
      ...noticeBom,
      extractionStatus: "full",
      rubricCriteria: [
        {
          criterion: "Community need",
          weightPercent: 40,
          evidenceQuote: "Community need (40 points)",
        },
      ],
    });
    render(<ProposalStudio grant={grant} voiceCalibrated onClose={() => {}} onSaved={() => {}} />);

    expect(await screen.findByText("Community need")).toBeInTheDocument();
    expect(screen.getByText("40%")).toBeInTheDocument();
    expect(screen.getByText(/From your saved read of this grant/)).toBeInTheDocument();
    expect(screen.queryByText(/No rubric has been read for this grant yet/)).toBeNull();
  });

  it("drafts every required document and reports the standards result", async () => {
    seedLegalFact();
    render(<ProposalStudio grant={grant} voiceCalibrated onClose={() => {}} onSaved={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Grant Requirements" }));
    fireEvent.click(screen.getByRole("button", { name: "Fetch and extract" }));
    await screen.findByText("Required documents");

    fireEvent.click(screen.getByRole("button", { name: /Draft all required \(2 left\)/ }));

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Draft all required \(0 left\)/ }),
      ).toBeInTheDocument(),
    );
    expect(screen.getAllByText("Passes check")).toHaveLength(2);
    expect(serverFns.draftDocumentStep).toHaveBeenCalledTimes(2);
  });

  it("locks the export while a section still holds the template prompt", async () => {
    seedLegalFact();
    render(<ProposalStudio grant={grant} voiceCalibrated onClose={() => {}} onSaved={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Grant Requirements" }));
    fireEvent.click(screen.getByRole("button", { name: "Fetch and extract" }));
    await screen.findByText("Required documents");
    fireEvent.click(screen.getByRole("button", { name: "Insert standard templates" }));

    expect(await screen.findByText(/still hold the template prompt/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Export Application Package/ }));

    // The scaffold carries a bracket the export lock refuses.
    expect(vi.mocked(toast.error)).toHaveBeenCalledWith(
      expect.stringContaining("bracketed placeholder"),
    );
  });

  it("records the export at the click, as counts and no draft text", async () => {
    const { trackEvent } = await import("@/lib/analytics/tracker");
    // jsdom has no blob URLs; the export still has to reach its own event.
    URL.createObjectURL = vi.fn(() => "blob:test-package");
    URL.revokeObjectURL = vi.fn();
    seedLegalFact();
    render(<ProposalStudio grant={grant} voiceCalibrated onClose={() => {}} onSaved={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Grant Requirements" }));
    fireEvent.click(screen.getByRole("button", { name: "Fetch and extract" }));
    await screen.findByText("Required documents");
    fireEvent.click(screen.getByRole("button", { name: /Draft all required \(2 left\)/ }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Draft all required \(0 left\)/ })).toBeVisible(),
    );

    const clicked = vi.spyOn(HTMLAnchorElement.prototype, "click");
    fireEvent.click(screen.getByRole("button", { name: /Export Application Package/ }));

    await waitFor(() =>
      expect(vi.mocked(trackEvent)).toHaveBeenCalledWith(
        "application_package_exported",
        expect.anything(),
      ),
    );
    const exported = vi
      .mocked(trackEvent)
      .mock.calls.find(([name]) => name === "application_package_exported");
    const properties = (exported?.[1] as { properties?: Record<string, unknown> }).properties ?? {};
    expect(typeof properties["documents"]).toBe("number");
    expect(JSON.stringify(properties)).not.toContain("Community");
    clicked.mockRestore();
  });
});
