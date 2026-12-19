import { describe, expect, it } from "vitest";
import { scoreGrantOpportunity } from "@/lib/grants-gov/scoring";
import { industryTopicTerms } from "@/lib/grants/topic-search";
import { scoutKeywords } from "@/lib/grants-gov/rules";
import { profileMatchesProgramDomain } from "@/lib/grants/program-domain";

const STORY =
  "I am a mechanic in Minnesota. For 7 years I fixed cars and trucks. Customers told me to open my own garage. I went to college for mechanical and diesel engines.";

const baseProfile = {
  projectName: "Mercer Auto & Diesel",
  entityType: "Sole Proprietor / Creator",
  sectorCode: "BC",
  industry: "auto repair",
  lifecycleStage: "Idea / Pre-Launch",
  fundingPurpose: "Equipment & Machinery",
  fundingGoal: "30000",
  location: "St. Cloud, Minnesota",
  demographics: [],
};

describe("Business basics in grant matching", () => {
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

  it("does not let a story replace the profile industry for a trade-tagged program", () => {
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
      profile: { ...baseProfile, industry: "Local services", businessStory: STORY },
      evidence: [],
    });
    expect(result.eligible).toBe(false);
    expect(result.hardDisqualifiers.join(" ")).toMatch(/target industries/i);
  });

  it("does not let a story mention unlock an energy-locked program", () => {
    const result = scoreGrantOpportunity({
      opportunity: {
        id: "energy-lock",
        title: "Advanced Nuclear Energy Licensing Cost-Share Grant Program",
        categories: ["BC - Business and Commerce"],
        summaryText: "Cost share for nuclear energy licensing.",
        eligibleEntityTypes: ["for_profit"],
        demographicSetAsides: [],
      },
      profile: {
        ...baseProfile,
        businessStory:
          "We fix cars and plan to install solar panels, efficient lighting and EV chargers so the shop runs on clean energy.",
      },
      evidence: [],
    });
    expect(result.eligible).toBe(false);
    expect(result.hardDisqualifiers.join(" ")).toMatch(/energy|utilities/i);
  });

  it("does not let a story mention open a domain the industry label did not", () => {
    const profile = {
      industry: "Local services",
      sectorCode: "BC",
      businessStory: "I run a commercial fishing boat and sell seafood.",
    };
    expect(profileMatchesProgramDomain("fisheries", profile)).toBe(false);
  });
});
