import { describe, expect, it } from "vitest";
import { documentAdvice, documentHelp, documentsAwayNote } from "@/lib/grants/document-advice";

describe("document advice", () => {
  it("names a real way to get a common document", () => {
    expect(documentAdvice("w9")).toContain("W-9");
    expect(documentAdvice("EIN")).toContain("IRS");
    expect(documentAdvice("vendor_quote")).toContain("quote");
  });

  it("says nothing when the key is unknown", () => {
    expect(documentAdvice("mystery_document")).toBeNull();
  });

  it("hides the SAM.gov document prompt from the UI", () => {
    expect(documentAdvice("sam_registration_record")).toBeNull();
    expect(documentHelp("sam_registration_record")).toBeNull();
  });

  it("calls a one or two document gap close and names the documents", () => {
    expect(documentsAwayNote(["w9"])).toContain("1 document");
    expect(documentsAwayNote(["w9"])).toContain("W-9");
    expect(documentsAwayNote(["w9", "business_plan"])).toContain("2 documents");
    expect(documentsAwayNote(["w9", "business_plan"])).toContain("Business Plan");
  });

  it("does not call a wide gap close", () => {
    expect(documentsAwayNote([])).toBeNull();
    expect(documentsAwayNote(["w9", "business_plan", "tax_returns"])).toBeNull();
  });
});
