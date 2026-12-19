import { describe, expect, it } from "vitest";
import {
  scoreGrantOpportunity,
  scoringInputFromUnifiedGrant,
  type ScoringOpportunity,
} from "@/lib/grants-gov/scoring";
import { industryTopicTerms } from "@/lib/grants/topic-search";
import { scoutKeywords } from "@/lib/grants-gov/rules";
import { profileMatchesProgramDomain } from "@/lib/grants/program-domain";
import { directoryPrograms } from "@/lib/grants/directory";
import { partitionDirectoriesByFit } from "@/lib/grants/directory-filter";
import { grantMatchesLocation } from "@/lib/grants/geography";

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

function directoryProgram(id: string) {
  const program = directoryPrograms.find((entry) => entry.id === id);
  if (!program) throw new Error(`Missing directory program ${id}`);
  return program;
}

function scoreDirectoryProgram(id: string, profile = baseProfile) {
  return scoreGrantOpportunity({
    opportunity: scoringInputFromUnifiedGrant(directoryProgram(id)),
    profile,
    evidence: [],
  });
}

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

  it("does not let a story change a clear industry's directory topic terms", () => {
    const solarStory =
      "We fix cars and plan to install solar panels, efficient lighting and EV chargers for clean energy.";
    const terms = industryTopicTerms("auto repair", "BC", "", solarStory);
    expect(terms.topics).toContain("repair");
    expect(terms.topics).not.toContain("renewable energy");
    expect(terms.topics).not.toContain("retail");
    expect(terms.naicsCodes.some((code) => code.startsWith("811"))).toBe(true);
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

  it("keeps salon, food, disaster and operating-only directory programs away from the garage", () => {
    for (const id of [
      "salon-suite-pathway-independence-grant",
      "doordash-local-business-disaster-relief-fund",
      "small-business-readiness-for-resiliency",
      "shophand-small-business-boost-grant",
      "shophand-small-business-boost",
    ]) {
      const result = scoreDirectoryProgram(id);
      expect(result.eligible, id).toBe(false);
      expect(result.hardDisqualifiers.join(" "), id).toMatch(
        /different kind of business|disaster relief|already operating|pre-launch/i,
      );
    }

    const { fitting } = partitionDirectoriesByFit(
      [
        "salon-suite-pathway-independence-grant",
        "doordash-local-business-disaster-relief-fund",
        "small-business-readiness-for-resiliency",
        "comcast-rise",
      ].map(directoryProgram),
      (id) => scoreDirectoryProgram(id),
    );
    expect(fitting.map((entry) => entry.id)).toEqual(["comcast-rise"]);
  });

  it("hides programs that pay another organization instead of the garage", () => {
    const result = scoreDirectoryProgram("mn-mjsp-partnership");
    expect(result.eligible).toBe(false);
    expect(result.hardDisqualifiers.join(" ")).toMatch(/pays another organization/i);
  });

  it("only applies the pre-launch operating and disaster gates to pre-launch profiles", () => {
    const operating = { ...baseProfile, lifecycleStage: "Early Business" };
    for (const id of [
      "shophand-small-business-boost-grant",
      "shophand-small-business-boost",
      "small-business-readiness-for-resiliency",
    ]) {
      const result = scoreDirectoryProgram(id, operating);
      expect(result.hardDisqualifiers.join(" "), id).not.toMatch(
        /pre-launch|already operating|disaster relief/i,
      );
    }
  });

  it("blocks site grants whose titles name food systems, child development or long COVID", () => {
    const opportunities: ScoringOpportunity[] = [
      {
        id: "csfs-implementation",
        title: "CSFS: Industrial innovation in food systems - implementation",
        funderName: "Minnesota Pollution Control Agency",
        summaryText:
          "Support for industrial food and beverage manufacturers and food system organic waste processors.",
        eligibleEntityTypes: ["for_profit"],
        demographicSetAsides: [],
      },
      {
        id: "healthy-child-development",
        title: "Community Solutions for Healthy Child Development",
        funderName: "Minnesota Department of Health",
        summaryText: "Grants to community organizations for child development work.",
        eligibleEntityTypes: ["for_profit"],
        demographicSetAsides: [],
      },
      {
        id: "long-covid",
        title: "The Long COVID and Related Conditions: Network and Capacity Building Grant",
        funderName: "Minnesota Department of Health",
        summaryText: "Capacity building for organizations serving people with Long COVID.",
        eligibleEntityTypes: ["for_profit"],
        demographicSetAsides: [],
      },
    ];
    for (const opportunity of opportunities) {
      const result = scoreGrantOpportunity({ opportunity, profile: baseProfile, evidence: [] });
      expect(result.eligible, opportunity.id).toBe(false);
      expect(result.hardDisqualifiers.join(" "), opportunity.id).toMatch(
        /different kind of business|food production|health, medical/i,
      );
    }
  });

  it("keeps the northeast Minnesota energy retrofit away from St. Cloud", () => {
    const retrofit = directoryProgram("mn-business-energy-retrofit");
    expect(grantMatchesLocation(retrofit, "St. Cloud, Minnesota")).toBe(false);
    expect(grantMatchesLocation(retrofit, "Duluth, St. Louis County, Minnesota")).toBe(true);
    const result = scoreDirectoryProgram("mn-business-energy-retrofit");
    expect(result.eligible).toBe(false);
    expect(result.hardDisqualifiers.join(" ")).toMatch(/county|restricted/i);
  });
});
