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
      ["catering company", "722320"],
      ["cookies", "311821"],
      ["gold mine", "212220"],
      ["import export business", "488510"],
      ["ice cream shop", "722515"],
      ["candy store", "445292"],
      // Compound spellings the directory writes as two words.
      ["barbershop", "812111"],
      ["bookstore", "459210"],
    ];
    for (const [text, code] of cases) {
      expect(resolveBusinessType(text)?.code, text).toBe(code);
    }
    // "auto shop" is automotive repair, not an industrial machine shop.
    expect(resolveBusinessType("auto shop")?.code.startsWith("8111")).toBe(true);
  });

  it("resolves names the old cases did not cover", () => {
    const cases: Array<[string, string]> = [
      ["florist", "459310"],
      ["pharmacy", "456110"],
      ["tire shop", "441340"],
      ["self storage", "531130"],
      ["towing", "488410"],
    ];
    for (const [text, code] of cases) {
      expect(resolveBusinessType(text)?.code, text).toBe(code);
    }
  });

  // Breadth comes from the index, not from a list of supported businesses:
  // any name whose words appear in a title resolves, and every name below is
  // matched from its own words rather than a hand-written entry.
  it("resolves a wide range of trades from their own words", () => {
    const names = [
      "florist",
      "hardware store",
      "pharmacy",
      "tire shop",
      "self storage",
      "pest control",
      "towing",
      "courier service",
      "driving school",
      "distillery",
      "machine shop",
      "painters",
      "masonry",
      "electrician",
      "welding",
      "moving company",
      "warehouse",
      "staffing agency",
      "security company",
      "insurance agency",
      "travel agency",
      "home care agency",
      "dentist",
      "tutoring",
      "dance studio",
      "yoga studio",
      "photographer",
      "videographer",
      "bookstore",
      "gift shop",
      "brewery",
      "winery",
      "used car lot",
      "auto body shop",
      "appliance repair",
      "shoe repair",
      "lumber yard",
      "butcher shop",
      "grocery store",
      "liquor store",
      "bed and breakfast",
      "sign shop",
      "massage",
      "print shop",
      "consultant",
      "real estate agent",
      "event planning",
    ];
    for (const name of names) {
      expect(resolveBusinessType(name), name).not.toBeNull();
    }
    expect(resolveBusinessType("florist")?.code).toBe("459310");
    expect(resolveBusinessType("hardware store")?.code).toBe("444140");
    expect(resolveBusinessType("self storage")?.code).toBe("531130");
    expect(resolveBusinessType("towing")?.code).toBe("488410");
  });

  it("leaves a name it has never seen unresolved instead of guessing", () => {
    expect(resolveBusinessType("bluebird zephyr")).toBeNull();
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
