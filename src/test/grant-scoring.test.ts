import { describe, expect, it } from "vitest";
import {
  MAX_FIT_SCORE,
  evaluateAutopilotGate,
  scoreGrantOpportunity,
  scoringInputFromUnifiedGrant,
  type GrantScoringEvidence,
  type GrantScoringProfile,
} from "@/lib/grants-gov/scoring";
import { corporateRegistry } from "@/lib/grants/sources/corporate-registry";

const profile: GrantScoringProfile = {
  projectName: "Rural Kitchen Expansion",
  entityType: "LLC / Corporation",
  sectorCode: "BC",
  industry: "Food restaurant catering",
  lifecycleStage: "Established profitable business",
  fundingPurpose: "Equipment & Machinery",
  fundingGoal: "50000",
  location: "Nashville, TN",
  demographics: ["Woman-Owned", "Rural County (<50k pop)"],
};

const evidence: GrantScoringEvidence[] = [
  { slotKey: "ein" },
  { slotKey: "tax_returns" },
  { slotKey: "good_standing" },
  { slotKey: "photo_id" },
];

const opportunity = {
  id: "tn-equipment-grant",
  title: "Tennessee Equipment Grants for Established Businesses",
  categories: ["BC - Business and Commerce"],
  eligibleEntityTypes: ["for_profit"] as const,
  demographicSetAsides: ["women_owned", "rural"] as const,
  geographicScope: { level: "state_specific" as const, allowedStates: ["TN"] },
  summaryText: "Equipment and machinery support for established profitable businesses.",
};

