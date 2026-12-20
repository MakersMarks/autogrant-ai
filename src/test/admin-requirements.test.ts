import { describe, expect, it } from "vitest";
import {
  extractAdministrativeRequirements,
  extractAdministrativeRequirementsReport,
  extractLimitStatements,
} from "@/lib/grants/admin-requirements";

const notice = `
2026 COMMUNITY BUSINESS GRANT PROGRAM

1. Eligibility Requirements
Applicants must be a for-profit small business registered in the state with fewer than 50 employees.

2. Required Attachments
Upload a W-9, a current business license, and the most recent tax return as PDF files. Files must be under 10 MB.

3. Application Formatting
The project narrative must be no more than 10 pages, double-spaced, in 12-point Times New Roman font with one-inch margins. Do not exceed 5,000 words.

4. Budget
A 25% cash match is required. Indirect costs are capped at the 10% de minimis rate.

5. Registration
Applicants must have an active SAM.gov registration and a Unique Entity ID before applying.

6. Submission
Submit the complete application through the online portal no later than March 15, 2027. A signed certification by an authorized representative is required.
`;

describe("extractAdministrativeRequirements", () => {
  const found = extractAdministrativeRequirements(notice);

  it("finds lengths, formatting, attachments, budget rules, registrations, and deadlines", () => {
    const categories = new Set(found.map((item) => item.category));
    for (const category of [
      "length",
      "format",
      "attachment",
      "budget",
      "registration",
      "deadline",
      "eligibility",
      "submission",
    ]) {
      expect(categories).toContain(category);
    }
    const labels = found.map((item) => item.label).join("\n");
    expect(labels).toContain("Page limit: 10 pages");
    expect(labels).toContain("Word limit: 5,000 words");
    expect(labels).toContain("Required font: Times New Roman");
    expect(labels).toContain("File format: PDF");
    expect(labels).toContain("Match requirement: 25%");
    expect(labels).toContain("Registration: SAM.gov");
    expect(found.some((item) => /W-9/u.test(item.requirement))).toBe(true);
    expect(found.some((item) => /March 15, 2027/u.test(item.requirement))).toBe(true);
  });

  it("quotes the source exactly", () => {
    for (const item of found) {
      expect(notice).toContain(item.evidenceQuote);
      expect(item.requirement.length).toBeGreaterThan(0);
      expect(item.offset).toBeGreaterThanOrEqual(0);
    }
  });

  it("does not invent requirements from unrelated prose", () => {
    const menu = `
      Our bakery opens at 7am. We sell sourdough, rye, and pastries.
      The owner enjoys hiking on weekends and reading mystery novels.
      Gift cards are available at the counter.
    `;
    expect(extractAdministrativeRequirements(menu)).toEqual([]);
  });

  it("is deterministic across runs", () => {
    expect(extractAdministrativeRequirements(notice)).toEqual(found);
  });

  it("attaches a source URL when one is supplied", () => {
    const withUrl = extractAdministrativeRequirements(notice, {
      sourceUrl: "https://example.gov/nofo",
    });
    expect(withUrl[0]?.sourceUrl).toBe("https://example.gov/nofo");
  });

  it("reports when the display cap drops findings instead of pretending it is complete", () => {
    const report = extractAdministrativeRequirementsReport(notice, { maxPerCategory: 1 });
    expect(report.capped).toBe(true);
    expect(report.items.length).toBeLessThan(found.length);
    expect(extractAdministrativeRequirementsReport(notice).capped).toBe(false);
  });
});

describe("real non-federal notice coverage", () => {
  it("reads the Verizon Digital Ready verification documents and course deadline", () => {
    const verizon = `
Verizon Small Business Digital Ready $10,000 national grant
To be eligible to apply, you must:
* Complete any combination of two courses, virtual events, or in-person events on the Digital Ready platform between January 1, 2026 - December 7, 2026 to unlock the grant application.
* Be a for-profit business based in the U.S., Puerto Rico, or the U.S. Virgin Islands. Nonprofits are not eligible to apply.
* Be 18 years of age or older.
* Be able to share and provide proper business and financial verification documentation (W-9s, ACH) if selected as a finalist.
If your business is selected as a finalist, additional documentation will be required, including verification information such as date of birth, SSN, TIN/ITIN, EIN, W-9, and appropriate banking information in order to receive funds via ACH if awarded.
`;
    const items = extractAdministrativeRequirements(verizon, {
      sourceUrl: "https://digitalready.verizonwireless.com/funding/details",
    });
    const text = items.map((item) => `${item.label} ${item.requirement}`).join("\n");

    expect(text).toMatch(/December 7, 2026/u);
    expect(text).toMatch(/W-9/u);
    expect(text).toMatch(/ACH/u);
    expect(text).toMatch(/EIN/u);
    expect(items.every((item) => verizon.includes(item.evidenceQuote))).toBe(true);
  });
});

describe("limit subjects", () => {
  it("names the document a limit applies to", () => {
    const items = extractAdministrativeRequirements(
      "A Project Management Plan must be provided as a separate PDF and must not exceed 3 pages.",
    );
    const label = items.find((item) => item.category === "length")?.label ?? "";
    expect(label).toContain("3 pages");
    expect(label).toContain("Project Management Plan");
  });
});

describe("common page-limit formats", () => {
  it("reads parenthesized and colon page limits with their subject", () => {
    const statements = extractLimitStatements(
      "Research Strategy: 6 pages.\nBudget Justification (4 pages).",
    );
    expect(statements.map((item) => [item.subject, item.value])).toEqual(
      expect.arrayContaining([
        ["Research Strategy", 6],
        ["Budget Justification", 4],
      ]),
    );
  });

  it("reads a page range and metric margin, and does not treat a country name as a font", () => {
    const text =
      "The Republic of Georgia is a country. The narrative is limited to 3-5 pages, double-spaced, utilizing a 12-point font and a 1-inch (2.54 cm) margin.";
    const items = extractAdministrativeRequirements(text);
    const labels = items.map((item) => item.label).join("\n");

    expect(labels).toContain("Page limit: 5 pages (range 3-5)");
    expect(labels).toContain("Margin requirement");
    expect(labels).toContain("Font size: 12 point");
    expect(labels).not.toContain("Required font");
    const statements = extractLimitStatements(text);
    expect(statements.some((item) => item.value === 5 && item.unit === "pages")).toBe(true);
  });
});
