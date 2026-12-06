import { describe, expect, it } from "vitest";
import { phrasesFromTitle, resolveBusinessType } from "@/lib/grants/business-type";
import { industryTopicTerms } from "@/lib/grants/topic-search";
import { topicOrFilter } from "@/lib/grants/site-grants-query";
import { NAICS_INDUSTRIES } from "../../supabase/functions/_shared/naics-industries.mjs";

describe("plain-language business lookup", () => {
  it("carries the whole NAICS industry index", () => {
    expect(NAICS_INDUSTRIES.length).toBeGreaterThan(1_500);
    expect(NAICS_INDUSTRIES.some((entry) => entry.title === "Car Washes")).toBe(true);
  });

  // The applicant types a sentence; the index answers with the industry number.
  it("resolves everyday business names to their industry", () => {
    const cases: Array<[string, string]> = [
      ["I want to open a car wash", "811192"],
      ["laundromat", "812310"],
      ["pet store", "459910"],
      ["food truck", "722330"],
      ["barber shop", "812111"],
      ["nail salon", "812113"],
      ["bakery", "311811"],
      ["plumber", "238220"],
      ["trucking company", "484110"],
      ["roofing contractor", "238160"],
      ["daycare", "624410"],
      ["bakery", "311811"],
    ];
    for (const [text, code] of cases) {
      expect(resolveBusinessType(text)?.code, text).toBe(code);
    }
  });

  it("does not invent an industry from filler words", () => {
    expect(resolveBusinessType("I want to start a business")).toBeNull();
    expect(resolveBusinessType("")).toBeNull();
  });

  it("turns the industry title into phrases a directory row would contain", () => {
    expect(phrasesFromTitle("Car Washes")).toContain("car wash");
    expect(phrasesFromTitle("Coin-Operated Laundries and Drycleaners")).toContain(
      "coin operated laundries",
    );
  });

  it("searches the applicant's own words alongside the sector", () => {
    const topics = industryTopicTerms("I want to open a laundromat");
    expect(topics.naicsCodes).toContain("812310");
    expect(topics.topics.some((term) => /laundr/u.test(term))).toBe(true);
    // A phrase survives the filter, so a row titled "Coin-Operated Laundries" matches.
    expect(topicOrFilter(topics.topics, topics.naicsCodes)).toContain("laundr");
  });
});
