import { describe, expect, it } from "vitest";
import {
  buildProposalPrompt,
  buildExecutiveSummaryPrompt,
  proposalSections,
  planProposalSections,
  summarySchema,
  validateProposalOutput,
  validateSummaryOutput,
  buildDocumentPrompt,
  parseDocument,
  documentSpecs,
  voiceDirective,
  documentFileName,
  toCleanText,
  bannedPhrases,
  funderRegister,
  funderRegisterDirective,
  inflatedWordingIn,
  stripInflatedWording,
  stripAiFillerForVoiceSample,
  calibrateFounderVoiceSample,
  isRestrictedDocumentRequest,
  intakeSchema,
  narrativeFunderPrompts,
} from "@/lib/ai/proposal-policy";
import { extractDocumentText } from "@/lib/ai/documents.server";
import { zipSync, strToU8 } from "fflate";

describe("Narrative funder prompts", () => {
  it("keeps numbered question paragraphs and drops profile-only questions", () => {
    const prompts = narrativeFunderPrompts([
      {
        question: "What is your preferred language for WBDC emails, programs, and classes?",
        maxWords: 400,
      },
      { question: "Which digital accounting system does your business use?", maxWords: 400 },
      {
        question:
          "What are the items you will purchase with the grant. Below in Section D, you will upload evidence.",
        maxWords: 400,
      },
      {
        question: "In the first sentence, please describe your business and the problem you solve.",
        maxWords: 400,
      },
      {
        question: "Demonstrate how the state-funded work advances commercialization.",
        maxPages: 2,
      },
      {
        question: "Has your firm submitted other SBIR/STTR Application(s) in the past two years?",
      },
      { question: "US Citizen? Permanent resident alien?" },
    ]);
    expect(prompts.map((prompt) => prompt.question)).toEqual([
      "What are the items you will purchase with the grant. Below in Section D, you will upload evidence.",
      "In the first sentence, please describe your business and the problem you solve.",
      "Demonstrate how the state-funded work advances commercialization.",
    ]);
    expect(prompts.map((prompt) => prompt.maxWords)).toEqual([400, 400, undefined]);
    expect(prompts.at(-1)?.maxPages).toBe(2);
  });

  it("drops profile, contact and choice questions from form and Tally pages", () => {
    const prompts = narrativeFunderPrompts([
      { question: "Full Name" },
      { question: "Email" },
      { question: "IG Handle" },
      { question: "What Year Was Your Business Established? (If Applicable)" },
      { question: "What City Do You Currently Reside In?" },
      { question: "What Is Your Current Monthly Revenue?" },
      { question: "Which Of The Below Describes You Best?" },
      { question: "How Did You Hear About The Legacy Grant?" },
      { question: "What is your age range?" },
      { question: "What is your gender identification?" },
      { question: "Select Your Business Industry:" },
      { question: "What Will You Use This Grant For?" },
      {
        question:
          "Briefly describe your business idea or the business you are building. (What problem does it solve? What will you offer?) 250 words max",
        maxWords: 250,
      },
      {
        question:
          "If selected, how would you use the $1,000 grant to move your business forward in the next 90 days? 250 words max",
        maxWords: 250,
      },
    ]);
    expect(prompts.map((prompt) => prompt.question)).toEqual([
      "What Will You Use This Grant For?",
      "Briefly describe your business idea or the business you are building. (What problem does it solve? What will you offer?) 250 words max",
      "If selected, how would you use the $1,000 grant to move your business forward in the next 90 days? 250 words max",
    ]);
  });
});

