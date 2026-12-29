import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { buildApplicationPackage, createBudgetCsv, createPdf } from "@/lib/application-package";
import { grantRequirementBOMSchema } from "@/lib/ai/rfp-parser";
import { calculateBudget, type BudgetInput } from "@/lib/budget";
import { extractDocumentText } from "@/lib/ai/documents.server";

describe("application package export", () => {
  it("creates editable DOCX drafts and includes explicit review limitations", () => {
    const archive = unzipSync(
      buildApplicationPackage({
        grantTitle: "Community Grant",
        funder: "Example Funder",
        amount: "Check current cycle",
        portalUrl: "https://example.gov/apply",
        guidelinesUrl: "https://example.gov/nofo",
        applicant: {
          name: "Makers Marks LLC",
          projectName: "AutoGrant",
          email: "founder@example.com",
          phone: "555-555-5555",
          entityType: "Sole Proprietor",
          industry: "Software",
          sector: "ST - Science & Technology (SBIR/STTR)",
          lifecycleStage: "Idea / Pre-Launch",
          location: "123 Main St, Davenport, Scott County, IA 52801",
          fundingGoal: "10000",
          fundingPurpose: "Equipment",
          demographics: ["Veteran-Owned"],
        },
        documents: [
          {
            fileName: "Need Narrative.txt",
            sections: [{ title: "Project Need", body: "A community needs this project." }],
          },
        ],
        attachments: [
          {
            fileName: "EIN verification.pdf",
            bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
          },
        ],
        requirements: {
          grantId: "grant-1",
          grantTitle: "Community Grant",
          formatting: { submissionMedium: "pdf_upload", pageLimit: 5 },
          aiDraftableDocuments: [
            {
              documentType: "institutional",
              requiredHeadings: ["Project Need"],
              fileFormats: ["PDF"],
            },
          ],
          userRequiredEvidence: [
            {
              evidenceId: "quote",
              name: "Vendor quote",
              category: "vendor_quote",
              isMandatory: true,
              reason: "The notice requires a cost quote.",
              evidenceQuote: "Applicants must upload a vendor quote.",
              sourceUrl: "https://example.gov/nofo",
              autoMatchVaultTag: "vendor_quote",
              fileFormats: ["PDF"],
            },
          ],
          extractionStatus: "partial",
          guidelinesUrl: "https://example.gov/nofo",
          extractedPrompts: [
            {
              question: "Describe the expected measurable outcomes.",
              evidenceQuote: "Applicants must describe measurable outcomes.",
              sourceUrl: "https://example.gov/nofo",
              maxWords: 250,
            },
          ],
          rubricCriteria: [
            {
              criterion: "Project outcomes",
              evidenceQuote: "Outcomes receive 30 points.",
              sourceUrl: "https://example.gov/nofo",
              weightPercent: 30,
            },
          ],
        },
      }),
    );
    const document = unzipSync(archive["narratives/Need_Narrative.docx"]!);

    expect(strFromU8(document["word/document.xml"]!)).toContain("Project Need");
    expect(strFromU8(document["word/document.xml"]!)).toContain("A community needs this project.");
    expect(strFromU8(archive["narratives/Need_Narrative.pdf"]!)).toContain("%PDF-1.4");
    expect(strFromU8(archive["narratives/Need_Narrative.txt"]!)).toContain(
      "A community needs this project.",
    );
    expect(strFromU8(archive["requirements/compliance-checklist.txt"]!)).toContain("Vendor quote");
    expect(strFromU8(archive["requirements/compliance-checklist.txt"]!)).toContain("formats: PDF");
    expect(strFromU8(archive["requirements/compliance-checklist.txt"]!)).toContain(
      "Applicants must upload a vendor quote.",
    );
    expect(strFromU8(archive["requirements/compliance-checklist.txt"]!)).toContain(
      "Describe the expected measurable outcomes.",
    );
    expect(strFromU8(archive["requirements/compliance-checklist.txt"]!)).toContain(
      "Outcomes receive 30 points.",
    );
    expect(strFromU8(archive["requirements/compliance-checklist.txt"]!)).toContain(
      "Verify exact prompt wording and rubric weights directly in the funder's official guidelines before submitting.",
    );
    const withinLimit = strFromU8(archive["requirements/formatting-report.txt"]!);
    expect(withinLimit).toContain("Page limit: 5");
    expect(withinLimit).toContain("narratives/Need_Narrative.pdf: 1 page(s), 7 words");
    expect(withinLimit).toContain("No generated PDF exceeds the stated limit.");
    expect(withinLimit).not.toContain("exceeds the 5-page limit");
    expect(strFromU8(archive["submission-checklist.txt"]!)).toContain("https://example.gov/apply");
    expect(strFromU8(archive["submission-checklist.txt"]!)).toContain("https://example.gov/nofo");
    expect(strFromU8(archive["README.txt"]!)).toContain("HOW TO USE THIS PACKAGE");
    expect(strFromU8(archive["README.txt"]!)).toContain("requirements/action-list.txt");
    expect(strFromU8(archive["README.txt"]!)).not.toContain("SF-424");
    expect(Array.from(archive["vault/Attachment1_EIN_verification.pdf"]!)).toEqual([0x25, 0x50, 0x44, 0x46]);

    const profile = strFromU8(archive["applicant-profile.txt"]!);
    expect(profile).toContain("City: Davenport");
    expect(profile).toContain("State: Iowa");
    expect(profile).toContain("ZIP: 52801");
    expect(profile).toContain("County/parish/borough: Scott County");
    expect(profile).toContain("Funding purpose: Equipment");
    expect(profile).toContain("Veteran-Owned");

    expect(strFromU8(archive["submission-checklist.txt"]!)).toContain(
      "Applicant: Makers Marks LLC",
    );
    expect(strFromU8(archive["submission-checklist.txt"]!)).toContain(
      "Location: 123 Main St, Davenport, Scott County, IA 52801",
    );

    const cover = strFromU8(archive["cover/cover-page.pdf"]!);
    expect(cover).toContain("%PDF-1.4");
    expect(cover).toContain("Davenport");
    expect(cover).toContain("Iowa");
    expect(cover).toContain("AutoGrant");
    const coverText = strFromU8(archive["cover/cover-page.txt"]!);
    expect(coverText).toContain("Reviewer-facing documents, in filing order");
    expect(coverText).toContain("cover/cover-letter.pdf");
    expect(coverText).toContain("cover/cover-sheet.pdf");
    expect(coverText).toContain("narratives/");
    expect(coverText).toContain("README.txt");
    expect(coverText).not.toContain("applicant-reviewed");
    // The TXT and PDF versions of the contents page must list the same documents.
    const contentsPdf = strFromU8(archive["cover/cover-page.pdf"]!);
    for (const path of ["cover/cover-letter.pdf", "cover/cover-sheet.pdf"]) {
      expect(contentsPdf).toContain(path);
      expect(coverText).toContain(path);
    }

    // A professional package opens with a letter and a signature-ready face sheet.
    const letter = strFromU8(archive["cover/cover-letter.pdf"]!);
    expect(letter).toContain("Dear Members of the Selection Committee");
    expect(letter).toContain("Sincerely");
    expect(letter).toContain("Enclosures:");
    expect(letter).toContain("Makers Marks LLC");
    expect(letter).not.toContain("Not provided");
    // "Check current cycle" is a status label, not an amount: the letter asks for
    // support instead of printing the label as the request.
    expect(letter).not.toContain("requesting Check current cycle");
    expect(letter).toContain("I am requesting");
    expect(letter).toContain("I am a sole proprietor based in Davenport, Iowa.");
    expect(archive["cover/cover-letter.docx"]).toBeDefined();
    const letterDocx = unzipSync(archive["cover/cover-letter.docx"]!);
    expect(strFromU8(letterDocx["word/document.xml"]!)).toContain("Dear Members");
    const sheet = strFromU8(archive["cover/cover-sheet.pdf"]!);
    expect(sheet).toContain("APPLICATION COVER SHEET");
    expect(sheet).toContain("Signature of authorized representative");

    // Internal review notes live in a separate action list, not in reviewer documents.
    const actions = strFromU8(archive["requirements/action-list.txt"]!);
    expect(actions).toContain("APPLICANT ACTION LIST (INTERNAL");
    expect(actions).toContain("Eligibility and program checks");
    expect(actions).toContain("Confirm the program is open");

    // Reviewer documents carry a running header and page numbers.
    expect(letter).toContain("Page 1 of");
  });

  it("sanitizes every exported file name with the playbook's naming rule", () => {
    const archive = unzipSync(
      buildApplicationPackage({
        grantTitle: "Community Grant",
        funder: "Example Funder",
        amount: "$5,000",
        fileNaming: { separator: "-", example: "Attachment1_ProjectNarrative.pdf" },
        documents: [
          {
            fileName: "Need & Plan #1.docx",
            sections: [{ title: "Need", body: "A real need." }],
          },
        ],
        attachments: [
          {
            fileName: "Vendor Quote & W-9 #2.pdf",
            bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
          },
        ],
      }),
    );
    const names = Object.keys(archive);
    expect(names).toContain("narratives/Need-Plan-1.pdf");
    expect(names).toContain("narratives/Need-Plan-1.docx");
    expect(names).toContain("vault/Attachment1-Vendor-Quote-W-9-2.pdf");
    expect(names.every((name) => !/[\s&#?]/u.test(name))).toBe(true);
  });

  it("renders markdown tables as real tables and highlights evidence notes in DOCX", () => {
    const archive = unzipSync(
      buildApplicationPackage({
        grantTitle: "Community Grant",
        funder: "Example Funder",
        amount: "$5,000",
        documents: [
          {
            fileName: "Work Plan",
            sections: [
              {
                title: "Work plan",
                body: [
                  "The project runs for two months.",
                  "",
                  "| Month | Activity | Deliverable |",
                  "| --- | --- | --- |",
                  "| 1 | Build the prototype | Working build |",
                  "| 2 | Test with users | Findings report |",
                  "",
                  "[Needs evidence: signed vendor quote]",
                ].join("\n"),
              },
            ],
          },
        ],
      }),
    );
    const pdf = strFromU8(archive["narratives/Work_Plan.pdf"]!);
    expect(pdf).toContain("Month");
    expect(pdf).toContain("Deliverable");
    expect(pdf).not.toContain("| Month |");
    const docx = unzipSync(archive["narratives/Work_Plan.docx"]!);
    const xml = strFromU8(docx["word/document.xml"]!);
    expect(xml).toContain("<w:tbl>");
    expect(xml).toContain('<w:highlight w:val="yellow"/>');
    expect(xml).toContain("Build the prototype");
    expect(strFromU8(archive["requirements/action-list.txt"]!)).toContain("highlighted");
  });

  it("presents the budget as an aligned table with a basis of estimate", () => {
    const input: BudgetInput = {
      equipment: [],
      institutional: [
        {
          category: "Prototype development",
          basis: "Planning estimate: 120 hours at $75 per hour",
          amount: 9000,
          purpose: "Build the working prototype.",
          milestone: "Months 1-6.",
        },
      ],
      awardCeiling: 10000,
      costSharingPercentage: 10,
    };
    const archive = unzipSync(
      buildApplicationPackage({
        grantTitle: "Community Grant",
        funder: "Example Funder",
        amount: "$10,000",
        documents: [],
        budget: { input, calculation: calculateBudget(input) },
        applicant: { name: "Makers Marks LLC", projectName: "AutoGrant" },
      }),
    );
    const pdf = strFromU8(archive["budget/budget.pdf"]!);
    expect(pdf).toContain("BUDGET AND BUDGET JUSTIFICATION");
    expect(pdf).toContain("Budget summary");
    expect(pdf).toContain("basis of estimate");
    expect(pdf).toContain("Amount requested");
    expect(pdf).toContain("Applicant cost share");
    expect(pdf).toContain("10%");
    expect(pdf).not.toContain("Institutional");
    const justification = strFromU8(archive["budget/budget-justification.txt"]!);
    // The justification heading uses the same cost name as the itemized table.
    expect(justification).toContain("Prototype development — $9,000.00");
    expect(justification).toContain("120 hours at $75 per hour");
    expect(justification).not.toContain("Institutional");
    expect(strFromU8(archive["requirements/action-list.txt"]!)).toContain("planning estimate");
    const csv = strFromU8(archive["budget/budget.csv"]!);
    expect(csv).toContain(
      '"Prototype development","Prototype development","Planning estimate: 120 hours at $75 per hour","1","9000"',
    );
    // The plain-text budget keeps paragraph breaks like the PDF and DOCX.
    expect(strFromU8(archive["budget/budget.txt"]!)).toContain(
      "\n\nPrototype development — $9,000.00\n\n",
    );
  });

  it("does not truncate a document name at a dot inside the name", () => {
    const archive = unzipSync(
      buildApplicationPackage({
        grantTitle: "Community Grant",
        funder: "Example Funder",
        amount: "$10,000",
        documents: [
          {
            fileName: "Plan for AutoGrant.ai",
            sections: [{ title: "Need", body: "A community needs this project." }],
          },
        ],
      }),
    );
    expect(archive["narratives/Plan_for_AutoGrant_ai.pdf"]).toBeDefined();
    expect(archive["narratives/Plan_for_AutoGrant_ai.txt"]).toBeDefined();
  });

  it("creates a readable, paginated PDF and reports unsupported glyphs rather than dropping them", async () => {
    const bytes = createPdf({
      fileName: "Project narrative.txt",
      sections: [{ title: "Need", body: `Founder’s story ${"details ".repeat(600)}` }],
    });
    const pdf = strFromU8(bytes);
    expect(pdf).toContain("%PDF-1.4");
    expect(pdf).toMatch(/\/Count 2\b/);
    expect(pdf).toContain("Page 2 of 2");
    expect(pdf).toContain("/BaseFont /Times-Roman");
    expect(pdf).toContain("1 0 0 1 72 720 Tm");
    expect(pdf).toContain("Page 1 of");
    expect(pdf).toContain("%%EOF");
    expect(await extractDocumentText(bytes, "application/pdf")).toContain("Founder’s story");

    expect(() =>
      createPdf({
        fileName: "Project.txt",
        sections: [{ title: "Need", body: "Unsupported emoji 🚀" }],
      }),
    ).toThrow(/does not support the character/);
  });

  it("writes a formatting report that flags a narrative over the stated limit", () => {
    const archive = unzipSync(
      buildApplicationPackage({
        grantTitle: "Page Limited Grant",
        funder: "Example Funder",
        amount: "Check current cycle",
        documents: [
          {
            fileName: "Project narrative.txt",
            sections: [{ title: "Need", body: `Founder’s story ${"details ".repeat(600)}` }],
          },
        ],
        requirements: grantRequirementBOMSchema.parse({
          grantId: "grant-pages",
          grantTitle: "Page Limited Grant",
          formatting: { submissionMedium: "pdf_upload", pageLimit: 1, wordCountLimit: 100 },
          aiDraftableDocuments: [],
          userRequiredEvidence: [],
        }),
      }),
    );

    const report = strFromU8(archive["requirements/formatting-report.txt"]!);
    expect(report).toContain("FORMATTING CHECK");
    expect(report).toContain("Page limit: 1");
    expect(report).toContain("Word limit: 100");
    expect(report).toContain("narratives/Project_narrative.pdf: 2 page(s), 603 words");
    expect(report).toContain("is 2 pages and exceeds the 1-page limit");
    expect(report).toContain("is 603 words and exceeds the 100-word limit");
    expect(report).toContain(
      "Page counts come from the generated PDF layout; confirm the final file in the funder's portal before submitting.",
    );
  });

  it("omits the formatting report when the notice states no limit", () => {
    const archive = unzipSync(
      buildApplicationPackage({
        grantTitle: "Unlimited Grant",
        funder: "Example Funder",
        amount: "Check current cycle",
        documents: [
          {
            fileName: "Project narrative.txt",
            sections: [{ title: "Need", body: "A community needs this project." }],
          },
        ],
        requirements: grantRequirementBOMSchema.parse({
          grantId: "grant-unlimited",
          grantTitle: "Unlimited Grant",
          formatting: { submissionMedium: "portal_text_fields" },
          aiDraftableDocuments: [],
          userRequiredEvidence: [],
        }),
      }),
    );

    expect(archive["requirements/formatting-report.txt"]).toBeUndefined();
  });

  it("uses the solicitation's required font in both the PDF and DOCX", () => {
    const archive = unzipSync(
      buildApplicationPackage({
        grantTitle: "Arial Grant",
        funder: "Example Funder",
        amount: "$1,000",
        documents: [
          {
            fileName: "Need Narrative.txt",
            sections: [{ title: "Project Need", body: "A community needs this project." }],
          },
        ],
        formatting: { fontFamily: "helvetica", fontSize: 12 },
      }),
    );
    const docx = unzipSync(archive["narratives/Need_Narrative.docx"]!);
    const docxXml = strFromU8(docx["word/document.xml"]!);
    expect(docxXml).toContain("Arial");
    expect(docxXml).toContain('w:sz w:val="24"');
    expect(strFromU8(archive["narratives/Need_Narrative.pdf"]!)).toContain("/BaseFont /Helvetica");
  });

  it("exports federal budget categories and neutralizes spreadsheet formula cells", () => {
    const input: BudgetInput = {
      track: "federal",
      federalCosts: {
        Personnel: 1000,
        "Fringe benefits": 0,
        Travel: 0,
        Equipment: 0,
        Supplies: 0,
        Contractual: 0,
        Construction: 0,
        "Other direct costs": 0,
        "Indirect costs": 0,
      },
      equipment: [],
      institutional: [],
      awardCeiling: null,
      costSharingPercentage: null,
    };
    const calculation = calculateBudget(input);
    const csv = createBudgetCsv(input, calculation);
    expect(csv).toContain('"Direct costs","Personnel"');
    const packageFiles = unzipSync(
      buildApplicationPackage({
        grantTitle: "Federal Grant",
        funder: "Federal Agency",
        amount: "$1,000",
        documents: [],
        budget: { input, calculation },
      }),
    );
    expect(strFromU8(packageFiles["budget/budget.pdf"]!)).toContain("%PDF-1.4");
    expect(strFromU8(packageFiles["budget/budget.csv"]!)).toContain('"Direct costs","Personnel"');

    const unsafe: BudgetInput = {
      ...input,
      track: "small_business",
      equipment: [{ vendor: "=IMPORTXML()", quantity: 1, unitCost: 10, freight: 0, tax: 0 }],
    };
    expect(createBudgetCsv(unsafe, calculateBudget(unsafe))).toContain('"\'=IMPORTXML()"');
  });

  it("omits an unknown award instead of printing it as prose", () => {
    const files = unzipSync(
      buildApplicationPackage({
        grantTitle: "Community Grant",
        funder: "Example Funder",
        amount: "Check current cycle",
        documents: [{ fileName: "Need.txt", sections: [{ title: "Need", body: "Body." }] }],
      }),
    );
    const letter = strFromU8(files["cover/cover-letter.txt"]!);
    expect(letter).not.toContain("Check current cycle");
    expect(letter).toContain("requesting support");
    expect(strFromU8(files["cover/cover-sheet.txt"]!)).not.toContain("Check current cycle");
    expect(strFromU8(files["README.txt"]!)).not.toContain("Amount requested:");
  });

  it("builds a package with no applicant details", () => {
    const files = unzipSync(
      buildApplicationPackage({
        grantTitle: "Community Grant",
        funder: "Example Funder",
        amount: "$5,000",
        documents: [],
      }),
    );
    expect(strFromU8(files["cover/cover-sheet.txt"]!)).toContain("Applicant");
    expect(strFromU8(files["cover/cover-letter.txt"]!)).toContain("$5,000");
    for (const path of [
      "README.txt",
      "submission-checklist.txt",
      "requirements/action-list.txt",
      "cover/cover-page.txt",
    ]) {
      expect(strFromU8(files[path]!)).not.toContain("highlighted");
    }
  });

  it("repeats table headers when a table continues on a new page", async () => {
    const rows = Array.from(
      { length: 60 },
      (_, index) => `| Row ${index + 1} | Detail ${index + 1} |`,
    );
    const pdf = createPdf({
      fileName: "Long Table",
      sections: [
        {
          title: "Work Plan",
          body: ["| Milestone | Deliverable |", "| --- | --- |", ...rows].join("\n"),
        },
      ],
    });
    const text = await extractDocumentText(pdf, "application/pdf");
    expect(text.match(/Deliverable/gu)?.length ?? 0).toBeGreaterThan(1);
  }, 20_000);

  it("never prints Markdown markers in the funder's copy", () => {
    const files = unzipSync(
      buildApplicationPackage({
        grantTitle: "Community Grant",
        funder: "Example Funder",
        amount: "$5,000",
        documents: [
          {
            fileName: "Need.txt",
            sections: [
              {
                title: "Project Need",
                body: [
                  "## Why this matters",
                  "**Twelve** families need care.",
                  "We serve *working parents* in Davenport.",
                  "- **Now** we wait [for the notice](https://example.org).",
                  "| Line | Cost |",
                  "| --- | --- |",
                  "| **Care** | $1,200 |",
                ].join("\n"),
              },
            ],
          },
        ],
      }),
    );
    const entry = Object.entries(files).find(
      ([name, bytes]) => name.endsWith(".txt") && strFromU8(bytes).includes("families need care"),
    );
    expect(entry).toBeDefined();
    const text = strFromU8(entry![1]);
    expect(text).toContain("Twelve families need care.");
    expect(text).toContain("We serve working parents in Davenport.");
    expect(text).toContain("Now we wait for the notice.");
    expect(text).toContain("Care");
    expect(text).not.toMatch(/\*\*|##|\]\(/u);
  });

  it("carries review notes into the internal action list", () => {
    const files = unzipSync(
      buildApplicationPackage({
        grantTitle: "Community Grant",
        funder: "Example Funder",
        amount: "$5,000",
        documents: [],
        reviewNotes: ["Confirm the applicant's legal business name before filing."],
      }),
    );
    expect(strFromU8(files["requirements/action-list.txt"]!)).toContain(
      "Confirm the applicant's legal business name before filing.",
    );
  });

  it("lists the documents named on the funder page in the package lists", () => {
    const files = unzipSync(
      buildApplicationPackage({
        grantTitle: "Community Grant",
        funder: "Example Funder",
        amount: "$5,000",
        documents: [],
        requiredDocuments: ["business_plan", "Copy of your W-9", "Vendor quote", "Grant proposal"],
        requirements: grantRequirementBOMSchema.parse({
          grantId: "grant-1",
          grantTitle: "Community Grant",
          formatting: { submissionMedium: "pdf_upload" },
          aiDraftableDocuments: [],
          userRequiredEvidence: [
            {
              evidenceId: "w9",
              name: "W-9 form",
              category: "license_permit",
              isMandatory: true,
              reason: "The notice requires a W-9.",
              evidenceQuote: "Submit a W-9.",
              sourceUrl: "https://example.gov/nofo",
              autoMatchVaultTag: "w9",
              fileFormats: ["PDF"],
            },
            {
              evidenceId: "quote",
              name: "Vendor quote",
              category: "vendor_quote",
              isMandatory: true,
              reason: "The notice requires a cost quote.",
              evidenceQuote: "Upload a vendor quote.",
              sourceUrl: "https://example.gov/nofo",
              autoMatchVaultTag: "vendor_quote",
            },
          ],
          extractionStatus: "partial",
          guidelinesUrl: "https://example.gov/nofo",
          extractedPrompts: [],
          rubricCriteria: [],
        }),
      }),
    );
    const actionList = strFromU8(files["requirements/action-list.txt"]!);
    expect(actionList).toContain("Documents to have ready");
    expect(actionList).toContain("- Business plan (required)");
    expect(actionList).toContain("- Copy of your W-9 (required) — PDF");
    expect(actionList).toContain("- Vendor quote (required)");
    expect(actionList).toContain("- Grant proposal (required)");
    // The notice's W-9 form and the page's W-9 are one file on the list.
    expect(actionList).not.toContain("- W-9 form");
    expect(actionList.match(/W-9/gu)).toHaveLength(1);
    const checklist = strFromU8(files["submission-checklist.txt"]!);
    expect(checklist).toContain("Documents the funder page asks for:");
    expect(checklist).toContain("- Business plan");
    const compliance = strFromU8(files["requirements/compliance-checklist.txt"]!);
    expect(compliance).toContain("Required documents named on the funder page:");
    expect(compliance).toContain("- Copy of your W-9");
  });
});
