import { describe, expect, it } from "vitest";
import { documentFactUpdate, extractDocumentFacts } from "@/lib/document-facts";

const EIN_LETTER = [
  "Internal Revenue Service",
  "Employer Identification Number (EIN): 12-3456789",
  "Legal Name: Greenville Bakery LLC",
  "Business Address: 118 Main Street, Greenville, SC 29601",
];

describe("extractDocumentFacts", () => {
  it("reads the identity facts an EIN letter prints", () => {
    const facts = extractDocumentFacts(EIN_LETTER.join("\n"));
    const byKey = Object.fromEntries(facts.map((fact) => [fact.key, fact.value]));
    expect(byKey["ein"]).toBe("12-3456789");
    expect(byKey["legal_name"]).toBe("Greenville Bakery LLC");
    expect(byKey["business_address"]).toBe("118 Main Street, Greenville, SC 29601");
    expect(facts.find((fact) => fact.key === "ein")?.evidence).toContain("12-3456789");
  });

  it("reads a UEI, a formation date, a state and a NAICS code", () => {
    const facts = extractDocumentFacts(
      [
        "Date of formation: 03/14/2019",
        "State of formation: South Carolina",
        "NAICS code: 311811",
        "Unique Entity ID: ZQ9K8L7M6N5P",
      ].join("\n"),
      { now: new Date("2026-12-12T00:00:00Z") },
    );
    const byKey = Object.fromEntries(facts.map((fact) => [fact.key, fact.value]));
    expect(byKey["formation_date"]).toBe("2019-03-14");
    expect(byKey["state_of_formation"]).toBe("SC");
    expect(byKey["naics_code"]).toBe("311811");
    expect(byKey["uei"]).toBe("ZQ9K8L7M6N5P");
    expect(facts.find((fact) => fact.key === "uei")?.evidence).toContain("ZQ9K8L7M6N5P");
  });

  it("reads an EIN with no hyphen, with an EID label, or on the next line", () => {
    const idFormats = [
      "EID 123456789",
      "Employer ID: 12 3456789",
      "Federal Tax ID 12–3456789",
      "EIN\n98-7654321",
    ];
    expect(extractDocumentFacts(idFormats[0]!)[0]?.value).toBe("12-3456789");
    expect(extractDocumentFacts(idFormats[1]!)[0]?.value).toBe("12-3456789");
    expect(extractDocumentFacts(idFormats[2]!)[0]?.value).toBe("12-3456789");
    const nextLine = extractDocumentFacts(idFormats[3]!)[0];
    expect(nextLine?.value).toBe("98-7654321");
    expect(nextLine?.evidence).toContain("98-7654321");
  });

  it("reads an IRS letter layout with the name, EIN label and address on their own lines", () => {
    const facts = extractDocumentFacts(
      [
        "GREENVILLE BAKERY LLC",
        "Employer Identification Number:",
        "12-3456789",
        "Street address, city, state, and ZIP code",
        "118 Main Street, Greenville, SC 29601",
      ].join("\n"),
    );
    const byKey = Object.fromEntries(facts.map((fact) => [fact.key, fact.value]));
    expect(byKey["legal_name"]).toBe("GREENVILLE BAKERY LLC");
    expect(byKey["ein"]).toBe("12-3456789");
    expect(byKey["business_address"]).toBe("118 Main Street, Greenville, SC 29601");
  });

  it("counts months in business from a founded date", () => {
    const facts = extractDocumentFacts("Founded: March 14, 2019", {
      now: new Date("2026-12-12T00:00:00Z"),
    });
    const months = facts.find((fact) => fact.key === "months_in_business");
    expect(months?.numberValue).toBe(93);
    const formed = facts.find((fact) => fact.key === "formation_date");
    expect(formed?.value).toBe("2019-03-14");
  });

  it("reads labelled revenue and employee counts", () => {
    const facts = extractDocumentFacts(["Total revenue: $480,000", "Employees: 12"].join("\n"));
    const byKey = Object.fromEntries(facts.map((fact) => [fact.key, fact.value]));
    expect(byKey["annual_revenue"]).toBe("$480,000");
    expect(byKey["employee_count"]).toBe("12");
  });

  it("does not turn a forecast, a grant request or a bare year into a fact", () => {
    const facts = extractDocumentFacts(
      [
        "Annual revenue projected: $120,000",
        "Grant requested: $50,000",
        "Date of formation: 2019",
      ].join("\n"),
    );
    expect(facts.map((fact) => fact.key)).toEqual([]);
  });

  it("returns nothing for text that prints no fact", () => {
    expect(extractDocumentFacts("We help neighbours find fresh food.")).toEqual([]);
  });
});

describe("documentFactUpdate", () => {
  const facts = extractDocumentFacts(
    ["Legal Name: Greenville Bakery LLC", "Employer Identification Number (EIN): 12-3456789"].join(
      "\n",
    ),
  );

  it("fills an empty column the profile row has and skips a missing one", () => {
    const result = documentFactUpdate(facts, { legal_name: null });
    expect(result.update).toEqual({ legal_name: "Greenville Bakery LLC" });
    expect(result.applied.map((fact) => fact.key)).toEqual(["legal_name"]);
    expect(result.kept).toEqual([]);
  });

  it("fills an empty text field and keeps a filled one", () => {
    const result = documentFactUpdate(facts, { legal_name: "  ", ein: "98-7654321" });
    expect(result.update).toEqual({ legal_name: "Greenville Bakery LLC" });
    expect(result.applied.map((fact) => fact.key)).toEqual(["legal_name"]);
    expect(result.kept.map((fact) => fact.key)).toEqual(["ein"]);
  });

  it("writes nothing when the database has not added the columns", () => {
    const result = documentFactUpdate(facts, { location: "Greenville, SC" });
    expect(result.update).toEqual({});
    expect(result.applied).toEqual([]);
  });

  it("never replaces a value the applicant already saved", () => {
    const result = documentFactUpdate(facts, {
      legal_name: "Bakery Holdings LLC",
      ein: "98-7654321",
    });
    expect(result.update).toEqual({});
    expect(result.applied).toEqual([]);
  });
});