describe("Institutional synthesis rules", () => {
  it("accepts existing intake profiles with more than 20 demographic tags", () => {
    const result = intakeSchema.safeParse({
      project_name: "Example",
      industry: "Technology",
      lifecycle_stage: "Pre-Launch",
      sector_code: "BC",
      entity_type: "LLC",
      funding_goal: "25000",
      demographics: Array.from({ length: 21 }, (_, index) => `tag-${index}`),
      location: "Iowa",
      funding_purpose: "Product development",
    });

    expect(result.success).toBe(true);
  });

  it("normalizes a stage label saved as an entity type instead of persisting it", () => {
    const result = intakeSchema.parse({
      project_name: "Example",
      industry: "Technology",
      lifecycle_stage: "Idea / Pre-Launch",
      sector_code: "BC",
      entity_type: "Idea / Pre-Launch Founder",
      funding_goal: "25000",
      demographics: [],
      location: "Ames, IA",
      funding_purpose: "Product development",
    });

    expect(result.entity_type).toBe("Not registered yet");
    expect(result.lifecycle_stage).toBe("Idea / Pre-Launch");
  });

  it("canonicalizes a known legal-entity alias instead of storing it verbatim", () => {
    const result = intakeSchema.parse({
      project_name: "Example",
      industry: "Technology",
      lifecycle_stage: "Operating business",
      sector_code: "BC",
      entity_type: "LLC / Corporation",
      funding_goal: "25000",
      demographics: [],
      location: "Ames, IA",
      funding_purpose: "Product development",
    });

    expect(result.entity_type).toBe("LLC / Corp registered");
  });

  it("uses the labelled open-proposal outline only when the Funder permits it", () => {
    const request = buildProposalPrompt({ industry: "Food technology" }, [], {}, {
      openProposalAllowed: true,
    });
    // The caveat travels beside the prompt and is rendered in the app, so it can
    // never be pasted into a narrative the applicant sends a funder.
    expect(request.system).not.toContain("Verify exact prompt wording");
    expect(request.system).not.toContain("University of Iowa");
    expect(request.system).toContain("## 1. Statement of Need");
    expect(request.system).toContain("## 6. Budget Narrative & Justification");
    expect(request.system).toContain("Open proposal");
    expect(JSON.parse(request.prompt).outlineSource).toBe("open-proposal");
    expect(JSON.parse(request.prompt).evidenceStatus).toContain("No Vault documents uploaded");
  });
  it("blocks drafting when the notice gives no structure and does not permit an open proposal", () => {
    const plan = planProposalSections();
    expect(plan.source).toBe("none");
    expect(plan.sections).toEqual([]);
    expect(plan.reason).toContain("not verified");
    expect(() => buildProposalPrompt({}, [], {})).toThrow(/not verified/i);
    expect(() => buildProposalPrompt({}, [], {}, { openProposalAllowed: false })).toThrow(
      /not verified/i,
    );
  });
  it("uses the notice's own headings before the default outline", () => {
    const request = buildProposalPrompt(
      {},
      [],
      {},
      {
        aiDraftableDocuments: [
          {
            documentType: "project_narrative",
            requiredHeadings: ["Community Need", "Technical Approach"],
            wordLimitsPerSection: { "Technical Approach": 600 },
          },
        ],
        rubricCriteria: [{ criterion: "Technical approach", weightPercent: 30 }],
      },
    );
    expect(request.system).toContain("## 1. Community Need");
    expect(request.system).toContain("## 2. Technical Approach");
    expect(request.system).toContain("Technical approach 30%");
    expect(request.system).not.toContain("## 3.");
    expect(JSON.parse(request.prompt).outlineSource).toBe("notice-headings");
    expect(JSON.parse(request.prompt).funderRequirements.rubricCriteria[0].weightPercent).toBe(30);
  });
  it("plans the notice questions, its limits and the order it published", () => {
    const plan = planProposalSections({
      extractedPrompts: [
        { question: "Describe the community need your business addresses." },
        { question: "Explain how you will measure results.", maxWords: 250 },
      ],
    });
    expect(plan.source).toBe("notice-prompts");
    expect(plan.sections.map((section) => section.title)).toEqual([
      "Describe the community need your business addresses.",
      "Explain how you will measure results.",
    ]);
    expect(plan.sections[1]?.maxWords).toBe(250);
  });
  it("uses one extracted question as the heading and keeps its character cap", () => {
    const plan = planProposalSections({
      extractedPrompts: [
        {
          question: "Describe your target market and how this $10,000 will increase capacity.",
          maxCharacters: 1200,
        },
        { question: "Primary Client Contact (Full Name)" },
      ],
    });
    expect(plan.source).toBe("notice-prompts");
    expect(plan.sections).toHaveLength(1);
    expect(plan.sections[0]?.title).toBe(
      "Describe your target market and how this $10,000 will increase capacity.",
    );
    expect(plan.sections[0]?.maxCharacters).toBe(1200);
    expect(plan.totalWords).toBe(200);
  });
  it("uses the six open-proposal sections only when the Funder permits an open proposal", () => {
    const plan = planProposalSections({ openProposalAllowed: true });
    expect(plan.source).toBe("open-proposal");
    expect(plan.label).toBe("Open proposal");
    expect(plan.sections.map((section) => section.title)).toEqual([...proposalSections]);
  });
  it("builds the outline from the funder's criteria when the notice states no headings", () => {
    const plan = planProposalSections({
      formatting: { wordCountLimit: 1000, submissionMedium: "portal_text_fields" },
      rubricCriteria: [
        { criterion: "Nature of the venture (30 points)", weightPercent: 30 },
        { criterion: "Key personnel and qualifications (20 points)", weightPercent: 20 },
        { criterion: "Work plan and budget (20 points)", weightPercent: 20 },
        { criterion: "a.", weightPercent: 10 },
        { criterion: "11 | P a g e", weightPercent: 10 },
      ],
    });
    expect(plan.source).toBe("notice-criteria");
    expect(plan.sections.map((section) => section.title)).toEqual([
      "Nature of the venture",
      "Key personnel and qualifications",
      "Work plan and budget",
    ]);
    const words = plan.sections.map((section) => section.maxWords ?? 0);
    expect(words.reduce((sum, value) => sum + value, 0)).toBe(1000);
    expect(words[0]).toBeGreaterThan(words[1] ?? 0);
  });
  it("shares the unpublished part of a partial rubric equally instead of scaling weights", () => {
    const plan = planProposalSections({
      extractionStatus: "full",
      formatting: { pageLimit: 5, submissionMedium: "pdf_upload" },
      extractedPrompts: [
        { question: "Describe technical approach." },
        { question: "Describe community need." },
      ],
      rubricCriteria: [
        { criterion: "Technical approach", weightPercent: 40 },
        { criterion: "Community need", weightPercent: 30 },
      ],
    });
    expect(plan.totalWords).toBe(2500);
    expect(plan.sections.map((section) => section.maxWords)).toEqual([1375, 1125]);
  });
  it("splits a stated page limit into section word targets by rubric weight", () => {
    const plan = planProposalSections({
      extractionStatus: "full",
      formatting: { pageLimit: 5, submissionMedium: "pdf_upload" },
      extractedPrompts: [
        { question: "Describe technical approach." },
        { question: "Describe community need." },
        { question: "Describe team capacity." },
        { question: "Describe the budget narrative." },
      ],
      rubricCriteria: [
        { criterion: "Technical approach", weightPercent: 40 },
        { criterion: "Community need", weightPercent: 30 },
        { criterion: "Team capacity", weightPercent: 20 },
        { criterion: "Budget narrative", weightPercent: 10 },
      ],
    });
    expect(plan.totalWordsBasis).toBe("page-limit");
    expect(plan.totalWords).toBe(2500);
    expect(plan.pageLimit).toBe(5);
    expect(plan.sections.map((section) => section.maxWords)).toEqual([1000, 750, 500, 250]);
  });
  it("blocks drafting when the criteria reader found only junk", () => {
    const plan = planProposalSections({
      rubricCriteria: [
        { criterion: "a.", weightPercent: 50 },
        { criterion: "11 | P a g e", weightPercent: 50 },
      ],
    });
    expect(plan.source).toBe("none");
    expect(plan.sections).toEqual([]);
  });
  it("has no bracketed-placeholder instruction in any document guidance or writer prompt", () => {
    const instruction =
      /bracketed placeholder|write a placeholder|use a placeholder|placeholder instead|\[\$X,XXX\]|\[N clients\]|\[Month Year\]|\[Year\]/i;
    for (const [type, spec] of Object.entries(documentSpecs)) {
      expect(spec.guidance, type).not.toMatch(instruction);
    }
    expect(buildDocumentPrompt("ai_use_disclosure", {}, [], {}, "VOICE").system).not.toMatch(
      instruction,
    );
    expect(buildExecutiveSummaryPrompt({}, [], {}).system).not.toMatch(instruction);
    expect(buildProposalPrompt({}, [], {}, { openProposalAllowed: true }).system).not.toMatch(
      instruction,
    );
  });
  it("bans invented figures, brackets, and bracketed source tags in the writer rules", () => {
    const request = buildProposalPrompt({}, [], {}, { openProposalAllowed: true });
    expect(request.system).not.toContain("[source:");
    expect(request.system).not.toContain("[$X,XXX]");
    expect(request.system).not.toContain("bracketed placeholder");
    expect(request.system).toContain("do not write the claim and do not add a bracket");
    expect(request.system).toContain("never write a bracketed source tag");
    expect(request.system).toContain("must be copied from the supplied intake");
  });
  it("spreads words by published rubric weight and never exceeds the whole limit", () => {
    const plan = planProposalSections({
      formatting: { wordCountLimit: 1000, submissionMedium: "portal_text_fields" },
      aiDraftableDocuments: [
        {
          documentType: "project_narrative",
          requiredHeadings: ["Statement of Need", "Approach", "Evaluation"],
          wordLimitsPerSection: { Approach: 600 },
        },
      ],
      rubricCriteria: [{ criterion: "Evaluation plan", weightPercent: 40 }],
    });
    const words = plan.sections.map((section) => section.maxWords ?? 0);
    expect(words.reduce((sum, value) => sum + value, 0)).toBe(1000);
    expect(words[1]).toBeLessThanOrEqual(600);
    expect(words[2]).toBeGreaterThan(words[1] ?? 0);
  });
  it("counts one rubric criterion once, so a shared word cannot raise the total", () => {
    const plan = planProposalSections({
      formatting: { wordCountLimit: 1000, submissionMedium: "portal_text_fields" },
      aiDraftableDocuments: [
        {
          documentType: "project_narrative",
          requiredHeadings: ["Statement of Need", "Approach", "Evaluation"],
        },
      ],
      // One criterion that mentions need and evaluation: it belongs to one section only.
      rubricCriteria: [{ criterion: "Community need and evaluation", weightPercent: 50 }],
    });
    const words = plan.sections.map((section) => section.maxWords ?? 0);
    expect(words.reduce((sum, value) => sum + value, 0)).toBe(1000);
    expect(words[2]).toBe(words[1]);
    expect(words[0]).toBeGreaterThan(words[1] ?? 0);
  });
  it("keeps the total under a small whole-document limit", () => {
    const plan = planProposalSections({
      openProposalAllowed: true,
      formatting: { wordCountLimit: 600, submissionMedium: "portal_text_fields" },
    });
    const words = plan.sections.map((section) => section.maxWords ?? 0);
    expect(words.reduce((sum, value) => sum + value, 0)).toBe(600);
    expect(words.every((value) => value >= 100)).toBe(true);
  });
  it("treats a stated section limit as a cap, not a target", () => {
    const plan = planProposalSections({
      formatting: { wordCountLimit: 1000, submissionMedium: "portal_text_fields" },
      aiDraftableDocuments: [
        {
          documentType: "project_narrative",
          requiredHeadings: ["Statement of Need", "Approach", "Evaluation"],
          wordLimitsPerSection: { Approach: 200 },
        },
      ],
    });
    const words = plan.sections.map((section) => section.maxWords ?? 0);
    expect(words[1]).toBe(200);
    expect(words.reduce((sum, value) => sum + value, 0)).toBe(1000);
  });
  it("uses the notice's own section limits as the whole budget when it states no total", () => {
    const plan = planProposalSections({
      extractedPrompts: [
        { question: "Describe the community need your business addresses.", maxWords: 200 },
        { question: "Explain how you will measure results.", maxWords: 300 },
      ],
    });
    expect(plan.totalWords).toBe(500);
    const words = plan.sections.map((section) => section.maxWords ?? 0);
    expect(words).toEqual([200, 300]);
  });
  it("writes one page of continuous prose in the reviewer's order", () => {
    const request = buildExecutiveSummaryPrompt({ project_name: "Acme" }, [], {
      grantTitle: "Main Street Grant",
      funder: "City Fund",
      budget: {
        total: 12000,
        grantRequest: 10000,
        match: 2000,
        lines: [{ label: "Oven", amount: 10000 }],
      },
    });
    expect(request.system).toContain("continuous prose");
    expect(request.system).toContain("Do not add headings");
    expect(request.system).toContain("organizational history");
    expect(request.system).toContain("three to five short paragraphs");
    expect(request.system).toContain("budget line items");
    expect(request.system).toContain("citations");
    expect(request.system).not.toContain("WHO WE ARE");
    expect(request.system).not.toContain("##");
    expect(request.prompt).toContain("Main Street Grant");
    expect(request.prompt).toContain("10000");
    const summary = [
      "Acme Bakery requests $10,000 from the Main Street Grant to buy a second oven and train one baker.",
      "Our neighborhood has one bakery for every 4,000 residents, and demand exceeds our current capacity by 30 percent.",
      "We will install the oven, cross-train two staff, and open four additional hours each week.",
      "The project will serve 2,000 more customers in the first year and add two part-time jobs.",
      "The $12,000 project cost includes the oven and installation, with $2,000 in owner equity.",
      "Acme is ready to start within 30 days, and the Main Street Grant's focus on neighborhood business growth matches this expansion.",
    ].join("\n\n");
    expect(validateSummaryOutput(summary)).toBe(summary);
    expect(() => validateSummaryOutput(`${summary}\n\nNEED`)).toThrow(/headings/);
    expect(() => validateSummaryOutput(`Executive Summary\n${summary}`)).toThrow(/headings/);
    expect(() => validateSummaryOutput(`${summary}\n\n## Need`)).toThrow();
    expect(() => validateSummaryOutput(`${summary}\n\n[$10,000]`)).toThrow();
  });
  it("follows a shorter funder limit without adding headings", () => {
    const request = buildExecutiveSummaryPrompt({}, [], { maxWords: 60 });
    expect(request.system).toContain("60 words");
    expect(request.system).toContain("continuous prose");
    const short =
      "We make bread in Ames. We need a second oven. We will buy it, train one baker, and serve 40 more customers a week. The request is $10,000.";
    expect(validateSummaryOutput(short, { maxWords: 60 })).toBe(short);
    expect(() => validateSummaryOutput(short, { maxCharacters: 40 })).toThrow();
  });
  it("allows funder-required headings that the default forbids", () => {
    const text = "Need\nA\n\nPlan\nB";
    expect(() => validateSummaryOutput(text)).toThrow(/headings/);
    expect(validateSummaryOutput(text, { allowHeadings: true })).toBe(text);
  });
  it("carries the owner's approved rules into the executive summary", () => {
    const rule = "Keep most sentences short and put one clear idea in each sentence.";
    const withRules = buildExecutiveSummaryPrompt({}, [], {}, [rule]);
    expect(withRules.system).toContain(rule);
    expect(withRules.system).toContain("do not write the claim and do not add a bracket");
    expect(withRules.system).not.toContain("bracketed placeholder");
    expect((JSON.parse(withRules.prompt) as { ownerRules?: string[] }).ownerRules).toEqual([rule]);
    const withoutRules = buildExecutiveSummaryPrompt({}, [], {});
    expect(JSON.parse(withoutRules.prompt)).not.toHaveProperty("ownerRules");
  });

  it("uses the funder's own required headings and voice", () => {
    const nsf = buildExecutiveSummaryPrompt({}, [], {
      grantTitle: "NSF SBIR Phase I",
      funder: "National Science Foundation",
    });
    expect(nsf.system).toContain("Overview");
    expect(nsf.system).toContain("Intellectual Merit");
    expect(nsf.system).toContain("Broader Impacts");
    const nih = buildExecutiveSummaryPrompt({}, [], {
      funder: "National Institutes of Health",
    });
    expect(nih.system).toContain("third person");
    expect(nih.system).toContain("past accomplishments");
  });

  it("writes as the business and forbids audit notes, third person and raw identifiers", () => {
    const request = buildDocumentPrompt(
      "executive_summary",
      {},
      [],
      {},
      voiceDirective(null, "We build grant software."),
    );
    expect(request.system).toContain('first person plural ("we"');
    expect(request.system).toContain('never refer to the business as "the applicant"');
    expect(request.system).toContain("Never print raw identifiers");
    expect(request.system).toContain("Never define ordinary business, industry or technical terms");
    expect(request.system).not.toContain("[Needs evidence:");
    expect(request.system).not.toContain("Verify exact prompt wording");
  });
  it("redacts an ID scan but keeps ordinary lease language", () => {
    const request = buildProposalPrompt(
      {},
      [
        {
          name: "license.txt",
          text: "Iowa Driver's License. DL 3I6634721. Expires 12/03/2029. Address: 123 Main St, Davenport, IA.",
        },
        {
          name: "lease.txt",
          text: "Our lease expired in March 2024 and we renewed it for two years. The deed is on file with the county recorder.",
        },
      ],
      {},
      { openProposalAllowed: true },
    );
    const byName = Object.fromEntries(
      JSON.parse(request.prompt).vaultEvidence.map((item: { name: string; text: string }) => [
        item.name,
        item.text,
      ]),
    );
    expect(byName["license.txt"]).not.toContain("3I6634721");
    expect(byName["license.txt"]).not.toContain("123 Main St");
    expect(byName["lease.txt"]).toContain("lease expired in March 2024");
    expect(byName["lease.txt"]).toContain("deed is on file");
  });
  it("drops an address that contradicts the applicant's saved city", () => {
    const request = buildProposalPrompt(
      { location: "Davenport, IA" },
      [
        {
          name: "ein.txt",
          text: "The address on this letter is Muscatine, IA. We build software for local shops.",
        },
      ],
      {},
      { openProposalAllowed: true },
    );
    const text = JSON.parse(request.prompt).vaultEvidence[0].text;
    expect(text).not.toContain("Muscatine");
    expect(text).toContain("build software");
  });
  it("keeps the applicant's own verified numbers and only removes identifiers", () => {
    const request = buildProposalPrompt(
      {},
      [
        {
          name: "traction.txt",
          text: "We verified demand with 40 signed pre-orders. Revenue reached $18,000 in 2025. EIN 433178750 belongs to the company.",
        },
      ],
      {},
      { openProposalAllowed: true },
    );
    const evidence = JSON.parse(request.prompt).vaultEvidence[0].text;
    expect(evidence).toContain("40 signed pre-orders");
    expect(evidence).toContain("$18,000");
    expect(evidence).not.toContain("433178750");
  });
  it("strips verification chatter and raw identifiers from the writer's evidence", () => {
    const request = buildProposalPrompt(
      { id: "user-1", email: "founder@example.com", project_name: "AutoGrant" },
      [
        {
          name: "ein-letter.txt",
          text: "EIN letter lists Muscatine. EIN 43-3178750 is on file. The applicant must correct this address.",
        },
        { name: "plan.txt", text: "We will serve 40 families in year one." },
      ],
      {},
      { openProposalAllowed: true },
    );
    const payload = JSON.parse(request.prompt);
    expect(payload.vaultEvidence).toHaveLength(1);
    expect(payload.vaultEvidence[0].text).toContain("serve 40 families");
    expect(JSON.stringify(payload.vaultEvidence)).not.toContain("43-3178750");
    expect(JSON.stringify(payload.vaultEvidence)).not.toContain("must correct");
    expect(payload.activeIntake).not.toHaveProperty("email");
    expect(payload.activeIntake).not.toHaveProperty("id");
    expect(payload.activeIntake.project_name).toBe("AutoGrant");
  });
  it("preserves active industry, lifecycle, set-asides and funding goal", () => {
    const request = buildProposalPrompt(
      {
        industry: "Software & AI",
        lifecycle_stage: "Pre-Launch",
        demographics: ["WOSB"],
        funding_goal: "$250000",
      },
      [      ],
      {},
      { openProposalAllowed: true },
    );
    expect(JSON.parse(request.prompt).activeIntake).toEqual({
      industry: "Software & AI",
      lifecycle_stage: "Pre-Launch",
      demographics: ["WOSB"],
      funding_goal: "$250000",
    });
  });
  it("incorporates actual Vault contents rather than only filenames", () => {
    const request = buildProposalPrompt(
      {},
      [{ name: "plan.txt", text: "Pilot will serve 17 rural clinics." }],
      {},
      { openProposalAllowed: true },
    );
    expect(JSON.parse(request.prompt).vaultEvidence[0].text).toBe(
      "Pilot will serve 17 rural clinics.",
    );
  });
  it("keeps Vault evidence tied to document IDs even when names are duplicated", () => {
    const request = buildProposalPrompt(
      {},
      [
        { documentId: "doc-1", name: "plan.txt", slotKey: "budget", text: "Budget evidence." },
        {
          documentId: "doc-2",
          name: "plan.txt",
          slotKey: "founder-resume",
          text: "Founder evidence.",
        },
      ],
      {},
      { openProposalAllowed: true },
    );

    expect(
      JSON.parse(request.prompt).vaultEvidence.map((item: { documentId: string; text: string }) => [
        item.documentId,
        item.text,
      ]),
    ).toEqual([
      ["doc-1", "Budget evidence."],
      ["doc-2", "Founder evidence."],
    ]);
  });
  it("accepts exactly the planned sections and rejects a changed, empty, or bracketed one", () => {
    const text = proposalSections
      .map((title, index) => `## ${index + 1}. ${title}\nBody ${index}`)
      .join("\n");
    const sections = proposalSections.map((title) => ({ title }));
    expect(validateProposalOutput(text, sections)).toBe(text);
    expect(() =>
      validateProposalOutput(text.replace("Organizational Capacity", "Impact"), sections),
    ).toThrow();
    expect(() => validateProposalOutput(text.replace("\nBody 1\n", "\n\n"), sections)).toThrow();
    expect(() =>
      validateProposalOutput(text.replace("Body 1", "We serve [N clients]."), sections),
    ).toThrow(/bracketed placeholder/);
    expect(() => validateProposalOutput(text, [])).toThrow(/not verified/i);
  });
  it("enforces each planned word limit", () => {
    const body = (words: number) => Array(words).fill("evidence").join(" ");
    const sections = [{ title: "Statement of Need", maxWords: 5 }];
    const atLimit = `## 1. Statement of Need\n${body(5)}`;
    const overLimit = `## 1. Statement of Need\n${body(6)}`;

    expect(validateProposalOutput(atLimit, sections)).toBe(atLimit);
    expect(() => validateProposalOutput(overLimit, sections)).toThrow("word limit");
  });
  it("accepts the final summary inputs and the funder limit", () => {
    expect(
      summarySchema.safeParse({
        grantTitle: "Main Street Grant",
        funder: "City Fund",
        maxWords: 250,
        summaryPrompt: "Provide an executive summary of 250 words.",
        budget: {
          total: 12000,
          grantRequest: 10000,
          match: 2000,
          lines: [{ label: "Oven", amount: 10000 }],
        },
      }).success,
    ).toBe(true);
    expect(summarySchema.safeParse({ maxWords: 0 }).success).toBe(false);
    expect(
      summarySchema.safeParse({ budget: { total: -1, grantRequest: 10000, match: 0 } }).success,
    ).toBe(false);
  });
});

