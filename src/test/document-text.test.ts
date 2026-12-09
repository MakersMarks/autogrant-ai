import { describe, expect, it } from "vitest";
import {
  chunkDocumentSections,
  htmlToText,
  normalizeDocumentText,
  selectChunksForAi,
  splitDocumentSections,
} from "@/lib/grants/document-text";

const notice = [
  "2026 COMMUNITY BUSINESS GRANT PROGRAM",
  "",
  "1. Program Overview",
  "This program funds small businesses in the region. Applications are reviewed twice a year.",
  "",
  "2. Eligibility Requirements",
  "Applicants must be a for-profit small business registered in the state with fewer than 50 employees.",
  "",
  "3. Required Attachments",
  "Upload a W-9, a current business license, and the most recent tax return as PDF files.",
  "",
  "4. Application Formatting",
  "The project narrative must be no more than 10 pages, double-spaced, in 12-point Times New Roman font with one-inch margins.",
  "",
  "5. Submission",
  "Submit the complete application through the online portal no later than March 15, 2027.",
].join("\n");

describe("normalizeDocumentText", () => {
  it("keeps words while removing invisible characters and extra blank lines", () => {
    expect(normalizeDocumentText("  Hello\u00a0world\u200b\r\n\r\n\r\nNext  line  ")).toBe(
      "Hello world\n\nNext line",
    );
  });
});

describe("htmlToText", () => {
  it("removes scripts and navigation but keeps headings, list items, and entities", () => {
    const html = `<html><head><style>.x{}</style><script>alert(1)</script></head>
      <body><nav>Home | Grants</nav><h2>Eligibility &amp; Rules</h2>
      <p>Applicants must be a small business &lt;50 employees.</p>
      <ul><li>W-9</li><li>Tax return</li></ul>
      <footer>Copyright</footer></body></html>`;
    const text = htmlToText(html);
    expect(text).toContain("Eligibility & Rules");
    expect(text).toContain("<50 employees");
    expect(text).toContain("- W-9");
    expect(text).not.toContain("alert(1)");
    expect(text).not.toContain("Copyright");
  });
});

describe("splitDocumentSections", () => {
  it("finds headings and keeps exact source offsets", () => {
    const sections = splitDocumentSections(notice);
    expect(sections.length).toBeGreaterThanOrEqual(5);
    expect(sections.map((section) => section.heading)).toContain("4. Application Formatting");
    for (const section of sections) {
      expect(notice.slice(section.start, section.end).trim()).toBe(section.text);
    }
  });

  it("ignores a table-of-contents line with dot leaders", () => {
    const sections = splitDocumentSections(
      [
        "TABLE OF CONTENTS",
        "1.0 PROGRAM DESCRIPTION ................................................................ 3",
        "5.1 CRITERIA ............................................................................... 7",
        "1.0 PROGRAM DESCRIPTION",
        "This program funds rural businesses.",
      ].join("\n"),
    );
    const headings = sections.map((section) => section.heading);
    expect(headings.some((heading) => /\.{4,}/u.test(heading))).toBe(false);
    expect(headings).toContain("1.0 PROGRAM DESCRIPTION");
  });

  it("does not treat a wrapped numbered sentence as a heading", () => {
    const sections = splitDocumentSections(
      [
        "SCORING CRITERIA",
        "9. Work plan: Clearly articulates a well-thought-out approach to the",
        "proposed activities and the timeline.",
        "2.3.4 Project Narrative",
        "Describe the work plan.",
      ].join("\n"),
    );
    const headings = sections.map((section) => section.heading);
    expect(headings.some((heading) => /Work plan: Clearly/u.test(heading))).toBe(false);
    expect(headings).toContain("2.3.4 Project Narrative");
  });

  it("does not treat a street address or a year as a numbered heading", () => {
    const sections = splitDocumentSections(
      [
        "1400 Independence Avenue, SW, Mail Stop 9410",
        "Washington, DC 20250",
        "2026 Notice of Funding Opportunity",
        "This notice explains the program.",
      ].join("\n"),
    );
    const headings = sections.map((section) => section.heading);
    expect(headings).not.toContain("1400 Independence Avenue, SW, Mail Stop 9410");
    expect(headings).not.toContain("2026 Notice of Funding Opportunity");
    expect(headings).toContain("Document");
  });
});

describe("chunkDocumentSections", () => {
  it("chunks a long document without leaving gaps", () => {
    const long = Array.from(
      { length: 400 },
      (_, index) =>
        `Section ${index + 1}\nApplicants must submit a narrative of no more than ${
          5 + (index % 20)
        } pages through the online portal.`,
    ).join("\n\n");
    const sections = splitDocumentSections(long);
    const chunks = chunkDocumentSections(sections, { maxChars: 4_000, overlapChars: 300 });
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0]!.start).toBe(0);
    expect(chunks.at(-1)!.end).toBe(long.length);
    for (let index = 1; index < chunks.length; index += 1) {
      expect(chunks[index]!.start).toBeLessThanOrEqual(chunks[index - 1]!.end);
    }
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(4_000);
      expect(long.slice(chunk.start, chunk.end)).toContain(chunk.text.slice(0, 40));
    }
  });

  it("splits a single section that is larger than the chunk budget", () => {
    const text = `${"A very long paragraph about requirements. ".repeat(400)}`;
    const chunks = chunkDocumentSections(splitDocumentSections(text), {
      maxChars: 2_000,
      overlapChars: 100,
    });
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0]!.start).toBe(0);
    // Trailing whitespace is trimmed from section text, so the final offset can
    // be one or two characters short of the raw string length.
    expect(chunks.at(-1)!.end).toBeGreaterThanOrEqual(text.trimEnd().length - 2);
  });

  it("selects the most requirement-dense chunks while keeping document order", () => {
    const sections = [
      { heading: "Welcome", start: 0, end: 10, text: "Hello there." },
      {
        heading: "Evaluation Criteria",
        start: 10,
        end: 60,
        text: "Review criteria and application scoring requirements for applicants.",
      },
      { heading: "Appendix", start: 60, end: 80, text: "Glossary of terms used." },
    ];
    const chunks = chunkDocumentSections(sections, { maxChars: 80 });
    expect(chunks).toHaveLength(3);
    const selection = selectChunksForAi(chunks, 1);
    expect(selection.selected).toHaveLength(1);
    expect(selection.selected[0]!.headings.join(" ")).toContain("Evaluation Criteria");
    expect(selection.omitted).toBe(2);
  });
});
