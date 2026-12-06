import { describe, expect, it } from "vitest";
import {
  CROSS_CUTTING_SITUATIONS,
  NAICS_SECTORS,
  coverageProblem,
  sectorForCode,
} from "../../supabase/functions/_shared/industry-coverage.mjs";
import { SITUATIONS } from "../../supabase/functions/_shared/funder-discovery.mjs";
import {
  BUSINESS_CATEGORIES,
  BUSINESS_CATEGORY_CHOICES,
  businessCategoryLabel,
} from "@/lib/grants/business-categories";
import { industryTopicTerms } from "@/lib/grants/topic-search";
import { deriveQuizOutcome } from "@/lib/quiz/derive";
import { questions } from "@/lib/quiz/question-bank";
import { standardizedDemographicTags } from "@/lib/grants-gov/scoring";

const situationKeys = SITUATIONS.map((situation) => situation.key);
const gatedKeys = SITUATIONS.filter((situation) => Boolean(situation.tag)).map(
  (situation) => situation.key,
);

describe("business categories", () => {
  it("covers all twenty NAICS sectors with the standard codes", () => {
    expect(NAICS_SECTORS).toHaveLength(20);
    expect(NAICS_SECTORS.map((sector) => sector.code)).toEqual([
      "11",
      "21",
      "22",
      "23",
      "31-33",
      "42",
      "44-45",
      "48-49",
      "51",
      "52",
      "53",
      "54",
      "55",
      "56",
      "61",
      "62",
      "71",
      "72",
      "81",
      "92",
    ]);
    expect(BUSINESS_CATEGORY_CHOICES).toHaveLength(20);
  });

  it("gives every sector a funder feed, and every feed a sector", () => {
    expect(coverageProblem(situationKeys, gatedKeys)).toBeNull();
    for (const sector of NAICS_SECTORS) {
      expect(sector.situations.length, sector.code).toBeGreaterThan(0);
      for (const key of sector.situations) {
        expect(situationKeys, sector.code).toContain(key);
      }
      expect(sector.topics.length, sector.code).toBeGreaterThan(0);
      expect(sector.naics.length, sector.code).toBeGreaterThan(0);
    }
  });

  it("accounts for every situation, either by sector or as population-based", () => {
    const served = new Set(NAICS_SECTORS.flatMap((sector) => sector.situations));
    const orphans = situationKeys.filter(
      (key) =>
        !served.has(key) &&
        !gatedKeys.includes(key) &&
        !CROSS_CUTTING_SITUATIONS.includes(key),
    );
    expect(orphans).toEqual([]);
  });

  it("turns each sector into directory search terms", () => {
    for (const sector of NAICS_SECTORS) {
      const terms = industryTopicTerms(sector.choice);
      expect(terms.topics.length, sector.code).toBeGreaterThan(0);
      expect(terms.naicsCodes.length, sector.code).toBeGreaterThan(0);
    }
  });

  it("labels a sector the way the profile stores it", () => {
    expect(businessCategoryLabel("44-45")).toBe("44-45 - Retail Trade");
    expect(businessCategoryLabel("nope")).toBe("");
    expect(BUSINESS_CATEGORIES).toHaveLength(20);
    expect(sectorForCode("72")?.label).toBe("Accommodation and Food Services");
  });
});

describe("quiz questions behind the funder feeds", () => {
  it("asks for a sector from the same table the directory uses", () => {
    const sector = questions.find((question) => question.id === "b_sector");
    expect(sector).toBeDefined();
    expect(sector?.kind).toBe("single");
    expect(sector?.options?.map((option) => option.value)).toEqual(
      NAICS_SECTORS.map((entry) => entry.code),
    );
  });

  it("can answer every demographic situation the directory gates", () => {
    const everything = {
      i_ownership: "multi",
      i_ownership_extra: ["black", "hispanic", "asian", "native", "pacific", "mena"],
      i_woman: true,
      i_veteran: true,
      i_spouse: true,
      i_immigrant: true,
      i_lgbtq: true,
      i_student: true,
      i_disability: true,
      i_tribal: true,
      b_rural: true,
      b_hubzone: true,
      j_justice_impacted: "returning_citizen",
      j_disclosure: "ask_first",
    };
    const reachable = new Set(
      standardizedDemographicTags(deriveQuizOutcome(everything).demographics),
    );
    const gated = SITUATIONS.filter((situation) => Boolean(situation.tag));
    expect(gated.length).toBe(17);
    for (const situation of gated) {
      const needed = standardizedDemographicTags([situation.tag!]);
      expect(needed.length).toBeGreaterThan(0);
      for (const tag of needed) {
        expect(reachable, `${situation.key} (${situation.tag})`).toContain(tag);
      }
    }
  });

  it("stores the sector answer in the profile industry text", () => {
    const outcome = deriveQuizOutcome({ b_industry: "Bike repair", b_sector: "81" });
    expect(outcome.profilePatch.industry).toBe("Bike repair · 81 - Other Services (except Public Administration)");
    expect(outcome.documentNotes.join(" ")).toContain("81 - Other Services");
  });

  // An applicant types the business they want to open, never a NAICS sector.
  it("serves storefront microgrants to the sectors that need them", () => {
    for (const code of ["23", "44-45", "72", "81"]) {
      const sector = sectorForCode(code);
      expect(sector?.situations, code).toContain("main-street");
    }
    expect(industryTopicTerms("bakery").naicsCodes).toContain("722");
  });

  it("turns plain main-street business names into funder search terms", () => {
    for (const name of ["car wash", "laundromat", "dry cleaner", "nail salon"]) {
      const terms = industryTopicTerms(name);
      expect(terms.naicsCodes, name).toContain("811");
      expect(terms.naicsCodes, name).toContain("812");
      expect(terms.topics, name).toContain("laundry");
    }
    expect(industryTopicTerms("car wash").topics, "car wash").toContain("repair");
  });
});
