import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
  copilotChat: vi.fn(),
  executeCopilotAction: vi.fn(),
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

const funderQuestion = "Describe the biggest operational challenge your business faces.";
const sourcedNotice = (name?: string) => ({
  ...noticeBom,
  formatting: { submissionMedium: "portal_text_fields" as const },
  extractedPrompts: [
    { question: funderQuestion, evidenceQuote: funderQuestion, maxCharacters: 500 },
  ],
  userRequiredEvidence: name
    ? [
        {
          evidenceId: "proof",
          name,
          category: "business_document",
          isMandatory: true,
          reason: "Required by the notice.",
          evidenceQuote: `Upload a ${name}.`,
        },
      ]
    : [],
});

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
    serverFns.copilotChat.mockResolvedValue({
      reply: "Stark looked it up.",
      action: { type: "none" },
    });
    serverFns.executeCopilotAction.mockResolvedValue({ message: "Saved." });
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

  it.each([
    ["Federal", "https://www.grants.gov/search-results-detail/123456"],
    ["State", "https://grants.example.gov/current-guidelines.pdf"],
    ["Local", "https://city.example.gov/development/notice"],
    ["Foundation", "https://foundation.example.org/funding/notice"],
    ["Corporate", "https://company.example.org/giving/current-rules"],
  ])("sends the official notice and application for a %s grant", async (tier, guidelinesUrl) => {
    const applicationUrl = "https://portal.example.org/application";
    render(
      <ProposalStudio
        grant={{
          ...grant,
          id: "123456",
          tier: `[${tier}]`,
          guidelinesUrl,
          portalUrl: applicationUrl,
        }}
        voiceCalibrated
        onClose={() => {}}
        onSaved={() => {}}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Grant Requirements" }));
    fireEvent.click(screen.getByRole("button", { name: "Fetch and extract" }));
    await screen.findByText("Required documents");

    const request = serverFns.analyzeGrantRequirements.mock.calls[0]?.[0]?.data;
    expect(request).toMatchObject({ grantId: "123456", guidelinesUrl, applicationUrl });
    expect(request).not.toHaveProperty("grantsGovOpportunityId");
  });

  it("shows a grant summary and the official page for every grant", async () => {
    render(<ProposalStudio grant={grant} voiceCalibrated onClose={() => {}} onSaved={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Grant summary" }));
    expect(screen.getByRole("button", { name: "Summarize this grant" })).toBeInTheDocument();
    expect(screen.getByText("What the listing says")).toBeInTheDocument();
    expect(screen.getByText("$25,000")).toBeInTheDocument();

    const links = screen.getAllByRole("link", { name: "Open the funder's official page" });
    expect(links.length).toBeGreaterThanOrEqual(1);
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

    fireEvent.click(screen.getByRole("button", { name: "Grant Requirements" }));
    expect(await screen.findByText("Linn County, IA")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add these figures as a fact" }));

    const saved = JSON.parse(
      window.localStorage.getItem("autogrant:draft-proof-notes") ?? "{}",
    ) as Record<string, string[]>;
    expect(saved["test-grant"]?.join("\n")).toContain("Local need evidence:");
    expect(saved["test-grant"]?.join("\n")).toContain("9.2%");
    expect(serverFns.lookupCensusNeedServer).toHaveBeenCalledWith({
      data: { state: "IA", county: "Linn County" },
    });
  });

  it("asks for the funder's notice before drafting and avoids a generic legal interview", async () => {
    render(<ProposalStudio grant={grant} voiceCalibrated onClose={() => {}} onSaved={() => {}} />);
    expect(screen.queryByRole("button", { name: /^Open Full Project Summary/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Answer Stark's questions" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Chat with Stark" }));
    const dialog = screen.getByRole("dialog", { name: "Chat with Stark" });
    expect(within(dialog).queryByText(/What is your legal status/)).toBeNull();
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

    const saved = JSON.parse(
      window.localStorage.getItem("autogrant:draft-proof-notes") ?? "{}",
    ) as Record<string, string[]>;
    expect(saved["test-grant"]).toEqual(
      expect.arrayContaining(["City: Cedar Rapids, Iowa", "Amount: $18,400"]),
    );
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
    serverFns.loadGrantRequirements.mockResolvedValue(sourcedNotice());
    render(<ProposalStudio grant={grant} voiceCalibrated onClose={() => {}} onSaved={() => {}} />);

    await screen.findByText("Application questions from the notice");
    expect(screen.getByText("(500 characters)")).toBeInTheDocument();
    expect(serverFns.draftDocumentStep).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Chat with Stark" }));
    const dialog = screen.getByRole("dialog", { name: "Chat with Stark" });
    fireEvent.change(within(dialog).getByLabelText("Message Stark"), {
      target: { value: "$18,400 equipment quote from Iowa Machinery, valid to March 2027" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Send" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Close Stark" }));
    fireEvent.click(screen.getByRole("button", { name: /^Open .*Portal/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Generate/ }));

    await waitFor(() => expect(serverFns.draftDocumentStep).toHaveBeenCalled());
    const input = serverFns.draftDocumentStep.mock.calls.at(-1)?.[0] as {
      data: {
        selfReportedFacts?: string[];
        requirements?: { extractedPrompts?: Array<{ question: string; maxCharacters?: number }> };
      };
    };
    expect(input.data.selfReportedFacts).toContain(
      `${funderQuestion}: $18,400 equipment quote from Iowa Machinery, valid to March 2027`,
    );
    expect(input.data.requirements?.extractedPrompts).toEqual([
      { question: funderQuestion, evidenceQuote: funderQuestion, maxCharacters: 500 },
    ]);
  });

  it("turns the notice into the required document set without asking the applicant to choose", async () => {
    seedLegalFact();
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

    fireEvent.click(screen.getByRole("button", { name: "Audit & readiness" }));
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

    fireEvent.click(screen.getByRole("button", { name: "Grant Requirements" }));
    expect(screen.getByText("What you're judged on")).toBeInTheDocument();
    expect(screen.getByText(/No rubric has been read for this grant yet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Read the notice and show the rubric" }));
    await screen.findByText("Required documents");
    fireEvent.click(screen.getByRole("button", { name: "Grant Requirements" }));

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

    fireEvent.click(screen.getByRole("button", { name: "Grant Requirements" }));
    fireEvent.click(screen.getByRole("button", { name: "Read the notice and show the rubric" }));
    await screen.findByText("Required documents");
    fireEvent.click(screen.getByRole("button", { name: "Grant Requirements" }));

    expect(
      await screen.findByText(/The notice AutoGrant read published no list of scored criteria/),
    ).toBeInTheDocument();
    expect(screen.getByText("No published rubric found")).toBeInTheDocument();
  });

  it("shows which planned section answers each criterion", async () => {
    serverFns.analyzeGrantRequirements.mockResolvedValue({
      ...noticeBom,
      extractionStatus: "full",
      aiDraftableDocuments: [
        {
          documentType: "project_narrative",
          requiredHeadings: ["Community Need", "Approach"],
          evidenceQuote: "Include Community Need and Approach in the project narrative.",
        },
      ],
      rubricCriteria: [
        {
          criterion: "Community need",
          weightPercent: 40,
          evidenceQuote: "Community need (40 points)",
        },
      ],
    });
    render(<ProposalStudio grant={grant} voiceCalibrated onClose={() => {}} onSaved={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Grant Requirements" }));
    fireEvent.click(screen.getByRole("button", { name: "Read the notice and show the rubric" }));
    await screen.findByText("Required documents");
    fireEvent.click(screen.getByRole("button", { name: "Grant Requirements" }));

    expect(await screen.findByText(/Answered in “Community Need”/)).toBeInTheDocument();
  });

  it("shows the notice text AutoGrant read, not only quotes", async () => {
    serverFns.loadGrantNoticeText.mockResolvedValue({
      text: "SOURCE: https://example.org/program\n\nApplicants must describe the community need.",
    });
    render(<ProposalStudio grant={grant} voiceCalibrated onClose={() => {}} onSaved={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Grant Requirements" }));
    fireEvent.click(screen.getByRole("button", { name: "Read the notice and show the rubric" }));
    await screen.findByText("Required documents");
    fireEvent.click(screen.getByRole("button", { name: "Grant Requirements" }));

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

    fireEvent.click(screen.getByRole("button", { name: "Grant Requirements" }));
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
        screen.getByRole("button", { name: /Export Application Package/ }),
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
    fireEvent.click(screen.getByRole("button", { name: "Open Statement of Need" }));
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
      expect(screen.getByRole("button", { name: /Export Application Package/ })).toBeVisible(),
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

  it("asks only for uploads supported by the notice", async () => {
    serverFns.analyzeGrantRequirements.mockResolvedValue({
      ...noticeBom,
      userRequiredEvidence: [
        {
          evidenceId: "ev-1",
          name: "Certificate of Insurance",
          category: "license_permit",
          isMandatory: true,
          reason: "Required for site work.",
          evidenceQuote: "Submit a certificate of insurance.",
          autoMatchVaultTag: "insurance_certificate",
        },
      ],
    });
    render(
      <ProposalStudio
        grant={{
          ...grant,
          prerequisites: ["Submit a business plan and a business tax return."],
          requiredDocuments: ["business_plan"],
        }}
        voiceCalibrated
        onClose={() => {}}
        onSaved={() => {}}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Grant Requirements" }));
    fireEvent.click(screen.getByRole("button", { name: "Fetch and extract" }));
    await screen.findByText("Required documents");

    expect(screen.getByText("Files you upload")).toBeInTheDocument();
    expect(screen.queryByText("Business plan")).toBeNull();
    expect(screen.queryByText("Business tax return")).toBeNull();
    expect(screen.getAllByText(/Certificate of insurance/).length).toBeGreaterThan(0);
  });

  it("pops up a short hello bubble, then Stark introduces himself and asks one question at a time", async () => {
    serverFns.loadGrantRequirements.mockResolvedValue(sourcedNotice("Business plan"));
    render(
      <ProposalStudio
        grant={{
          ...grant,
          summaryText: "A grant for a shop with an EIN.",
          requiredDocuments: ["business_plan"],
        }}
        voiceCalibrated
        onClose={() => {}}
        onSaved={() => {}}
      />,
    );

    expect(
      await screen.findByText("Hey, let's talk. I need some information."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Chat with Stark" })).toBeNull();

    await screen.findByText("Application questions from the notice");
    fireEvent.click(screen.getByRole("button", { name: "Chat with Stark" }));
    const dialog = screen.getByRole("dialog", { name: "Chat with Stark" });
    expect(within(dialog).getByText(/Hey, I am Stark/)).toBeInTheDocument();
    expect(
      within(dialog).getByText(/This grant asks for some files that are not there yet/),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/This grant asks for a Business plan/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/What is your legal status/)).toBeNull();
    expect(within(dialog).queryByText(/Not in your Vault yet/)).toBeNull();

    fireEvent.change(within(dialog).getByLabelText("Message Stark"), {
      target: { value: "Yes, I have one" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Send" }));
    expect(
      within(dialog).getByText(
        "Great. Upload it to your Vault. I will mark it done only when I see it there.",
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(funderQuestion)).toBeInTheDocument();
    expect(within(dialog).queryByText(/This grant asks for a Business plan/)).toBeNull();
    await waitFor(() => {
      const saved = JSON.parse(
        window.localStorage.getItem("autogrant:stark-chat:test-grant") ?? "{}",
      ) as { handled?: string[]; parked?: string[] };
      expect(saved.handled ?? []).not.toContain("file:Business plan");
      expect(saved.parked ?? []).toContain("file:Business plan");
    });

    fireEvent.click(within(dialog).getByRole("button", { name: "Close Stark" }));
    fireEvent.click(screen.getByRole("button", { name: "Chat with Stark" }));
    const reopened = screen.getByRole("dialog", { name: "Chat with Stark" });
    expect(within(reopened).getAllByText(/Hey, I am Stark/).length).toBe(1);
  });

  it("answers a missing file with a real link, the files needed, and does not mark it complete", async () => {
    serverFns.loadGrantRequirements.mockResolvedValue(sourcedNotice("W-9 form"));
    render(
      <ProposalStudio
        grant={{
          ...grant,
          summaryText: "A grant for a shop with an EIN.",
          prerequisites: ["Submit a W-9 form."],
          requiredDocuments: ["w9"],
        }}
        availableEvidenceIds={["ein-letter"]}
        vaultAttachments={[{ fileName: "ein-letter.pdf", storagePath: "u/ein-letter.pdf" }]}
        voiceCalibrated
        onClose={() => {}}
        onSaved={() => {}}
      />,
    );

    await screen.findByText("Application questions from the notice");
    fireEvent.click(screen.getByRole("button", { name: "Chat with Stark" }));
    const dialog = screen.getByRole("dialog", { name: "Chat with Stark" });
    expect(within(dialog).getByText(/This grant asks for a W-9 form/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "I don't have it" }));
    expect(
      await within(dialog).findByText(/You do not have this file yet: W-9 form/),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/Fill in the IRS W-9 form yourself/)).toBeInTheDocument();
    expect(
      within(dialog).getByRole("link", { name: "https://www.irs.gov/forms-pubs/about-form-w-9" }),
    ).toHaveAttribute("href", "https://www.irs.gov/forms-pubs/about-form-w-9");
    expect(
      within(dialog).getByText(/To apply for this grant, you need these files from you: W-9 form/),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/I will not mark it done until it is in your Vault/),
    ).toBeInTheDocument();
    expect(serverFns.copilotChat).not.toHaveBeenCalled();
    expect(within(dialog).getByText(funderQuestion)).toBeInTheDocument();
    await waitFor(() => {
      const saved = JSON.parse(
        window.localStorage.getItem("autogrant:stark-chat:test-grant") ?? "{}",
      ) as { handled?: string[]; parked?: string[] };
      expect(saved.handled ?? []).not.toContain("file:W-9 form");
      expect(saved.parked ?? []).toContain("file:W-9 form");
    });
  });

  it("gives options and the IRS link when the founder says they do not have an EIN", async () => {
    serverFns.loadGrantRequirements.mockResolvedValue(sourcedNotice("W-9 form"));
    render(
      <ProposalStudio
        grant={{
          ...grant,
          summaryText: "A grant for a shop with an EIN.",
          prerequisites: ["Submit a W-9 form."],
          requiredDocuments: ["w9"],
        }}
        voiceCalibrated
        onClose={() => {}}
        onSaved={() => {}}
      />,
    );

    await screen.findByText("Application questions from the notice");
    fireEvent.click(screen.getByRole("button", { name: "Chat with Stark" }));
    const dialog = screen.getByRole("dialog", { name: "Chat with Stark" });
    fireEvent.click(within(dialog).getByRole("button", { name: "I don't have it" }));
    await within(dialog).findByText(/You do not have this file yet: W-9 form/);
    expect(within(dialog).getByText(funderQuestion)).toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText("Message Stark"), {
      target: { value: "I do not have an EIN" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Send" }));
    expect(await within(dialog).findByText(/You do not have an EIN yet/)).toBeInTheDocument();
    expect(
      within(dialog).getByRole("link", {
        name: "https://www.irs.gov/businesses/small-businesses-self-employed/apply-for-an-employer-identification-number-ein-online",
      }),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(/Do you have a state business registration/)).toBeNull();
    expect(
      within(dialog).getAllByText(
        /To apply for this grant, you need these files from you: W-9 form/,
      ).length,
    ).toBeGreaterThan(0);
    expect(within(dialog).queryByText(/What is your legal status/)).toBeNull();
    expect(serverFns.copilotChat).not.toHaveBeenCalled();
  });

  it("asks a new question when the founder does not know a fact, and sends the grant needs to Stark", async () => {
    serverFns.copilotChat.mockResolvedValue({
      reply: "The IRS page explains how to get an EIN.",
      action: { type: "none" },
    });
    serverFns.loadGrantRequirements.mockResolvedValue(sourcedNotice("W-9 form"));
    render(
      <ProposalStudio
        grant={{
          ...grant,
          summaryText: "A grant for a shop with an EIN.",
          prerequisites: ["Submit a W-9 form."],
          requiredDocuments: ["w9"],
        }}
        availableEvidenceIds={["ein-letter"]}
        vaultAttachments={[{ fileName: "ein-letter.pdf", storagePath: "u/ein-letter.pdf" }]}
        voiceCalibrated
        onClose={() => {}}
        onSaved={() => {}}
      />,
    );

    await screen.findByText("Application questions from the notice");
    fireEvent.click(screen.getByRole("button", { name: "Chat with Stark" }));
    const dialog = screen.getByRole("dialog", { name: "Chat with Stark" });
    expect(within(dialog).getByText(/This grant asks for a W-9 form/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "I don't have it" }));
    expect(
      await within(dialog).findByText(/You do not have this file yet: W-9 form/),
    ).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "I don't know" }));
    expect(
      await within(dialog).findByText("That is OK. Let me help you find it."),
    ).toBeInTheDocument();
    await waitFor(() => expect(serverFns.copilotChat).toHaveBeenCalledTimes(1));
    const call = serverFns.copilotChat.mock.calls.at(-1)?.[0] as {
      data: {
        studio: {
          einStatus: string;
          filesToUpload: { name: string; inVault: boolean }[];
          vaultFiles: string[];
          focusQuestion?: string;
        };
        message: string;
        messages: { role: string; content: string }[];
      };
    };
    expect(call.data.message).toBe("I do not know");
    expect(call.data.messages.at(-1)?.content).toBe("I do not know");
    expect(call.data.studio.einStatus).toBe("required");
    expect(call.data.studio.filesToUpload).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "W-9 form", inVault: false })]),
    );
    expect(call.data.studio.vaultFiles).toContain("ein-letter.pdf");
    expect(call.data.studio.focusQuestion).toContain(funderQuestion);
    expect(
      await within(dialog).findByText("The IRS page explains how to get an EIN."),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(/What is your legal status/)).toBeNull();
  });

  it("hides the hello bubble once the founder has all the answers and files", () => {
    window.localStorage.setItem(
      "autogrant:draft-proof-notes",
      JSON.stringify({
        "test-grant": [
          "Legal status and EIN: Iowa LLC, registered May 2026",
          "Local need evidence: 18% of children in Linn County live in poverty (ACS 2023)",
          "People served and delivery: 60 families in year one; owner and one backup",
          "Budget and capacity: $80,000 revenue; request is 31%",
          "Biggest risk and the plan for it: oven delay; shared kitchen backup booked",
          "Confirmed partners: Cedar Rapids Food Bank, signed letter, cold storage",
          "Trading history: first sale June 2026; 22 repeat customers now",
          "Early customer evidence: 48 orders and $6,200 in sales from 9/2026 to 12/2026",
          "First-year money plan: costs $96,000; revenue $72,000; 12 covers a day at $25",
        ],
      }),
    );
    render(<ProposalStudio grant={grant} voiceCalibrated onClose={() => {}} onSaved={() => {}} />);

    expect(screen.queryByText("Hey, let's talk. I need some information.")).toBeNull();
    expect(screen.getByRole("button", { name: "Chat with Stark" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Chat with Stark" }));
    const dialog = screen.getByRole("dialog", { name: "Chat with Stark" });
    expect(
      within(dialog).getByText(/I checked your Vault. Things look good so far/),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/That is all I need for now/)).toBeInTheDocument();
  });
});
