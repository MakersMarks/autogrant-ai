import { describe, expect, it } from "vitest";
import {
  classifyIntakeWithRules,
  findIntakeSlot,
  hardUnrelatedRejection,
  intakeContentRejection,
  intakeSlotCatalog,
  parseAiIntakeClassification,
  unreadableIntakeAnalysis,
  type IntakeProfile,
} from "@/lib/ai/intake-classification";

const profile: IntakeProfile = {
  entityType: "LLC",
  lifecycleStage: "Established Operating Business",
  industry: "Software",
  projectName: "Neighborhood scheduling",
  fundingPurpose: "Hire a first employee",
};

const EIN_TEXT = `IRS Employer Identification Number
CP 575 A
This letter confirms the employer identification number for the business.
EIN: 12-3456789
The taxpayer named above is responsible for filing business tax returns.
Revenue and payroll records are maintained by the company.`;

describe("Vault document relevance", () => {
  it("rejects a recipe even when the upload description says it is important", () => {
    const text = `Grandma's banana bread recipe
Ingredients: 2 cups flour, 1 teaspoon baking soda, 3 ripe bananas, 1 cup sugar.
Preheat the oven to 350 degrees. Bake for 55 minutes. Servings: 8.
This is my favorite family recipe and I make it every holiday.`;
    const rejection = hardUnrelatedRejection(
      text,
      "banana_bread.pdf",
      "This is our business plan.",
    );
    expect(rejection).toMatch(/recipe/iu);
    const analysis = classifyIntakeWithRules(
      { text, fileName: "banana_bread.pdf", description: "A family recipe", profile },
      text.length,
    );
    expect(analysis.relevant).toBe(false);
    expect(analysis.rejectionReason).toMatch(/doesn't look like business|recipe/iu);
  });

  it("accepts an EIN letter and routes it to the EIN slot", () => {
    const analysis = classifyIntakeWithRules(
      {
        text: EIN_TEXT,
        fileName: "IRS_CP575_EIN_Letter.pdf",
        description: "Our EIN confirmation letter for grant applications.",
        profile,
      },
      EIN_TEXT.length,
    );
    expect(analysis.relevant).toBe(true);
    expect(analysis.slotKey).toBe("ein");
    expect(analysis.destinationLabel).toMatch(/EIN/iu);
    expect(analysis.purpose).toMatch(/employer identification/iu);
  });

  it("accepts a financial statement and routes it to financial evidence", () => {
    const text = `Profit and loss statement for the business.
Revenue: $125,000. Expenses: $80,000. Net profit: $45,000.
Balance sheet: cash $20,000; equipment $15,000; liabilities $5,000.`;
    const analysis = classifyIntakeWithRules(
      {
        text,
        fileName: "2025_Financial_Statement.xlsx",
        description: "Year-to-date financial statement for our funding application.",
        profile,
      },
      text.length,
    );
    expect(analysis.relevant).toBe(true);
    expect(analysis.slotKey).toBe("financial_statement");
  });

  it("rejects readable text that has no business or grant context", () => {
    const text =
      "The quick brown fox jumps over the lazy dog. A short paragraph about a walk in the park.";
    const analysis = classifyIntakeWithRules(
      { text, fileName: "notes.txt", description: "Some notes", profile },
      text.length,
    );
    expect(analysis.relevant).toBe(false);
    expect(analysis.rejectionReason).toMatch(/doesn't clearly align/iu);
  });

  it("rejects random text even when the filename and description claim it is a business plan", () => {
    const text =
      "The quick brown fox jumps over the lazy dog. A short paragraph about a walk in the park.";
    const analysis = classifyIntakeWithRules(
      {
        text,
        fileName: "Business_Plan.txt",
        description: "This is our business plan and should be used for the grant.",
        profile,
      },
      text.length,
    );
    expect(analysis.relevant).toBe(false);
    expect(analysis.documentType).toBe("Unverified document");
  });

  it("rejects random text even when a Vault type was selected", () => {
    const text =
      "The quick brown fox jumps over the lazy dog. A short paragraph about a walk in the park.";
    const analysis = classifyIntakeWithRules(
      {
        text,
        fileName: "notes.txt",
        description: "Some notes",
        profile,
        preferredSlotKey: "ein",
      },
      text.length,
    );
    expect(analysis.relevant).toBe(false);
  });

  it("rejects unrelated material even when it contains generic business words", () => {
    const cases = [
      "Chapter One. The family business was quiet that morning. Another business had opened across town. I turned the page of my novel.",
      "Homework assignment. This project asks you to describe a project. Your project should be three pages. The syllabus explains the project.",
      "Vacation itinerary. Monday: flight to the coast. Tuesday: hotel booking and a business tour. Wednesday: project visit and beach.",
      "Family recipe. Ingredients: flour and sugar. This is the business of baking at our restaurant business. Preheat and bake.",
    ];
    for (const text of cases) {
      expect(
        intakeContentRejection(text, "document.txt", "This is a business plan for the grant."),
      ).toMatch(/doesn't look like business|doesn't contain enough business/iu);
    }
  });

  it("applies the same content gate at save time", () => {
    expect(
      intakeContentRejection(
        "The quick brown fox jumps over the lazy dog.",
        "Business_Plan.txt",
        "Our business plan for the grant.",
      ),
    ).toMatch(/doesn't contain enough business/iu);
    expect(
      intakeContentRejection(
        "Grandma's banana bread recipe. Ingredients: flour. Preheat the oven and bake.",
        "notes.txt",
        "A business document.",
      ),
    ).toMatch(/recipe/iu);
    expect(
      intakeContentRejection(EIN_TEXT, "IRS_CP575_EIN_Letter.pdf", "Our EIN confirmation letter."),
    ).toBeNull();
  });

  it("rejects a single unrelated signal with no business evidence", () => {
    const text = "Grandma's famous banana bread recipe. Bake until golden.";
    const analysis = classifyIntakeWithRules(
      {
        text,
        fileName: "document.txt",
        description: "Our business plan for the grant application.",
        profile,
      },
      text.length,
    );
    expect(analysis.relevant).toBe(false);
    expect(analysis.rejectionReason).toMatch(/recipe/iu);
  });

  it("accepts a sparse photo ID when the readable text identifies it", () => {
    const text =
      "Driver's license. Name: Jordan Lee. State: Iowa. Date of birth: 01/01/1990. Expiration date: 01/01/2030.";
    const analysis = classifyIntakeWithRules(
      {
        text,
        fileName: "photo.jpg",
        description: "Founder photo ID for identity verification.",
        profile,
        preferredSlotKey: "photo_id",
      },
      text.length,
    );
    expect(analysis.relevant).toBe(true);
    expect(analysis.slotKey).toBe("photo_id");
  });

  it("routes a generic-named document from its readable contents", () => {
    const text = `Business plan for a neighborhood farm.\nMarket analysis: local restaurants and families.\nMilestones: launch in spring and reach 50 customers.\nRevenue and budget projections are included.`;
    const analysis = classifyIntakeWithRules(
      {
        text,
        fileName: "Audit_Plan.txt",
        description: "Our plan for the grant.",
        profile,
      },
      text.length,
    );
    expect(analysis.relevant).toBe(true);
    expect(analysis.slotKey).toBe("business_plan");
    expect(analysis.documentType).toMatch(/Business Plan/iu);
  });

  it("accepts a plain award notification as grant evidence", () => {
    const text =
      "Congratulations! You have been selected to receive a $50,000 grant award. The award letter confirms the funding and next steps.";
    expect(intakeContentRejection(text, "notice.txt", "Our award notice.")).toBeNull();
    const analysis = classifyIntakeWithRules(
      {
        text,
        fileName: "notice.txt",
        description: "Our award notice.",
        profile,
      },
      text.length,
    );
    expect(analysis.relevant).toBe(true);
  });

  it("builds a catalog with a safe other destination", () => {
    const catalog = intakeSlotCatalog(profile);
    expect(catalog.some((slot) => slot.key === "ein")).toBe(true);
    expect(findIntakeSlot(catalog, "not-a-real-slot").key).toBe("other");
  });
});

describe("AI classification parser", () => {
  it("maps a label back to an allowed slot key and keeps the purpose", () => {
    const parsed = parseAiIntakeClassification(
      JSON.stringify({
        relevant: true,
        confidence: 0.91,
        documentType: "IRS EIN confirmation letter",
        slotKey: "EIN Confirmation Letter (CP 575)",
        categoryTag: "legal_tax",
        purpose: "Proves the federal tax ID for grant registrations.",
        summary: "The letter confirms the business EIN and taxpayer name.",
      }),
      {
        text: EIN_TEXT,
        fileName: "ein-letter.pdf",
        description: "Our EIN letter.",
        profile,
      },
      EIN_TEXT.length,
      false,
    );
    expect(parsed?.relevant).toBe(true);
    expect(parsed?.slotKey).toBe("ein");
    expect(parsed?.categoryTag).toBe("legal_tax");
    expect(parsed?.method).toBe("ai");
  });

  it("keeps an AI rejection and its plain-language reason", () => {
    const parsed = parseAiIntakeClassification(
      JSON.stringify({
        relevant: false,
        confidence: 0.88,
        documentType: "Recipe",
        slotKey: "other",
        categoryTag: null,
        purpose: "None",
        summary: "A recipe.",
        rejectionReason: "This is a recipe, not business or grant evidence.",
      }),
      { text: "recipe", fileName: "recipe.pdf", description: "Recipe", profile },
      6,
      false,
    );
    expect(parsed?.relevant).toBe(false);
    expect(parsed?.rejectionReason).toMatch(/recipe/iu);
  });

  it("returns null for malformed provider output", () => {
    expect(
      parseAiIntakeClassification(
        "I think this is relevant.",
        { text: EIN_TEXT, fileName: "ein.pdf", description: "EIN", profile },
        EIN_TEXT.length,
        false,
      ),
    ).toBeNull();
  });

  it("creates a visible unreadable result", () => {
    const result = unreadableIntakeAnalysis("This scanned PDF has no text layer.");
    expect(result.relevant).toBe(false);
    expect(result.unreadable).toBe(true);
    expect(result.rejectionReason).toMatch(/scanned PDF/iu);
  });
});