describe("Private document contents", () => {
  it("reads uploaded Word paragraphs without a filename heuristic", async () => {
    const bytes = zipSync({
      "word/document.xml": strToU8(
        "<w:document><w:p><w:r><w:t>Clinic pilot &amp; funding plan</w:t></w:r></w:p></w:document>",
      ),
    });
    expect(
      await extractDocumentText(
        bytes,
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      ),
    ).toContain("Clinic pilot & funding plan");
  });
  it("reads all uploaded text content", async () => {
    expect(await extractDocumentText(strToU8("Verified pilot: 17 clinics"), "text/plain")).toBe(
      "Verified pilot: 17 clinics",
    );
  });
});
describe("Day 2 document engine", () => {
  const doc = (t: keyof typeof documentSpecs, body = "Body text") =>
    documentSpecs[t].sections.map((s, i) => `## ${i + 1}. ${s.title}\n${body}`).join("\n");
  it("institutional proposal requires all 8 Kiritz sections", () => {
    expect(documentSpecs.institutional.sections).toHaveLength(8);
    expect(parseDocument("institutional", doc("institutional"))).toHaveLength(8);
    expect(() => parseDocument("institutional", doc("executive_summary"))).toThrow();
  });
  it("uses explicit solicitation headings and word limits for generated documents", () => {
    const requiredSections = [{ title: "Technical Approach", maxWords: 3 }];
    const request = buildDocumentPrompt("institutional", {}, [], {}, "VOICE", requiredSections);
    expect(request.system).toContain("## 1. Technical Approach");
    expect(
      parseDocument(
        "institutional",
        "## 1. Technical Approach\none two three four",
        requiredSections,
      )[0]?.body,
    ).toBe("one two three…");
  });
  it("passes section page limits into the drafting prompt", () => {
    const request = buildDocumentPrompt("institutional", {}, [], {}, "VOICE", [
      { title: "Technical Approach", maxPages: 4 },
    ]);
    expect(request.prompt).toContain('"maxPages":4');
    expect(request.system).toContain("page limits");
  });
  it("passes character limits into the prompt, parser and validator", () => {
    const requiredSections = [
      { title: "Use of Funds", maxWords: 200, maxCharacters: 40 },
      { title: "Market", maxCharacters: 12 },
    ];
    const request = buildDocumentPrompt("portal_answers", {}, [], {}, "VOICE", requiredSections);
    expect(request.prompt).toContain('"maxCharacters":40');
    expect(request.prompt).toContain('"maxCharacters":12');
    expect(request.system).toContain("40 characters");
    expect(request.system).toContain("Funder question N:");
    const parsed = parseDocument(
      "portal_answers",
      "## 1. Use of Funds\n" + "word ".repeat(30) + "\n## 2. Market\nThis sentence is far too long",
      requiredSections,
    );
    expect(parsed[0]!.body.length).toBeLessThanOrEqual(40);
    expect(parsed[1]!.body.length).toBeLessThanOrEqual(12);
    expect(() =>
      validateProposalOutput(
        "## 1. Use of Funds\nshort enough\n## 2. Market\nThis sentence is far too long",
        requiredSections,
      ),
    ).toThrow(/character limit/);
  });
  it("keeps a body under both a word and a character cap when parsed", () => {
    const out = parseDocument("portal_answers", "## 1. Status\n" + "word ".repeat(20), [
      { title: "Status", maxWords: 5, maxCharacters: 10 },
    ]);
    expect(out[0]!.body.length).toBeLessThanOrEqual(10);
    expect(out[0]!.body.split(/\s+/u).length).toBeLessThanOrEqual(5);
  });
  it("grounds grant-specific drafting in the supplied summary, prerequisites, and parsed requirements", () => {
    const request = buildDocumentPrompt(
      "institutional",
      {},
      [],
      {
        summaryText: "Funds prototype validation for Iowa technology startups.",
        prerequisites: ["Iowa registration", "Functional prototype"],
        requirements: {
          extractionStatus: "full",
          extractedPrompts: [
            {
              question: "How will results be measured?",
              evidenceQuote: "Describe how results will be measured.",
            },
          ],
          rubricCriteria: [
            {
              criterion: "Measurable outcomes",
              evidenceQuote: "Measurable outcomes are worth 20 points.",
              weightPercent: 20,
            },
          ],
          formatting: { pageLimit: 5 },
        },
      },
      "VOICE",
    );
    const grant = JSON.parse(request.prompt).grant;

    expect(request.system).toContain("Use only the supplied grant summary, prerequisites");
    expect(request.system).toContain("answer each exact prompt and criterion");
    expect(request.system).toContain("PUBLISHED RUBRIC");
    expect(request.system).toContain("Measurable outcomes (20% of the score)");
    expect(JSON.parse(request.prompt).reviewCriteria[0].criterion).toBe("Measurable outcomes");
    expect(grant.summaryText).toContain("prototype validation");
    expect(grant.prerequisites).toEqual(["Iowa registration", "Functional prototype"]);
    expect(grant.requirements.formatting.pageLimit).toBe(5);
    expect(grant.requirements.extractedPrompts[0].question).toBe("How will results be measured?");
  });
  it("states total length, font, file and extra question rules as hard instructions", () => {
    const request = buildDocumentPrompt(
      "institutional",
      {},
      [],
      {
        requirements: {
          extractionStatus: "full",
          extractedPrompts: [
            {
              question: "Describe your plan for the next 12 months.",
              evidenceQuote: "Describe your plan for the next 12 months.",
              maxWords: 200,
            },
          ],
          formatting: {
            wordCountLimit: 1200,
            pageLimit: 5,
            fontFamilyRequired: "Arial",
            fontSizePoints: 11,
            submissionMedium: "pdf_upload",
          },
          aiDraftableDocuments: [
            {
              documentType: "project_narrative",
              requiredHeadings: ["Need"],
              fileFormats: ["pdf"],
            },
          ],
          administrativeRequirements: [
            { category: "length", label: "Page limit: 5 pages (range 3-5)" },
            { category: "format", label: "Margin requirement" },
            { category: "deadline", label: "Submission deadline" },
          ],
        },
      },
      "VOICE",
      [{ title: "Need" }],
    );

    expect(request.system).toContain("FUNDER RULES");
    expect(request.system).toContain("at or below 1200 words");
    expect(request.system).toContain("at or below 5 pages");
    expect(request.system).toContain("Arial");
    expect(request.system).toContain("11 pt");
    expect(request.system).toContain("pdf");
    expect(request.system).toContain("Page limit: 5 pages (range 3-5)");
    expect(request.system).toContain("Margin requirement");
    expect(request.system).not.toContain("Submission deadline");
    expect(request.system).toContain("Describe your plan for the next 12 months.");
    expect(request.system).toContain("max 200 words");
  });

  it("anchors the work plan to the period of performance the notice states", () => {
    const request = buildDocumentPrompt(
      "timeline_workplan",
      {},
      [],
      { requirements: { periodOfPerformance: { months: 12 } } },
      "VOICE",
    );
    expect(request.system).toContain("12-month period of performance");
    expect(request.system).toContain("Never date work before the award");
  });

  it("uses sourced winner stories only as non-causal structural examples", () => {
    const request = buildDocumentPrompt(
      "executive_summary",
      {},
      [],
      {},
      "VOICE",
      undefined,
      [
        {
          winner: "Example Co.",
          awardDate: "June 2023",
          awardAmount: "$10,000",
          sourceUrl: "https://funder.gov/winner",
          sourceName: "Official winner interview",
          publishedFacts: ["The founder described a specific use of funds."],
          interpretationLimit: "The funder did not publish its selection rationale.",
        },
      ],
      [
        {
          sourceUrl: "https://funder.gov/advice",
          sourceName: "Official application guidance",
          publishedGuidance: ["Tell a clear founder story."],
          interpretationLimit: "This is not a guarantee of selection.",
        },
      ],
    );
    expect(request.system).toContain("not evidence of why a funder selected a winner");
    expect(JSON.parse(request.prompt).publicWinnerResearch[0].publishedFacts[0]).toContain(
      "specific use of funds",
    );
    expect(JSON.parse(request.prompt).publicFunderGuidance[0].publishedGuidance[0]).toContain(
      "founder story",
    );
  });
  it("executive summary has 5 sections", () => {
    expect(parseDocument("executive_summary", doc("executive_summary"))).toHaveLength(5);
  });
  it("can draft a funder-specific Letter of Inquiry", () => {
    expect(parseDocument("letter_of_inquiry", doc("letter_of_inquiry"))).toHaveLength(4);
    expect(documentSpecs.letter_of_inquiry.guidance).toContain("tailored to the funder");
  });
  it("can draft an AI-use disclosure without inventing funder policy", () => {
    expect(documentSpecs.ai_use_disclosure.guidance).toContain(
      "Do not claim a funder requires or permits",
    );
    expect(parseDocument("ai_use_disclosure", doc("ai_use_disclosure"))).toHaveLength(3);
  });
  it("clamps portal elevator pitch to 100 words", () => {
    const out = parseDocument(
      "portal_answers",
      doc("portal_answers", Array(300).fill("word").join(" ")),
    );
    expect(out[0]!.body.split(/\s+/).length).toBe(100);
    expect(out[3]!.body.split(/\s+/).length).toBe(300);
  });

  describe("restricted document gate", () => {
    it("blocks drafting certifications and official financial or legal documents", () => {
      expect(isRestrictedDocumentRequest("Please complete the SF-424 certifications.")).toBe(true);
      expect(isRestrictedDocumentRequest("Draft an MOU with our partner.")).toBe(true);
      expect(isRestrictedDocumentRequest("Create a binding partnership agreement.")).toBe(true);
      expect(isRestrictedDocumentRequest("Prepare an official government filing.")).toBe(true);
      expect(isRestrictedDocumentRequest("Prepare an audited financial statement.")).toBe(true);
    });
    it("allows ordinary proposal and budget drafts and informational questions", () => {
      expect(
        isRestrictedDocumentRequest("Draft a project narrative and budget justification."),
      ).toBe(false);
      expect(isRestrictedDocumentRequest("Create a plain-language business overview.")).toBe(false);
      expect(isRestrictedDocumentRequest("What is an SF-424?")).toBe(false);
    });
  });
  it("injects the calibrated voice and banned words", () => {
    const v = voiceDirective("Short punchy sentences.", "x");
    expect(v).toContain("Short punchy sentences.");
    expect(v).toContain("delve");
    expect(v).toContain("9th-grade reader");
    expect(v).toContain("active voice");
    expect(v).toContain("do not add subheadings, bold or italic emphasis, tables");
    expect(bannedPhrases).toContain("cutting-edge");
    expect(buildDocumentPrompt("executive_summary", {}, [], {}, v).system).toContain(
      "Short punchy sentences.",
    );
  });
  it("applies plain-language and concrete-writing rules to proposals", () => {
    const request = buildProposalPrompt({}, [], {}, { openProposalAllowed: true });
    expect(request.system).toContain("9th-grade reader");
    expect(request.system).toContain("active voice, concrete nouns and verbs");
  });
  it("calibrates reproducible, explicitly approximate signals from a 2–3 sentence sample", () => {
    const metrics = calibrateFounderVoiceSample(
      "We build tools for local families. Our platform uses data to help rural communities.",
    );
    expect(metrics).toEqual({
      sentenceCount: 2,
      averageSentenceLengthWords: 7,
      passiveCueSentences: 0,
      voiceSignal: "no passive cues detected",
      dictionCueCounts: { plainLanguage: 2, technical: 2, community: 3 },
    });

    const withPassive = calibrateFounderVoiceSample(
      "The program was funded by local partners. We serve families.",
    );
    expect(withPassive.passiveCueSentences).toBe(1);
    expect(withPassive.voiceSignal).toBe("some passive cues detected");
    expect(
      voiceDirective(
        "Founder profile.",
        "",
        "The program was funded by local partners. We serve families.",
      ),
    ).toContain("not a precise style or grammar assessment");
  });
  it("requires two or three sentences for a voice sample", () => {
    expect(() => calibrateFounderVoiceSample("We serve families.")).toThrow("2 or 3 sentences");
    expect(() => calibrateFounderVoiceSample("One. Two. Three. Four.")).toThrow("2 or 3 sentences");
  });
  it("falls back to intake wording when no voice calibration exists", () => {
    expect(voiceDirective(null, "we cook soul food")).toContain("we cook soul food");
  });
  it("names files by business, grant and document type", () => {
    expect(documentFileName("institutional", "AutoGrant.ai", "NSF SBIR Phase I")).toBe(
      "AutoGrant.ai - NSF SBIR Phase I - Project Narrative.txt",
    );
    expect(documentFileName("portal_answers", "Soul & Savory", "Amber Grant")).toBe(
      "Soul & Savory - Amber Grant - Portal Responses.txt",
    );
  });
  it("strips markdown for clean copy", () => {
    expect(toCleanText("**Bold** and `x`")).toBe("Bold and x");
  });
});