describe("grant eligibility and competition scoring", () => {
  it("separates hard eligibility checks from the 50-point fit score", () => {
    const result = scoreGrantOpportunity({ opportunity, profile, evidence });

    expect(result.eligible).toBe(true);
    expect(result.fitScore).toBeGreaterThan(0);
    expect(result.fitScore).toBeLessThanOrEqual(50);
    expect(Object.values(result.fitBreakdown).reduce((sum, score) => sum + score, 0)).toBe(
      result.fitScore,
    );
    expect(result.eligibilityReasons).toContain(
      "Applicant entity matches the listed type: LLC / Corporation.",
    );
    expect(result.vaultReadiness.score).toBe(100);
  });

  it("can award all 50 fit points when every listed criterion aligns", () => {
    const result = scoreGrantOpportunity({
      opportunity: {
        ...opportunity,
        stageTags: ["established"],
        awardFloor: 1000,
        awardCeiling: 100000,
        costSharingRequired: false,
      },
      profile,
      evidence,
    });

    expect(result.fitScore).toBe(50);
  });

  it("keeps a strong profile discoverable with an empty Vault and reports missing documents as readiness tasks", () => {
    const result = scoreGrantOpportunity({ opportunity, profile, evidence: [] });

    expect(result.eligible).toBe(true);
    expect(result.fitScore).toBeGreaterThan(0);
    expect(result.hardDisqualifiers.join(" ")).not.toMatch(/Vault evidence is missing/i);
    expect(result.vaultReadiness.score).toBe(0);
    expect(result.vaultReadiness.readyDocuments).toBe(0);
    expect(result.vaultReadiness.totalDocuments).toBeGreaterThan(0);
    expect(result.vaultReadiness.missing.length).toBe(result.vaultReadiness.totalDocuments);
  });

  it("reports the grant's own required documents in Vault readiness", () => {
    const result = scoreGrantOpportunity({
      opportunity: {
        ...opportunity,
        requiredDocuments: [
          "photo_id",
          "business_plan",
          "financial_statement",
          "personal_financial_statement",
        ],
      },
      profile,
      evidence: [{ slotKey: "photo_id" }, { slotKey: "business_plan" }],
    });

    expect(result.eligible).toBe(true);
    expect(result.vaultReadiness.totalDocuments).toBe(4);
    expect(result.vaultReadiness.readyDocuments).toBe(2);
    expect(result.vaultReadiness.score).toBe(50);
    expect(result.vaultReadiness.missing).toEqual(
      expect.arrayContaining(["financial_statement", "personal_financial_statement"]),
    );
    expect(result.vaultReadiness.reasons.join(" ")).toContain("Financial Statement");
    expect(result.vaultReadiness.reasons.join(" ")).not.toContain("financial_statement");
  });

  it("uses the four specified fit pillars and returns no points after a strict demographic failure", () => {
    const result = scoreGrantOpportunity({
      opportunity: {
        ...opportunity,
        demographicTags: ["veteran_owned"],
        requiresStrictDemographic: true,
        requiredDocuments: ["ein", "sam_gov_registration"],
      },
      profile,
      evidence: [],
    });

    expect(result.eligible).toBe(false);
    expect(result.fitScore).toBe(0);
    expect(result.hardDisqualifiers).toContain("Restricted to founders matching: veteran_owned.");
    expect(Object.keys(result.fitBreakdown)).toEqual([
      "operatingStage",
      "awardAndMatchBurden",
      "demographicAndGeographicPriority",
      "eligibilityMatch",
      "vaultReadiness",
    ]);
  });

  it("excludes the Amber Grant unless the business is self-reported as woman-owned", () => {
    const amber = corporateRegistry.find((grant) => grant.id === "amber-grant-for-women");
    if (!amber) throw new Error("Amber Grant fixture is missing.");

    const maleApplicant = scoreGrantOpportunity({
      opportunity: scoringInputFromUnifiedGrant(amber),
      profile: { ...profile, demographics: ["Male"] },
      evidence: [],
    });
    const womanOwnedBusiness = scoreGrantOpportunity({
      opportunity: scoringInputFromUnifiedGrant(amber),
      profile: { ...profile, demographics: ["Woman-Owned"] },
      evidence: [],
    });

    expect(maleApplicant.eligible).toBe(false);
    expect(maleApplicant.hardDisqualifiers).toContain(
      "Restricted to founders matching: women_owned.",
    );
    expect(womanOwnedBusiness.eligible).toBe(true);
  });

  it("does not match a Black women's program to a Black man", () => {
    const result = scoreGrantOpportunity({
      opportunity: {
        ...opportunity,
        demographicSetAsides: ["african_diaspora", "women_owned"],
        requiresStrictDemographic: true,
        requiresAllDemographics: true,
      },
      profile: { ...profile, demographics: ["black_owned"] },
      evidence: [],
    });

    expect(result.eligible).toBe(false);
    expect(result.hardDisqualifiers.join(" ")).toContain("Restricted to founders matching:");

    const blackWoman = scoreGrantOpportunity({
      opportunity: {
        ...opportunity,
        demographicSetAsides: ["african_diaspora", "women_owned"],
        requiresStrictDemographic: true,
        requiresAllDemographics: true,
      },
      profile: { ...profile, demographics: ["black_owned", "women_owned"] },
      evidence: [],
    });
    expect(blackWoman.eligible).toBe(true);
  });

  it("matches an explicit minority-owned requirement to a saved Black-owned profile tag", () => {
    const result = scoreGrantOpportunity({
      opportunity: {
        ...opportunity,
        demographicSetAsides: [],
        demographicTags: ["minority_owned"],
        requiresStrictDemographic: true,
      },
      profile: { ...profile, demographics: ["black_owned"] },
      evidence,
    });

    expect(result.eligible).toBe(true);
    expect(result.hardDisqualifiers).not.toContain(
      "Restricted to founders matching: minority_owned.",
    );
  });

  it("scores required Vault documents and warns when SAM.gov registration is not active", () => {
    const result = scoreGrantOpportunity({
      opportunity: {
        ...opportunity,
        stageTags: ["established"],
        costSharingRequired: false,
        requiredDocuments: ["ein", "sam_gov_registration"],
      },
      profile,
      evidence: [{ slotKey: "ein" }],
    });

    expect(result.eligible).toBe(true);
    expect(result.fitBreakdown.vaultReadiness).toBe(5);
    expect(result.requiresSamWarning).toBe(true);
  });

  it("rewards awards within the requested budget more than a substantially oversized award", () => {
    const inRange = scoreGrantOpportunity({
      opportunity: {
        ...opportunity,
        awardFloor: 10000,
        awardCeiling: 75000,
        costSharingRequired: false,
      },
      profile,
      evidence,
    });
    const oversized = scoreGrantOpportunity({
      opportunity: {
        ...opportunity,
        awardFloor: 200000,
        awardCeiling: 500000,
        costSharingRequired: false,
      },
      profile,
      evidence,
    });

    expect(inRange.fitBreakdown.awardAndMatchBurden).toBeGreaterThan(
      oversized.fitBreakdown.awardAndMatchBurden,
    );
  });

  it("reduces fit for high co-funding requirements", () => {
    const noMatch = scoreGrantOpportunity({
      opportunity: { ...opportunity, costSharingRequired: false },
      profile,
      evidence,
    });
    const highMatch = scoreGrantOpportunity({
      opportunity: {
        ...opportunity,
        costSharingRequired: true,
        costSharePercentage: 60,
      },
      profile,
      evidence,
    });

    expect(highMatch.fitBreakdown.awardAndMatchBurden).toBeLessThan(
      noMatch.fitBreakdown.awardAndMatchBurden,
    );
  });

  it("does not hide a national opportunity because its title mentions another state", () => {
    const result = scoreGrantOpportunity({
      opportunity: {
        ...opportunity,
        title: "California National Small Business Equipment Program",
        geographicScope: { level: "national" },
      },
      profile,
      evidence,
    });

    expect(result.eligible).toBe(true);
    expect(result.hardDisqualifiers).not.toContain(
      "The opportunity title restricts eligibility to a different state.",
    );
  });

  it("does not turn a low text-fit score into a false eligibility failure", () => {
    const result = scoreGrantOpportunity({
      opportunity,
      profile: {
        ...profile,
        sectorCode: "ST",
        industry: "Quantum biotechnology",
        lifecycleStage: "Pre-revenue clinical trials",
        fundingPurpose: "Clinical trials",
      },
      evidence,
    });

    expect(result.eligible).toBe(true);
    expect(result.fitScore).toBeLessThan(50);
    expect(result.hardDisqualifiers).toEqual([]);
  });

  it("hard-fails mismatched entity, geography, and set-aside while keeping mandatory evidence as readiness", () => {
    const result = scoreGrantOpportunity({
      opportunity: {
        ...opportunity,
        eligibleEntityTypes: ["nonprofit_501c3"],
        demographicSetAsides: ["veteran_owned"],
        geographicScope: { level: "state_specific", allowedStates: ["NY"] },
        requiredEvidence: [
          {
            evidenceId: "health_permit",
            autoMatchVaultTag: "health_permit",
            category: "license_permit",
            isMandatory: true,
          },
        ],
      },
      profile,
      evidence,
    });

    expect(result.eligible).toBe(false);
    expect(result.hardDisqualifiers.join(" ")).toMatch(/entity types|geographic/);
    expect(result.vaultReadiness.missing).toContain("health_permit");
  });

  it("hard-fails closed listings, out-of-state businesses, and verified insufficient tenure", () => {
    const result = scoreGrantOpportunity({
      opportunity: {
        ...opportunity,
        status: "closed",
        eligibleStates: ["IA"],
        minMonthsInBusiness: 18,
      },
      profile: { ...profile, monthsInBusiness: 12 },
      evidence,
    });

    expect(result.eligible).toBe(false);
    expect(result.hardDisqualifiers).toContain("This opportunity is closed or inactive.");
    expect(result.hardDisqualifiers.join(" ")).toMatch(/limited to IA/);
    expect(result.hardDisqualifiers.join(" ")).toMatch(/requires at least 18 months/);
  });

  it("allows a day-one business when the grant has no minimum tenure", () => {
    const result = scoreGrantOpportunity({
      opportunity,
      profile: { ...profile, lifecycleStage: "Idea / Pre-Launch", monthsInBusiness: 0 },
      evidence,
    });

    expect(result.eligible).toBe(true);
  });

  it("treats a zero tenure on an operating business as unanswered, not as opening day", () => {
    const result = scoreGrantOpportunity({
      opportunity: { ...opportunity, minMonthsInBusiness: 18 },
      profile: { ...profile, monthsInBusiness: 0 },
      evidence,
    });

    const reasons = result.hardDisqualifiers.join(" ");
    expect(reasons).toMatch(/does not confirm the full requirement/);
    expect(reasons).not.toMatch(/fewer than 18 months/);
    expect(reasons).not.toMatch(/you entered/);
  });

  it("does not claim a business meets a tenure requirement the profile cannot verify", () => {
    const result = scoreGrantOpportunity({
      opportunity: { ...opportunity, minMonthsInBusiness: 18 },
      profile,
      evidence,
    });

    expect(result.eligible).toBe(false);
    expect(result.hardDisqualifiers.join(" ")).toMatch(/does not confirm the full requirement/);
  });

  it("weights available competition metrics and reports award rate from reported history", () => {
    const result = scoreGrantOpportunity({
      opportunity: {
        ...opportunity,
        eligibility: ["Small businesses", "Nonprofit organizations"],
        numberOfAwards: 5,
        competitionMetrics: {
          historicalAwards: { value: 10, sourceUrl: "https://funder.gov/results" },
          historicalApplications: { value: 100, sourceUrl: "https://funder.gov/results" },
          applicantCount: { value: 500, sourceUrl: "https://funder.gov/results" },
        },
      },
      profile,
      evidence,
    });

    expect(result.lowCompetitionScore).toBe(26);
    expect(result.personalLowCompetitionScore).toBe(
      Math.round((26 * result.fitScore) / MAX_FIT_SCORE),
    );
    expect(result.competitionDataStatus).toBe("reported");
    expect(result.historicalAwardRatePct).toBe(10);
    expect(result.lowCompetitionTier).toBe("High");
  });

  it("does not invent a historical award rate when applicant history is unavailable", () => {
    const result = scoreGrantOpportunity({ opportunity, profile, evidence });

    expect(result.historicalAwardRatePct).toBeNull();
    expect(result.lowCompetitionScore).toBeNull();
    expect(result.lowCompetitionTier).toBe("Insufficient data");
    expect(result.competitionDataStatus).toBe("insufficient data");
    expect(result.dataConfidence).toBe("Not estimable");
    expect(result.whyLowCompetition.join(" ")).toMatch(/not estimable/i);
  });

  it("keeps structural signals as context instead of lifting the competition score", () => {
    const result = scoreGrantOpportunity({
      opportunity: {
        ...opportunity,
        grantTier: "State",
        openDate: "2026-11-01",
        closeDate: "2026-11-20",
        prerequisites: ["SAM.gov/UEI", "State registration", "Cost-share/match"],
        costSharePercentage: 10,
        competitionMetrics: {
          historicalAwards: { value: 30, sourceUrl: "https://state.gov/awards" },
          historicalApplications: { value: 100, sourceUrl: "https://state.gov/awards" },
        },
      },
      profile,
      evidence: [
        ...evidence,
        { slotKey: "sam_registration_record" },
        { slotKey: "good_standing" },
        { slotKey: "financial" },
      ],
    });

    expect(result.eligible).toBe(true);
    expect(result.lowCompetitionScore).toBeNull();
    expect(result.lowCompetitionTier).toBe("Insufficient data");
    expect(result.dataConfidence).toBe("Not estimable");
    expect(result.competitionDataStatus).toBe("partial");
    expect(result.whyLowCompetition.join(" ")).toMatch(/Only one reported count/);
    expect(
      result.competitionComponents.find((component) => component.id === "geographic_fence")?.kind,
    ).toBe("context");
  });

  it("does not score a program from one reported count", () => {
    const result = scoreGrantOpportunity({
      opportunity: {
        ...opportunity,
        competitionMetrics: {
          applicantCount: { value: 100, sourceUrl: "https://state.gov/applicants" },
        },
      },
      profile,
      evidence,
    });

    expect(result.lowCompetitionScore).toBeNull();
    expect(result.competitionDataStatus).toBe("partial");
    expect(result.lowCompetitionTier).toBe("Insufficient data");
  });

  it("treats a zero applicant count as unknown", () => {
    const result = scoreGrantOpportunity({
      opportunity: {
        ...opportunity,
        competitionMetrics: {
          applicantCount: { value: 0, sourceUrl: "https://state.gov/applicants" },
        },
      },
      profile,
      evidence,
    });

    expect(result.lowCompetitionScore).toBeNull();
    expect(result.competitionDataStatus).toBe("insufficient data");
  });

  it("does not treat unspent funds as an award rate", () => {
    const result = scoreGrantOpportunity({
      opportunity: {
        ...opportunity,
        competitionMetrics: {
          unspentFunds: { value: 50_000, sourceUrl: "https://state.gov/unspent" },
        },
      },
      profile,
      evidence,
    });

    expect(result.lowCompetitionScore).toBeNull();
    expect(result.historicalAwardRatePct).toBeNull();
    expect(
      result.competitionComponents.find((component) => component.id === "unspent_funds")?.kind,
    ).toBe("context");
  });
});

