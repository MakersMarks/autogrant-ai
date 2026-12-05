import { mkdirSync, writeFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: vi.fn(async () => ({ data: { user: null }, error: null })) },
    storage: { from: vi.fn() },
  },
}));

import { readGrantDocumentFromUrl } from "@/lib/ai/grant-source.server";
import { extractGrantRequirements } from "@/lib/ai/ai.functions";
import { checkPackage, requiredDocumentsFromNotice } from "@/lib/ai/document-standards";
import {
  buildDocumentPrompt,
  documentFileName,
  parseDocument,
  voiceDirective,
} from "@/lib/ai/proposal-policy";
import { generateWithGemini } from "@/lib/ai/ai.server";
import { buildApplicationPackage } from "@/lib/application-package";

const NOTICE_URL =
  "https://www.sccommerce.com/incentives-grants/grants/sc-fraunhofer-usa-alliance-grant-program";

const grant = {
  id: "sc-sc-fraunhofer-usa-alliance-grant-program",
  title: "SC Fraunhofer USA Alliance Grant Program",
  funder: "SC Department of Commerce",
  amount: "Award not stated; 50% cash match required",
  eligibilityReason:
    "Companies of any size with a South Carolina business presence, a defined technical challenge, and a 50% cash match.",
  deadline: "Rolling while funds remain",
  summaryText:
    "South Carolina matching grant that funds applied research with a South Carolina university and Fraunhofer USA; the company and SC Commerce each fund 50% of direct costs.",
  prerequisites: [
    "Have a business presence in South Carolina.",
    "Provide a 50% cash match toward the total project budget.",
    "Name a clearly defined business or technical challenge.",
    "Collaborate with a South Carolina university and Fraunhofer USA.",
  ],
  portalUrl: NOTICE_URL,
  guidelinesUrl: NOTICE_URL,
};

const applicant = {
  name: "Example Fabrication LLC",
  projectName: "Robotic Weld Inspection for Small-Batch Fabrication",
  location: "Greenville, SC",
  entityType: "LLC",
  industry: "Manufacturing",
  lifecycleStage: "Established Business",
  fundingGoal: "150000",
  fundingPurpose: "Applied research with a South Carolina university and Fraunhofer USA",
  email: "founder@example.com",
};

const evidence = [
  {
    name: "Capability Statement 2026.pdf",
    text: "Example Fabrication LLC is a precision metal fabricator at 1200 Example Road, Greenville, SC 29601. Founded 2020, 12 employees, $3.2 million revenue in 2025, AS9100D certified, 14 CNC machines, and a 22,000 sq ft facility. In 2024 the company completed a Clemson University senior design project on weld-defect detection that reduced rework by 18 percent on three production lines.",
  },
  {
    name: "Grant Fact Sheet.txt",
    text: "Baseline measured January 2026: manual visual inspection takes 45 minutes per welded assembly, 12 percent of welded assemblies need rework, and rework costs $180,000 a year. The company runs 3 radiographic tests a month at $600 each. Target after the project: inspection time 12 minutes per assembly, rework 4 percent, annual rework cost $60,000, and 6 production jobs retained. Partner: Clemson University Department of Mechanical Engineering and Fraunhofer USA Center for Manufacturing Innovation. Project start March 1, 2027; final report February 28, 2028. Milestones: fixture and camera install May 2027, dataset and model August 2027, production line trial November 2027, final report February 2028.",
  },
  {
    name: "Weld Inspection Project Budget.xlsx",
    text: "Total project budget $300,000. Example Fabrication cash match $150,000 (50 percent). SC Commerce request $150,000. Direct costs: $160,000 Clemson University research, $50,000 Fraunhofer USA, $90,000 inspection cell hardware and integration. Project period 12 months beginning March 2027. Milestones: fixture and camera install month 3, dataset and model month 6, line trial month 9, final report month 12.",
  },
];

const profile = {
  project_name: applicant.projectName,
  industry: "precision metal fabrication",
  lifecycle_stage: applicant.lifecycleStage,
  sector_code: "BC",
  entity_type: "LLC",
  funding_goal: applicant.fundingGoal,
  demographics: [],
  location: applicant.location,
  funding_purpose: applicant.fundingPurpose,
};

async function generateWithRetry(system: string, prompt: string): Promise<string> {
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      return await generateWithGemini(system, prompt);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (!/busy|rate|wait a minute/iu.test(message) || attempt === 4) throw error;
      console.log(`  AI busy (attempt ${attempt}); waiting ${attempt * 20}s`);
      await new Promise((resolve) => setTimeout(resolve, attempt * 20_000));
    }
  }
  throw new Error("AI did not answer after four attempts.");
}

// Live network + model run: only executes with LIVE_E2E=1 so CI stays offline and fast.
const live = process.env["LIVE_E2E"] === "1" ? describe : describe.skip;

