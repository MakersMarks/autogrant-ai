import { describe, expect, it } from "vitest";
import {
  checkFigureGrounding,
  fillKnownPlaceholders,
  replaceUngroundedFigures,
  ungroundedFigures,
} from "@/lib/drafting/figure-grounding";

describe("ungroundedFigures", () => {
  it("keeps a drafted figure that appears in a supplied fact", () => {
    const found = ungroundedFigures(
      "We serve 2,314 children across Scott County and request $18,000 for equipment.",
      ["Our market study counted 2,314 children in the county.", "Equipment quote: $18,000."],
    );
    expect(found).toEqual([]);
  });

  it("flags a statistic that no supplied fact supports", () => {
    const found = ungroundedFigures(
      "In Iowa, 41% of households cannot find licensed care, and 27,500 families wait.",
      ["We are a child care business in Davenport, Iowa."],
    );
    expect(found.map((item) => item.figure)).toEqual(["41%", "27,500"]);
    expect(found[0]?.context).toContain("households");
  });

  it("accepts a total that is the sum of two supplied lines", () => {
    const found = ungroundedFigures("The project costs $12,000 in total.", [
      "Line one: $7,000",
      "Line two: $5,000",
    ]);
    expect(found).toEqual([]);
  });

  it("ignores small counts and placeholder shapes", () => {
    const found = ungroundedFigures("We have 4 staff and will serve [N clients] by [Month Year].", [
      "The business is a sole proprietorship.",
    ]);
    expect(found).toEqual([]);
  });

  it("flags an unsupported number without replacing it with a placeholder", () => {
    const draft = "We will reach 1,200 customers, earn $96,000 and hold a 38% margin in 2025.";
    const result = replaceUngroundedFigures(draft, ["The farm is in Cascade, Iowa."]);
    expect(result.text).toBe(draft);
    expect(result.text).not.toContain("[N]");
    expect(result.replaced.map((item) => item.figure)).toEqual(["$96,000", "38%", "1,200", "2025"]);
    const check = checkFigureGrounding(draft, ["The farm is in Cascade, Iowa."]);
    expect(check.ok).toBe(false);
    expect(check.text).toBe(draft);
    expect(check.unsupported.map((item) => item.figure)).toEqual([
      "$96,000",
      "38%",
      "1,200",
      "2025",
    ]);
    expect(check.error).toContain("Unsupported figures");
  });

  it("passes a draft whose figures are all grounded", () => {
    const draft = "We seek $18,000 for equipment in 2026.";
    const check = checkFigureGrounding(draft, ["Request: $18,000.", "Award year 2026."]);
    expect(check.ok).toBe(true);
    expect(check.unsupported).toEqual([]);
    expect(check.error).toBe("");
  });

  it("leaves a draft alone when every number is supported", () => {
    const draft = "We seek $18,000 for equipment in 2026.";
    const result = replaceUngroundedFigures(draft, ["Request: $18,000.", "Award year 2026."]);
    expect(result.text).toBe(draft);
    expect(result.replaced).toEqual([]);
  });

  it("reports each ungrounded figure once, with a short context", () => {
    const found = ungroundedFigures("We will reach 1,200 customers. Again, 1,200 customers.", []);
    expect(found).toHaveLength(1);
    expect(found[0]?.figure).toBe("1,200");
  });
});

describe("fillKnownPlaceholders", () => {
  it("fills brackets when the exact fact is already in the supplied sources", () => {
    const result = fillKnownPlaceholders(
      "We request [$30,000] and have [7 years] of experience. We still need [X months], [Month Year] and [$X,XXX].",
      [
        "Funding goal: $30,000.",
        "Proof notes: I worked as a mechanic for 7 years.",
        "Award: $1,000.",
      ],
    );
    expect(result.text).toBe(
      "We request $30,000 and have 7 years of experience. We still need [X months], [Month Year] and [$X,XXX].",
    );
    expect(result.filled).toEqual(["[$30,000]", "[7 years]"]);
  });

  it("fills a formatted amount from a plain profile number and a grant award", () => {
    const result = fillKnownPlaceholders(
      "The business needs [$30,000] and asks for [$1,000].",
      ["activeIntake funding goal 30000", "Grant amount: $1,000"],
    );
    expect(result.text).toBe("The business needs $30,000 and asks for $1,000.");
  });

  it("never fills an unknown placeholder shape", () => {
    const result = fillKnownPlaceholders("We serve [N clients] in [City] with [$X,XXX].", [
      "City: St. Cloud",
      "Goal: $30,000",
    ]);
    expect(result.text).toBe("We serve [N clients] in [City] with [$X,XXX].");
    expect(result.filled).toEqual([]);
  });
});