describe("hard program-domain, phase and county gates", () => {
  const softwareProfile: GrantScoringProfile = {
    projectName: "AutoGrant.ai",
    entityType: "Sole Proprietor / Creator",
    sectorCode: "BC",
    industry: "Software / SaaS",
    lifecycleStage: "Idea / Pre-Launch",
    fundingPurpose: "R&D / Prototype",
    fundingGoal: "25000",
    location: "Cedar Rapids, IA",
    demographics: [],
  };
  const openFederal = {
    id: "dod-topic",
    title: "Anti-Submarine Warfare Collapsible Drones",
    agency: "Department of Defense",
    summaryText: "Open SBIR topic for small businesses.",
    categories: ["Science and Technology"],
    eligibleEntityTypes: ["for_profit"] as const,
    geographicScope: { level: "national" as const },
  };

  it("blocks DoD and NIH work for a general software profile with no industry tag", () => {
    const defense = scoreGrantOpportunity({
      opportunity: openFederal,
      profile: softwareProfile,
      evidence: [],
    });
    expect(defense.eligible).toBe(false);
    expect(defense.hardDisqualifiers.join(" ")).toMatch(/defense, aerospace or national-security/i);

    const health = scoreGrantOpportunity({
      opportunity: {
        ...openFederal,
        id: "nih-trial",
        title: "NIH BRAIN Initiative Clinical Trials",
        agency: "National Institutes of Health",
        summaryText: "Clinical research for medical centers.",
      },
      profile: softwareProfile,
      evidence: [],
    });
    expect(health.eligible).toBe(false);
    expect(health.hardDisqualifiers.join(" ")).toMatch(/health, medical or biomedical/i);
  });

  it("unlocks the domain when the founder's own sector or industry names it", () => {
    const defense = scoreGrantOpportunity({
      opportunity: openFederal,
      profile: {
        ...softwareProfile,
        sectorCode: "ST",
        industry: "Defense and aerospace software",
      },
      evidence: [],
    });
    expect(defense.eligible).toBe(true);

    const health = scoreGrantOpportunity({
      opportunity: {
        ...openFederal,
        id: "nih-trial",
        title: "NIH BRAIN Initiative Clinical Trials",
        agency: "National Institutes of Health",
        summaryText: "Clinical research for medical centers.",
      },
      profile: {
        ...softwareProfile,
        sectorCode: "HL",
        industry: "Medical software",
      },
      evidence: [],
    });
    expect(health.eligible).toBe(true);
  });

  it("blocks farm, teacher and non-U.S. programs for a general software profile", () => {
    for (const [id, title, reason] of [
      ["ag", "Choose Iowa Value-Added Agricultural Grant", /farming, agriculture/i],
      ["teacher", "STEM Teacher Externships", /schools, teachers or education/i],
      ["widu", "WIDU Grants", /outside the United States/i],
    ] as const) {
      const score = scoreGrantOpportunity({
        opportunity: { ...openFederal, id, title, agency: "Iowa agency", summaryText: title },
        profile: softwareProfile,
        evidence: [],
      });
      expect(score.eligible, id).toBe(false);
      expect(score.hardDisqualifiers.join(" "), id).toMatch(reason);
    }
  });

  it("gates Direct to Phase II behind a completed Phase I award", () => {
    const direct = {
      ...openFederal,
      id: "direct-phase-two",
      title: "DoD Direct to Phase II Open Topic",
      agency: "Department of Defense",
      summaryText: "Direct to Phase II topic for small businesses.",
    };
    const defenseProfile = {
      ...softwareProfile,
      sectorCode: "ST",
      industry: "Defense software",
    };
    const withoutAward = scoreGrantOpportunity({
      opportunity: direct,
      profile: defenseProfile,
      evidence: [],
    });
    expect(withoutAward.eligible).toBe(false);
    expect(withoutAward.hardDisqualifiers.join(" ")).toMatch(/Direct to Phase II.*Phase I/i);

    const withAward = scoreGrantOpportunity({
      opportunity: direct,
      profile: defenseProfile,
      evidence: [{ slotKey: "federal_award_letter" }],
    });
    expect(withAward.eligible).toBe(true);
  });

  it("blocks the real Choose Iowa and Grown & Certified farm grants for software", () => {
    for (const [title, funderName] of [
      ["Choose Iowa Value-Added Grant", "Iowa Department of Agriculture and Land Stewardship"],
      [
        "NYS Grown & Certified Research and Development Grant",
        "New York State Department of Agriculture and Markets",
      ],
    ] as const) {
      const score = scoreGrantOpportunity({
        opportunity: {
          ...openFederal,
          id: title,
          title,
          funderName,
          agency: "",
          summaryText: title,
        },
        profile: softwareProfile,
        evidence: [],
      });
      expect(score.eligible, title).toBe(false);
      expect(score.hardDisqualifiers.join(" "), title).toMatch(/farming, agriculture/i);
    }
  });

  it("does not blanket-gate USDA rural business grants or non-health CDC names", () => {
    for (const [id, title, funderName] of [
      ["usda-rural", "USDA Rural Business Development Grant", "USDA"],
      ["kitty-fund", "Kitty Fund Mompreneur Business Grant", "Founders First CDC"],
      [
        "green-business",
        "Green Business Network Equipment Grant",
        "Colorado Department of Public Health and Environment",
      ],
    ] as const) {
      const score = scoreGrantOpportunity({
        opportunity: { ...openFederal, id, title, funderName, agency: "", summaryText: title },
        profile: softwareProfile,
        evidence: [],
      });
      expect(score.eligible, title).toBe(true);
    }
  });

  it("does not treat military spouse, veteran or greenhouse-gas grants as defense or farm work", () => {
    for (const [id, title, agency] of [
      ["military-spouse", "Military Spouse Business Grant", "Bob Woodruff Foundation"],
      ["combat-veteran", "Combat Veterans Small Business Grant", "Private Foundation"],
      ["greenhouse-gas", "Greenhouse Gas Reduction Grant", "State Energy Office"],
    ] as const) {
      const score = scoreGrantOpportunity({
        opportunity: { ...openFederal, id, title, agency, summaryText: title },
        profile: softwareProfile,
        evidence: [],
      });
      expect(score.eligible, title).toBe(true);
    }
  });

  it("unlocks each domain from full industry words and keeps unrelated security words out", () => {
    const nih = {
      ...openFederal,
      id: "nih",
      title: "NIH BRAIN Initiative Clinical Trials",
      agency: "National Institutes of Health",
    };
    const health = scoreGrantOpportunity({
      opportunity: nih,
      profile: { ...softwareProfile, industry: "Biomedical engineering" },
      evidence: [],
    });
    expect(health.eligible).toBe(true);

    const chooseIowa = {
      ...openFederal,
      id: "choose-iowa",
      title: "Choose Iowa Value-Added Grant",
      funderName: "Iowa Department of Agriculture and Land Stewardship",
      agency: "",
    };
    const agriculture = scoreGrantOpportunity({
      opportunity: chooseIowa,
      profile: { ...softwareProfile, industry: "Farms" },
      evidence: [],
    });
    expect(agriculture.eligible).toBe(true);

    const teacher = {
      ...openFederal,
      id: "teacher",
      title: "STEM Teacher Externships",
      agency: "Education",
    };
    const education = scoreGrantOpportunity({
      opportunity: teacher,
      profile: { ...softwareProfile, industry: "Teachers" },
      evidence: [],
    });
    expect(education.eligible).toBe(true);

    const defense = scoreGrantOpportunity({
      opportunity: openFederal,
      profile: { ...softwareProfile, industry: "Cybersecurity" },
      evidence: [],
    });
    expect(defense.eligible).toBe(true);
    const housingSecurity = scoreGrantOpportunity({
      opportunity: openFederal,
      profile: { ...softwareProfile, industry: "Housing security" },
      evidence: [],
    });
    expect(housingSecurity.eligible).toBe(false);
  });

  it("lets a health founder see a DoD medical topic while a software founder cannot", () => {
    const dodMedical = {
      ...openFederal,
      id: "dod-medical",
      title: "DoD Peer Reviewed Medical Research Program",
      agency: "Department of Defense",
      summaryText: "Medical research funding.",
    };
    expect(
      scoreGrantOpportunity({ opportunity: dodMedical, profile: softwareProfile, evidence: [] })
        .eligible,
    ).toBe(false);
    expect(
      scoreGrantOpportunity({
        opportunity: dodMedical,
        profile: { ...softwareProfile, industry: "Biomedical engineering" },
        evidence: [],
      }).eligible,
    ).toBe(true);
  });

  it("keeps plain Phase II non-SBIR grants and catches Phase II with a Phase I requirement", () => {
    const expansion = scoreGrantOpportunity({
      opportunity: {
        ...openFederal,
        id: "phase-two-expansion",
        title: "Phase II Business Expansion Grant",
        agency: "Local foundation",
        summaryText: "Expansion support for small businesses.",
      },
      profile: softwareProfile,
      evidence: [],
    });
    expect(expansion.eligible).toBe(true);

    const restaurant = scoreGrantOpportunity({
      opportunity: {
        ...openFederal,
        id: "phase-two-restaurant",
        title: "Phase II Restaurant Expansion Grant",
        agency: "Local foundation",
        summaryText: "Expansion support for restaurants.",
      },
      profile: softwareProfile,
      evidence: [],
    });
    expect(restaurant.eligible).toBe(false);

    const defenseProfile = { ...softwareProfile, industry: "Defense software" };
    const phaseTwo = {
      ...openFederal,
      id: "sbir-phase-two",
      title: "SBIR Phase II Open Topic",
      summaryText: "Applicants must have completed Phase I research.",
    };
    expect(
      scoreGrantOpportunity({ opportunity: phaseTwo, profile: defenseProfile, evidence: [] })
        .eligible,
    ).toBe(false);
    for (const slotKey of ["phase_i_award", "sbir_phase_i"]) {
      expect(
        scoreGrantOpportunity({
          opportunity: phaseTwo,
          profile: defenseProfile,
          evidence: [{ slotKey }],
        }).eligible,
        slotKey,
      ).toBe(true);
    }
    expect(
      scoreGrantOpportunity({
        opportunity: phaseTwo,
        profile: defenseProfile,
        evidence: [{ slotKey: "phase_ii_award" }],
      }).eligible,
    ).toBe(false);
  });

  it("keeps a county program away from a known outside city", () => {
    const greene = scoreGrantOpportunity({
      opportunity: {
        ...opportunity,
        id: "ia-greene-county-small-business-grant",
        title: "Greene County Small Business Community Grant Program",
        summaryText: "Local small-business grant support for businesses in Greene County, Iowa.",
        categories: [],
        geographicScope: {
          level: "local_county",
          allowedStates: ["IA"],
          allowedCities: ["Jefferson"],
          allowedCounties: ["Greene County"],
        },
      },
      profile: softwareProfile,
      evidence: [],
    });
    expect(greene.eligible).toBe(false);
    expect(greene.hardDisqualifiers.join(" ")).toMatch(/Greene County/);
  });
});

describe("Autopilot three-item gate", () => {
  it("requires project name, photo ID, and at least one Vault document", () => {
    expect(evaluateAutopilotGate({ projectName: "", evidence: [] })).toEqual({
      allowed: false,
      missing: ["Project Name", "Photo ID", "Vault document"],
    });
    expect(
      evaluateAutopilotGate({ projectName: "Project", evidence: [{ slotKey: "photo_id" }] }),
    ).toEqual({ allowed: true, missing: [] });
    expect(
      evaluateAutopilotGate({ projectName: "Project", evidence: [{ slotKey: "vendor_quote" }] }),
    ).toEqual({ allowed: false, missing: ["Photo ID"] });
  });
});