describe("Funder register and inflated wording", () => {
  it("reads a federal notice as technical and a foundation notice as mission-led", () => {
    expect(funderRegister("government", "federal")).toBe("technical");
    expect(funderRegister("government", "state_territory")).toBe("plain");
    expect(funderRegister("government")).toBe("plain");
    expect(funderRegister("private_foundation", "foundation")).toBe("mission");
    expect(funderRegister("corporate", "corporate_diversity")).toBe("mission");
    expect(funderRegister("nonprofit")).toBe("mission");
    expect(funderRegister(undefined)).toBe("unspecified");
    const federal = funderRegisterDirective("government", "federal");
    expect(federal).toContain("program officer");
    expect(federal).not.toContain("people and the place");
    const mission = funderRegisterDirective("private_foundation", "foundation");
    expect(mission).toContain("people and the place");
    expect(mission).not.toContain("program officer");
    const state = funderRegisterDirective("government", "state_territory");
    expect(state).toContain("state, local or regional program");
    expect(state).not.toContain("program officer");
    expect(funderRegisterDirective(null)).toContain("not known");
  });
  it("makes verified interview facts mandatory constraints in the document prompt", () => {
    const grant = {
      selfReportedFacts: [
        "Criterion evidence — Community need: 18% of children in Linn County live in poverty (ACS 2023).",
        "Funder question 1: We serve 40 families in Cedar Rapids.",
        "Criterion evidence — Community need: We are a top-tier team.",
        "Funder question 2: Good",
        "Funder question 3: We help families in our area.",
      ],
    };
    const built = buildDocumentPrompt("institutional", {}, [], grant, "V");
    expect(built.system).toContain("VERIFIED FOUNDER FACTS (mandatory constraints)");
    expect(built.system).toContain("Criterion evidence — Community need");
    expect(built.system).toContain("18% of children in Linn County live in poverty");
    expect(built.system).toContain("Funder question N");
    expect(built.system).not.toContain("top-tier");
    expect(built.system).not.toContain("Funder question 2");
    expect(built.system).not.toContain("We help families in our area");
    expect(JSON.stringify(built.prompt)).toContain("verifiedFounderFacts");
    expect(JSON.stringify(built.prompt)).not.toContain("top-tier");
    expect(JSON.stringify(built.prompt)).not.toContain("We help families in our area");
    const empty = buildDocumentPrompt("institutional", {}, [], {}, "V");
    expect(empty.system).not.toContain("VERIFIED FOUNDER FACTS");
  });
  it("writes the register into the document system prompt", () => {
    const federal = buildDocumentPrompt(
      "institutional",
      {},
      [],
      { funderType: "government", poolTier: "federal" },
      "V",
    );
    const mission = buildDocumentPrompt(
      "institutional",
      {},
      [],
      { funderType: "corporate", poolTier: "corporate_diversity" },
      "V",
    );
    expect(federal.system).toContain("FUNDER REGISTER: a federal agency or SBIR/STTR program");
    expect(mission.system).toContain(
      "FUNDER REGISTER: a foundation, nonprofit or corporate funder",
    );
  });
  it("replaces safe wording and keeps every number", () => {
    const dirty =
      "Furthermore, we will delve into the tools and utilize cutting-edge parts. It is important to note that we serve 40 families with $18,000.";
    const clean = stripInflatedWording(dirty);
    expect(clean.removed).toEqual(
      expect.arrayContaining([
        "furthermore",
        "delve into",
        "utilize",
        "cutting-edge",
        "it is important to note",
      ]),
    );
    expect(clean.text).toBe(
      "We will examine the tools and use modern parts. We serve 40 families with $18,000.",
    );
    expect(inflatedWordingIn(clean.text)).toEqual([]);
  });
  it("reports a risky phrase and leaves the sentence alone", () => {
    const risky = stripInflatedWording(
      "We will delve into the child care tapestry. Safety is paramount.",
    );
    expect(risky.flagged).toEqual(["tapestry", "paramount"]);
    expect(risky.removed).toEqual(["delve into"]);
    expect(risky.text).toBe("We will examine the child care tapestry. Safety is paramount.");
  });
  it("rebuilds the not only pair and leaves clean text alone", () => {
    const pair = stripInflatedWording("We not only save time but also cut waste.");
    expect(pair.removed).toContain("not only ... but also");
    expect(pair.text).toBe("We save time and cut waste.");
    const plain = "We serve 40 families in Cedar Rapids.";
    expect(stripInflatedWording(plain)).toEqual({ text: plain, removed: [], flagged: [] });
  });
  it("strips AI filler from a founder voice sample while keeping the founder's own words", () => {
    const sample = stripAiFillerForVoiceSample(
      "Furthermore, we gotta utilize the back room for intake. Our folks call the shop the dough room.",
    );
    expect(sample).toContain("gotta use the back room for intake");
    expect(sample).toContain("Our folks call the shop the dough room.");
    expect(sample).not.toMatch(/furthermore|utilize/iu);
    expect(
      stripAiFillerForVoiceSample(
        "We will delve into the child care tapestry. Our folks call the shop the dough room.",
      ),
    ).toBe("Our folks call the shop the dough room.");
  });
});

describe("Rubric-weighted section budgets in the drafting prompt", () => {
  it("passes target words, share and matched criteria into the prompt", () => {
    const built = buildDocumentPrompt(
      "institutional",
      {},
      [],
      {},
      "V",
      [
        {
          title: "Community Need",
          maxWords: 600,
          targetWords: 540,
          sharePercent: 30,
          matchedCriteria: [{ criterion: "Community need", weightPercent: 40 }],
        },
      ],
    );
    expect(built.system).toContain("SECTION WORD BUDGET AND RUBRIC TARGETS");
    expect(built.system).toContain("target 540 words");
    expect(built.system).toContain("30% of the whole word budget");
    expect(built.system).toContain("Community need (40%)");
    expect(built.system).toContain("address every matched rubric criterion");
    const prompt = JSON.parse(built.prompt) as {
      requiredSectionLimits: Array<Record<string, unknown>>;
    };
    expect(prompt.requiredSectionLimits[0]).toMatchObject({
      heading: "Community Need",
      maxWords: 600,
      targetWords: 540,
      sharePercent: 30,
      matchedCriteria: [{ criterion: "Community need", weightPercent: 40 }],
    });
  });
});
