import { describe, expect, it } from "vitest";
import { documentAdvice, documentsAwayNote } from "@/lib/grants/document-advice";

describe("document advice", () => {
  it("names a real way to get a common document", () => {
    expect(documentAdvice("w9")).toContain("W-9");
    expect(documentAdvice("EIN")).toContain("IRS");
    expect(documentAdvice("vendor_quote")).toContain("quote");
  });

  it("says nothing when the key is unknown", () => {
    expect(documentAdvice("mystery_document")).toBeNull();
  });

  it("calls a one or two document gap close", () => {
    expect(documentsAwayNote(["w9"])).toContain("1 document");
    expect(documentsAwayNote(["w9", "business_plan"])).toContain("2 documents");
  });

  it("does not call a wide gap close", () => {
    expect(documentsAwayNote([])).toBeNull();
    expect(documentsAwayNote(["w9", "business_plan", "tax_returns"])).toBeNull();
  });
});
