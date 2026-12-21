import { describe, expect, it } from "vitest";
import {
  genericParagraphDetails,
  genericParagraphs,
  genericParagraphSummary,
} from "@/lib/drafting/specific-detail";

const filler =
  "Our team is deeply committed to serving every family with care, respect and a strong focus on quality, and we believe that this work matters to the whole region in a lasting way.";

describe("paragraphs with no checkable detail", () => {
  it("flags a long paragraph with no number and no named place or partner", () => {
    const text = ["## Approach", "", filler].join("\n");
    const found = genericParagraphs(text);
    expect(found).toHaveLength(1);
    expect(found[0]).toBe("Approach");
    expect(genericParagraphSummary(found)).toContain("Add one real detail");
  });

  it("passes a paragraph with a number", () => {
    const text = ["## Approach", "", `${filler} We will open 24 slots by March 2027.`].join("\n");
    expect(genericParagraphs(text)).toEqual([]);
  });

  it("passes a paragraph with a named place or partner", () => {
    const text = [
      "## Need",
      "",
      `${filler} Scott County has no infant room open after 5 p.m.`,
    ].join("\n");
    expect(genericParagraphs(text)).toEqual([]);
  });

  it("leaves analytical prose that names a method or a measure alone", () => {
    const text = [
      "## Evaluation",
      "",
      "The evaluation will compare the baseline survey with a follow-up survey at six and twelve months, track attendance and staff turnover each quarter, and report the results to the board and the funder in a written summary that names each measure and its target.",
    ].join("\n");
    expect(genericParagraphs(text)).toEqual([]);
  });

  it("still flags filler that only mentions data or a report", () => {
    const text = ["## Approach", "", `${filler} We use data."`].join("\n");
    expect(genericParagraphs(text)).toEqual(["Approach"]);
  });

  it("does not check a short paragraph, a heading or a list", () => {
    const text = [
      "## Need",
      "",
      "Families call us every week.",
      "",
      "- Our team is deeply committed to serving every family with care, respect and a strong focus on quality, and we believe this work matters to the whole region.",
    ].join("\n");
    expect(genericParagraphs(text)).toEqual([]);
  });

  it("writes nothing when every long paragraph carries a detail", () => {
    expect(genericParagraphSummary([])).toBe("");
  });

  it("keeps a paragraph excerpt and one inline fix for each low-density paragraph", () => {
    const text = ["## Approach", "", filler].join("\n");
    const details = genericParagraphDetails(text);
    expect(details).toHaveLength(1);
    expect(details[0]).toMatchObject({ section: "Approach", words: expect.any(Number) });
    expect(details[0]?.excerpt).toContain("Our team is deeply committed");
    expect(details[0]?.suggestion).toContain("metric");
    expect(details[0]?.suggestion).toContain("named partner");
  });
});
