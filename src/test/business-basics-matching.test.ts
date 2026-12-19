import { describe, expect, it } from "vitest";
import { industryTagsMatchProfile, scoreGrantOpportunity } from "@/lib/grants-gov/scoring";
import { industryTopicTerms } from "@/lib/grants/topic-search";
import { scoutKeywords } from "@/lib/grants-gov/rules";
import { profileMatchesProgramDomain } from "@/lib/grants/program-domain";

const STORY =
  "I am a mechanic in Minnesota. For 7 years I fixed cars and trucks. Customers told me to open my own garage. I went to college for mechanical and diesel engines.";

describe("Business basics in grant matching", () => {
  it("matches an industry tag from the founder's own story", () => {
    const vague = { industry: "Local services", sectorCode: "BC" };
    expect(industryTagsMatchProfile(["auto repair"], vague)).toBe(false);
    expect(industryTagsMatchProfile(["auto repair"], { ...vague, businessStory: STORY })).toBe(
      true,
    );
  });

  it("scores a trade-tagged program as eligible from the story alone", () => {
    const result = scoreGrantOpportunity({
      opportunity: {
        id: "garage-equipment",
        title: "Automotive Repair Equipment Grant",
        categories: ["BC - Business and Commerce"],
        summaryText: "Equipment support for small automotive repair businesses.",
        eligibleEntityTypes: ["for_profit"],
        demographicSetAsides: [],
        industryTags: ["auto repair"],
      },
      profile: {
        projectName: "Mercer Auto & Diesel",
        entityType: "Sole Proprietor / Creator",
        sectorCode: "BC",
        industry: "Local services",
        lifecycleStage: "Idea / Pre-Launch",
        fundingPurpose: "Equipment & Machinery",
        fundingGoal: "30000",
        location: "St. Cloud, Minnesota",
        businessStory: STORY,
        demographics: [],
      },
      evidence: [],
    });
    expect(result.hardDisqualifiers).toEqual([]);
    expect(result.eligible).toBe(true);
    expect(result.eligibilityReasons.join(" ")).toMatch(/business basics/i);
  });

  it("uses the story's words in directory topic terms and search keywords", () => {
    const terms = industryTopicTerms("Local services", "BC", "", STORY);
    expect(terms.topics).toContain("repair");
    expect(terms.naicsCodes.some((code) => code.startsWith("811"))).toBe(true);
    expect(
      scoutKeywords({
        industry: "Local services",
        entityType: "Sole Proprietor / Creator",
        businessStory: STORY,
      }),
    ).toContain("mechanic");
  });

  it("lets the story name a program domain the industry label did not", () => {
    const profile = {
      industry: "Local services",
      sectorCode: "BC",
      businessStory: "I fix diesel engines and heavy trucks at my repair shop.",
    };
    expect(profileMatchesProgramDomain("fisheries", profile)).toBe(false);
    expect(
      profileMatchesProgramDomain("fisheries", {
        ...profile,
        businessStory: "I run a commercial fishing boat and sell seafood.",
      }),
    ).toBe(true);
  });
});