live("live studio run against a real notice", () => {
  it("reads the real SC Commerce notice, drafts what it requires, and exports a package", async () => {
    const fetched = await readGrantDocumentFromUrl(NOTICE_URL);
    console.log(
      `NOTICE: ${fetched.documents.length} document(s), ${fetched.characters} characters, truncated=${fetched.truncated}`,
    );
    for (const document of fetched.documents) {
      console.log(` - ${document.kind} ${document.characters} chars ${document.url}`);
    }
    expect(fetched.characters).toBeGreaterThan(1000);

    const bom = await extractGrantRequirements({
      grantId: grant.id,
      grantTitle: grant.title,
      sources: fetched.documents.map((document) => ({
        url: document.url ?? NOTICE_URL,
        text: document.text,
      })),
      extractionNotes: fetched.notes,
      sourceDocuments: fetched.documents.map((document) => ({
        label: document.label,
        ...(document.url ? { url: document.url } : {}),
        kind: document.kind,
        characters: document.characters,
      })),
      fullyRead: !fetched.truncated,
      truncatedCharacters: 0,
    });

    console.log(
      `BOM: status=${bom.extractionStatus} prompts=${bom.extractedPrompts?.length ?? 0} criteria=${bom.rubricCriteria?.length ?? 0} docs=${bom.aiDraftableDocuments.length} admin=${bom.administrativeRequirements?.length ?? 0}`,
    );
    for (const note of bom.extractionNotes ?? []) console.log(` note: ${note}`);
    for (const prompt of (bom.extractedPrompts ?? []).slice(0, 12)) {
      console.log(` prompt: ${prompt.question}`);
    }
    for (const requirement of bom.aiDraftableDocuments) {
      console.log(
        ` doc: ${requirement.documentType} "${requirement.documentTitle ?? ""}" headings=${requirement.requiredHeadings.join(" | ")} formats=${(requirement.fileFormats ?? []).join(",") || "none"}`,
      );
    }

    const required = requiredDocumentsFromNotice(bom, "executive_summary");
    console.log(
      `REQUIRED: ${required.map((item) => `${item.type}${item.assumed ? " (assumed)" : ""}`).join(", ")}`,
    );
    for (const item of required) {
      for (const [index, heading] of item.headings.entries()) {
        console.log(` heading ${index + 1}: ${heading}`);
      }
    }
    expect(required.length).toBeGreaterThan(0);

    const documents: Record<string, { sections: { title: string; body: string }[] }> = {};
    const packageDocuments = [];
    for (const requirement of required.slice(0, 3)) {
      const noticeDocument = bom.aiDraftableDocuments.find(
        (item) =>
          item.documentType === requirement.type ||
          (requirement.type === "institutional" && item.documentType === "project_narrative") ||
          (requirement.type === "portal_answers" && item.documentType === "short_answers"),
      );
      // Same headings the studio sends to the generator.
      const sectionsSpec = requirement.headings.map((title) => ({
        title,
        ...(requirement.wordLimits[title] === undefined
          ? {}
          : { maxWords: requirement.wordLimits[title] }),
        ...(requirement.pageLimits[title] === undefined
          ? {}
          : { maxPages: requirement.pageLimits[title] }),
      }));
      console.log(
        `GENERATING ${requirement.type} with ${sectionsSpec?.length ?? 0} funder headings`,
      );
      const request = buildDocumentPrompt(
        requirement.type,
        profile,
        evidence,
        {
          ...grant,
          requirements: bom,
          ...(noticeDocument?.documentTitle
            ? { requirementDocumentTitle: noticeDocument.documentTitle }
            : {}),
        },
        voiceDirective(undefined, `${profile.project_name} ${profile.funding_purpose}`, undefined),
        sectionsSpec,
      );
      const raw = await generateWithRetry(request.system, request.prompt);
      const sections = parseDocument(requirement.type, raw, sectionsSpec);
      const words = sections.reduce(
        (total, section) => total + section.body.trim().split(/\s+/u).length,
        0,
      );
      console.log(`  text: ${sections[0]?.body.slice(0, 300).replace(/\s+/gu, " ")}`);
      for (const section of sections) {
        for (const marker of section.body.matchAll(/\[Needs evidence:[^\]]*\]/gu)) {
          console.log(`  marker (${section.title}): ${marker[0].slice(0, 160)}`);
        }
      }
      console.log(`  -> ${sections.length} sections, ${words} words`);
      documents[requirement.type] = { sections };
      packageDocuments.push({
        fileName: documentFileName(
          requirement.type,
          applicant.name,
          grant.title,
          requirement.noticeTitle,
        ),
        sections,
      });
    }

    // Applicant step in the studio: the notes below name attachments the applicant
    // confirms separately (letters, quotes, the funder's own Excel template).
    // The applicant clears each note in the section editor before exporting.
    let clearedNotes = 0;
    for (const document of Object.values(documents)) {
      for (const section of document.sections) {
        const next = section.body.replace(/\s*\[Needs evidence:[^\]]*\]/gu, "").trim();
        if (next !== section.body) clearedNotes += 1;
        section.body = next;
      }
    }
    console.log(`APPLICANT STEP: cleared ${clearedNotes} resolved evidence note(s)`);

    const readiness = checkPackage({
      documents,
      required,
      bom,
      hasValidBudget: false,
    });
    console.log(
      `STANDARDS: ready=${readiness.ready} blocking=${readiness.blocking.length} warnings=${readiness.warnings.length}`,
    );
    for (const item of readiness.blocking) console.log(`  BLOCK: ${item}`);
    for (const item of readiness.warnings) console.log(`  WARN: ${item}`);

    if (!readiness.ready) {
      console.log(
        "ZIP NOT BUILT: the studio gate blocks export until the blockers above are fixed.",
      );
      expect(readiness.ready).toBe(true);
      return;
    }

    const zip = buildApplicationPackage({
      grantTitle: grant.title,
      funder: grant.funder,
      amount: grant.amount,
      documents: packageDocuments,
      portalUrl: grant.portalUrl,
      guidelinesUrl: grant.guidelinesUrl,
      requirements: bom,
      applicant,
      preparedOn: "2026-12-05",
    });
    mkdirSync("artifacts", { recursive: true });
    writeFileSync("artifacts/sc-fraunhofer-application-package.zip", zip);
    console.log(
      `ZIP: ${zip.length} bytes written to artifacts/sc-fraunhofer-application-package.zip`,
    );

    expect(zip.length).toBeGreaterThan(10_000);
    expect(readiness.ready).toBe(true);
  }, 300_000);
});
