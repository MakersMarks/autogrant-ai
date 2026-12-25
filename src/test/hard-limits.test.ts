import { describe, expect, it } from "vitest";

import {
  DEFAULT_STAGE_TAGS,
  extractHardEligibilityLimits,
  hardLimitLabels,
  industryListMatches,
  mergeHardLimits,
  normalizeHardLimits,
} from "@/lib/grants/hard-limits";
import {
  buildPortalScanSiteGrantRows,
  type PortalSiteScanPage,
} from "@/lib/grants/portal-site-scan";
import { mapSiteGrantToUnified, type SiteGrantRow } from "@/lib/grants/site-grant-mapping";
import { livePublicDirectoryRows } from "@/lib/grants/live-public-directory";
import {
  applyFilters,
  businessFor,
  classify,
  classifyGuest,
  previewHardFacts,
  previewHardLimitLabels,
  type PreviewFilters,
} from "@/lib/grants/preview-fit";
import type { PreviewProgram } from "@/lib/grants/preview-ranking";
import {
  EMPTY_OWNER_FACTS,
  factsWithQuizAnswers,
  screenEligibility,
  type OwnerFacts,
} from "@/lib/grants/eligibility-screen";
import { buildGrantPlaybook, evaluateGrantPlaybook } from "@/lib/grants/grant-playbook";
import {
  scoreGrantOpportunity,
  scoringInputFromLiveGrant,
  scoringInputFromUnifiedGrant,
} from "@/lib/grants-gov/scoring";
import { draftVerdictForFacts } from "@/lib/grants/draft-fit";
import { directoryPreviewPrograms, directoryPrograms } from "@/lib/grants/directory";

describe("extractHardEligibilityLimits", () => {
  it("reads age, revenue cap, employees, years, industries, licence and stage into structured fields", () => {
    const limits = extractHardEligibilityLimits(`Small Business Grant
Applicants must be at least 18 years old.
Annual revenue must not exceed $250,000.
Businesses must have 5 or fewer employees.
Must have been in business for at least 2 years.
Eligible industries include child care, retail, and construction.
Applicants must hold a valid state contractor's license.
The program is for established businesses.`);
    expect(limits).toMatchObject({
      minAge: 18,
      maxAnnualRevenue: 250_000,
      maxEmployees: 5,
      minMonthsInBusiness: 24,
      eligibleIndustries: ["child care", "retail", "construction"],
      requiredLicenses: ["state contractor license"],
    });
    expect(limits.stageTags).toEqual(expect.arrayContaining(["established", "operating"]));
    expect(limits.stageTags).not.toContain("all_stages");
  });

  it("reads 18+ and age-band rules without turning employee counts into ages", () => {
    expect(extractHardEligibilityLimits("Applicants must be 18+.").minAge).toBe(18);
    expect(extractHardEligibilityLimits("Open to founders 18 years or older.").minAge).toBe(18);
    expect(extractHardEligibilityLimits("Founders aged 18 to 30 may apply.")).toMatchObject({
      minAge: 18,
      maxAge: 30,
    });
    expect(
      extractHardEligibilityLimits("Businesses with 18+ employees may apply.").minAge,
    ).toBeUndefined();
  });

  it("reads revenue caps in several phrasings and ignores award amounts", () => {
    expect(extractHardEligibilityLimits("Annual revenue under $1 million.").maxAnnualRevenue).toBe(
      1_000_000,
    );
    expect(
      extractHardEligibilityLimits("Businesses with $500,000 or less in annual sales.")
        .maxAnnualRevenue,
    ).toBe(500_000);
    expect(
      extractHardEligibilityLimits("Gross receipts of no more than $5 million.").maxAnnualRevenue,
    ).toBe(5_000_000);
    expect(extractHardEligibilityLimits("Annual revenue: $750,000").maxAnnualRevenue).toBe(750_000);
    expect(
      extractHardEligibilityLimits(
        "Awards range from $5,000 to $25,000. Annual revenue under $250,000.",
      ).maxAnnualRevenue,
    ).toBe(250_000);
    expect(
      extractHardEligibilityLimits("Grants of $10,000 for small businesses.").maxAnnualRevenue,
    ).toBeUndefined();
    expect(
      extractHardEligibilityLimits("Annual revenue of at least $50,000 is required.")
        .maxAnnualRevenue,
    ).toBeUndefined();
  });

  it("reads employee caps and minimums in digits and words", () => {
    expect(extractHardEligibilityLimits("Five or fewer employees.").maxEmployees).toBe(5);
    expect(extractHardEligibilityLimits("No more than 10 full-time employees.").maxEmployees).toBe(
      10,
    );
    expect(extractHardEligibilityLimits("Fewer than 10 employees.").maxEmployees).toBe(9);
    expect(extractHardEligibilityLimits("At least 2 employees.").minEmployees).toBe(2);
    expect(extractHardEligibilityLimits("Team size of 25 or fewer.").maxEmployees).toBe(25);
    expect(extractHardEligibilityLimits("Must employ at least 3 people.").minEmployees).toBe(3);
    expect(
      extractHardEligibilityLimits("No employee limit is stated.").maxEmployees,
    ).toBeUndefined();
  });

  it("reads minimum and maximum years in business", () => {
    expect(
      extractHardEligibilityLimits("Must have operated for at least 12 months.")
        .minMonthsInBusiness,
    ).toBe(12);
    expect(
      extractHardEligibilityLimits("In business for at least two years.").minMonthsInBusiness,
    ).toBe(24);
    expect(
      extractHardEligibilityLimits("In business for less than 5 years.").maxYearsInBusiness,
    ).toBe(4);
    expect(extractHardEligibilityLimits("Businesses under 3 years old.").maxYearsInBusiness).toBe(
      2,
    );
    expect(
      extractHardEligibilityLimits("Businesses older than 5 years are not eligible.")
        .maxYearsInBusiness,
    ).toBe(5);
    expect(
      extractHardEligibilityLimits("Applicants must be at least 18 years old.").minMonthsInBusiness,
    ).toBeUndefined();
  });

  it("reads eligible and excluded industry lists", () => {
    const limits = extractHardEligibilityLimits(
      "Eligible industries include manufacturing, technology, and healthcare. Gambling, liquor stores, and adult entertainment businesses are not eligible.",
    );
    expect(limits.eligibleIndustries).toEqual(["manufacturing", "technology", "healthcare"]);
    expect(limits.excludedIndustries).toEqual(["gambling", "liquor stores", "adult entertainment"]);
    expect(industryListMatches("Daycare and preschool", ["child care"])).toBe(true);
    expect(industryListMatches("Software company", ["manufacturing"])).toBe(false);
  });

  it("reads licence rules and ignores negated licences", () => {
    expect(
      extractHardEligibilityLimits("Applicants must have a business license.").requiredLicenses,
    ).toEqual(["business license"]);
    expect(
      extractHardEligibilityLimits("Businesses must be licensed and insured.").requiredLicenses,
    ).toEqual(["business license"]);
    expect(
      extractHardEligibilityLimits("A business license is not required.").requiredLicenses,
    ).toBeUndefined();
  });

  it("derives stage tags from stated stage and tenure; leaves absent stage unset", () => {
    expect(extractHardEligibilityLimits("Open to pre-launch startups.").stageTags).toEqual(
      expect.arrayContaining(["pre_launch"]),
    );
    expect(extractHardEligibilityLimits("For early-stage startups only.").stageTags).toEqual(
      expect.arrayContaining(["startup", "early_stage"]),
    );
    expect(extractHardEligibilityLimits("In business for at least 2 years.").stageTags).toEqual(
      expect.arrayContaining(["established", "operating"]),
    );
    expect(extractHardEligibilityLimits("Small business grant.").stageTags).toBeUndefined();
  });

  it("labels structured limits in plain words and merges/normalizes stored values safely", () => {
    const labels = hardLimitLabels({
      minAge: 18,
      maxAnnualRevenue: 250_000,
      maxEmployees: 5,
      minMonthsInBusiness: 24,
      eligibleIndustries: ["retail"],
      requiredLicenses: ["business license"],
    });
    expect(labels).toContain("Age 18 or older");
    expect(labels).toContain("Annual revenue capped at $250,000");
    expect(labels).toContain("5 employees or fewer");
    expect(labels).toContain("In business at least 2 years");
    expect(labels).toContain("Eligible industries: retail");
    expect(labels).toContain("Requires: business license");
    expect(mergeHardLimits({ maxEmployees: 5 }, { maxEmployees: 10 }).maxEmployees).toBe(10);
    expect(
      normalizeHardLimits({ minAge: 200, maxEmployees: -1, requiredLicenses: ["", "x"] }),
    ).toEqual({
      requiredLicenses: ["x"],
    });
    expect(normalizeHardLimits("bad")).toEqual({});
  });
});

describe("portal scan and live directory hard limits", () => {
  const page: PortalSiteScanPage = {
    url: "https://portal.example.com/grants/growth",
    title: "Small Business Growth Grant",
    heading: "Small Business Growth Grant",
    siteName: "Example Community Foundation",
    description: "",
    text: `Small Business Growth Grant
Offered by Example Community Foundation
Eligibility: For-profit small businesses located in Iowa may apply.
Applicants must be at least 18 years old.
Annual revenue must not exceed $250,000.
Businesses must have 5 or fewer employees.
Must have been in business for at least 2 years.
Eligible industries include retail, child care, and construction.
Applicants must hold a valid state contractor's license.
The program is for established businesses.
Awards range from $5,000 to $25,000.
Applications are due March 15, 2027.`,
    fields: [],
  };

  it("refuses a scanned row whose id was removed from the directory on purpose", () => {
    const now = new Date("2026-12-21T12:00:00.000Z");
    const first = buildPortalScanSiteGrantRows({ pages: [page], now });
    const id = String(first.rows[0]?.["id"] ?? "");
    expect(id).not.toBe("");
    const result = buildPortalScanSiteGrantRows({
      pages: [page],
      now,
      removedIds: new Set([id]),
    });
    expect(result.rows).toEqual([]);
    expect(result.admitted).toEqual([]);
    expect(
      result.skipped.some((item) => /removed from the directory on purpose/u.test(item.reason)),
    ).toBe(true);
  });

  it("stores structured limits on the scan row and maps them to UnifiedGrant and PreviewProgram", () => {
    const result = buildPortalScanSiteGrantRows({
      pages: [page],
      now: new Date("2026-12-21T12:00:00.000Z"),
    });
    expect(result.rows).toHaveLength(1);
    const row = result.rows[0]!;
    expect(row["min_months_in_business"]).toBe(24);
    expect(row["stage_tags"]).toEqual(expect.arrayContaining(["established", "operating"]));
    expect(row["stage_tags"]).not.toEqual([...DEFAULT_STAGE_TAGS]);
    expect(row["geographic_scope"]).toMatchObject({
      eligibilityLimits: {
        minAge: 18,
        maxAnnualRevenue: 250_000,
        maxEmployees: 5,
        minMonthsInBusiness: 24,
        eligibleIndustries: ["retail", "child care", "construction"],
        requiredLicenses: ["state contractor license"],
      },
    });

    const grant = mapSiteGrantToUnified(row as unknown as SiteGrantRow);
    expect(grant).toMatchObject({
      minAge: 18,
      maxAnnualRevenue: 250_000,
      maxEmployees: 5,
      minMonthsInBusiness: 24,
      eligibleIndustries: ["retail", "child care", "construction"],
      requiredLicenses: ["state contractor license"],
    });
    expect(grant.industryTags ?? []).not.toContain("retail");
    expect(grant.stageTags).toEqual(expect.arrayContaining(["established", "operating"]));

    const { rows } = livePublicDirectoryRows([row as unknown as SiteGrantRow], "2026-12-21");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      maxAnnualRevenue: 250_000,
      maxEmployees: 5,
      eligible_industries: ["retail", "child care", "construction"],
      required_licenses: ["state contractor license"],
    });
    expect(previewHardLimitLabels(rows[0]!)).toContain("Annual revenue capped at $250,000");
  });

  it("derives limits from older saved rows whose summary holds only the quote", () => {
    const oldRow = {
      id: "old-growth",
      title: "Small Business Growth Grant",
      funder_name: "Example Community Foundation",
      pool_tier: "foundation",
      grant_tier: "Foundation",
      funder_type: "nonprofit",
      award_floor: 5000,
      award_ceiling: 25000,
      amount_min: 5000,
      amount_max: 25000,
      min_months_in_business: null,
      eligible_states: ["IA"],
      states: ["IA"],
      stage_tags: ["0_plus", "all_stages"],
      status: "open",
      deadline: "2027-03-15",
      open_date: null,
      close_date: "2027-03-15",
      is_rolling: false,
      cost_sharing_required: false,
      cost_sharing_percentage: null,
      eligible_entity_types: ["for_profit"],
      demographic_set_asides: [],
      geographic_restriction: "state",
      geographic_scope: { level: "state_specific", allowedStates: ["IA"] },
      summary_text:
        "For-profit small businesses in Iowa may apply. Annual revenue must not exceed $250,000. Businesses must have 5 or fewer employees. Must have been in business for at least 2 years. Applicants must hold a valid business license.",
      prerequisites: ["Eligibility: For-profit small businesses in Iowa may apply."],
      required_documents: [],
      application_time_minutes: null,
      direct_apply_url: "https://portal.example.com/grants/growth",
      official_application_url: "https://portal.example.com/grants/growth",
      portal_url: "https://portal.example.com/grants/growth",
      source_solicitation_url: "https://portal.example.com/grants/growth",
      is_free_to_apply: true,
      directory_only: false,
      application_method: "online_portal",
    } as unknown as SiteGrantRow;
    const grant = mapSiteGrantToUnified(oldRow);
    expect(grant).toMatchObject({
      minMonthsInBusiness: 24,
      maxAnnualRevenue: 250_000,
      maxEmployees: 5,
      requiredLicenses: ["business license"],
    });
    expect(grant.stageTags).toEqual(expect.arrayContaining(["established", "operating"]));
  });
});

describe("preview hard limit filters", () => {
  const baseRow = (over: Partial<PreviewProgram> = {}): PreviewProgram => ({
    id: "limited",
    title: "Limited Small Business Grant",
    funder_name: "Example Funder",
    funder: "Example Funder",
    amount_max: 10_000,
    close_date: "2027-05-01",
    is_rolling: false,
    states: [],
    summary_text: "For small businesses.",
    deadline_text: null,
    origin: "live",
    eligibility_line: "Open to for-profit small businesses.",
    eligible_entity_types: ["for_profit"],
    region: { scope: "nationwide", states: [] },
    match_required: false,
    ...over,
  });

  const baseFilters = (over: Partial<PreviewFilters> = {}): PreviewFilters => ({
    business: businessFor("salon"),
    state: "all",
    owner: "any",
    matchRequired: "any",
    closesThisMonth: false,
    fundingForm: "any",
    sort: "closing",
    today: "2026-12-10",
    ...over,
  });

  it("filters by revenue cap, employee count, business age, age band, industry and licence", () => {
    const limited = baseRow({
      maxAnnualRevenue: 250_000,
      maxEmployees: 5,
      maxYearsInBusiness: 4,
      minAge: 18,
      maxAge: 35,
      eligible_industries: ["retail"],
      required_licenses: ["business license"],
    });
    expect(
      applyFilters(
        [limited],
        baseFilters({ business: businessFor("retail"), annualRevenue: 400_000 }),
      ).matches,
    ).toHaveLength(0);
    expect(
      applyFilters(
        [limited],
        baseFilters({ business: businessFor("retail"), annualRevenue: 100_000 }),
      ).matches,
    ).toHaveLength(1);
    expect(
      applyFilters([limited], baseFilters({ business: businessFor("retail"), employeeCount: 9 }))
        .matches,
    ).toHaveLength(0);
    expect(
      applyFilters(
        [limited],
        baseFilters({ business: businessFor("retail"), monthsInBusiness: 72 }),
      ).matches,
    ).toHaveLength(0);
    expect(
      applyFilters(
        [limited],
        baseFilters({ business: businessFor("retail"), ownerAgeBand: "40_54" }),
      ).matches,
    ).toHaveLength(0);
    expect(
      applyFilters(
        [limited],
        baseFilters({ business: businessFor("retail"), ownerAgeBand: "25_39" }),
      ).matches,
    ).toHaveLength(1);
    expect(
      applyFilters(
        [limited],
        baseFilters({ business: businessFor("salon"), annualRevenue: 100_000 }),
      ).matches,
    ).toHaveLength(0);
    expect(
      applyFilters(
        [limited],
        baseFilters({ business: businessFor("retail"), hasRequiredLicenses: false }),
      ).matches,
    ).toHaveLength(0);
    expect(
      applyFilters(
        [limited],
        baseFilters({ business: businessFor("retail"), hasRequiredLicenses: true }),
      ).matches,
    ).toHaveLength(1);
  });

  it("hides excluded industries and blocks established-only stage for young businesses", () => {
    const excluded = baseRow({ excluded_industries: ["gambling", "liquor stores"] });
    expect(
      applyFilters([excluded], baseFilters({ business: businessFor("restaurant") })).matches,
    ).toHaveLength(1);
    const stage = baseRow({ stage_tags: ["established", "operating"], minMonthsInBusiness: null });
    expect(applyFilters([stage], baseFilters({ monthsInBusiness: 3 })).matches).toHaveLength(0);
  });

  it("maps quiz answers and asks a guest for a missing fact instead of hiding the row", () => {
    const facts = previewHardFacts({
      b_revenue: 180_000,
      b_employees: 3,
      b_months: 60,
      i_age_band: "25_39",
      e_permits: true,
      b_industry: "retail shop",
    });
    expect(facts).toMatchObject({
      annualRevenue: 180_000,
      employeeCount: 3,
      monthsInBusiness: 60,
      ownerAgeBand: "25_39",
      hasRequiredLicenses: true,
      industryText: "retail shop",
    });
    const limited = baseRow({ maxAnnualRevenue: 250_000, maxEmployees: 5 });
    expect(classifyGuest(limited, baseFilters({ annualRevenue: 300_000 }))?.readiness).toBe(
      "not_eligible",
    );
    const missing = classifyGuest(limited, baseFilters({ entityType: "llc" }));
    expect(missing?.readiness).toBe("fix");
    expect(missing?.missing).toBe("annual revenue");
  });
});

describe("eligibility screen, playbook and scoring hard limits", () => {
  const owner: OwnerFacts = {
    ...EMPTY_OWNER_FACTS,
    entityType: "LLC",
    hasEin: true,
    yearsInBusiness: 4,
    employeeCount: 3,
    state: "IA",
    city: "Davenport",
    ownerType: "none",
    hasUei: false,
    monthsInBusiness: 48,
    annualRevenue: 180_000,
    ownerAgeBand: "25_39",
    hasRequiredLicenses: true,
  };

  it("blocks an eligibility-screen program on revenue, age, licence and stage with structured facts", () => {
    expect(
      screenEligibility(owner, {
        title: "Cap grant",
        maxAnnualRevenue: 100_000,
      }).status,
    ).toBe("blocked");
    expect(
      screenEligibility(owner, {
        title: "Youth grant",
        maxAge: 24,
      }).status,
    ).toBe("blocked");
    expect(
      screenEligibility(owner, {
        title: "Licensed trade grant",
        requiredLicenses: ["state contractor license"],
      }).status,
    ).toBe("eligible");
    expect(
      screenEligibility(
        { ...owner, hasRequiredLicenses: false },
        {
          title: "Licensed trade grant",
          requiredLicenses: ["state contractor license"],
        },
      ).status,
    ).toBe("blocked");
    expect(
      screenEligibility(
        { ...owner, lifecycleStage: "Established Business (1+ Years)" },
        {
          title: "Pre-launch grant",
          stageTags: ["pre_launch", "0_to_12_months"],
        },
      ).status,
    ).toBe("blocked");
    const withQuiz = factsWithQuizAnswers(EMPTY_OWNER_FACTS, {
      b_revenue: 900_000,
      i_age_band: "40_54",
      e_permits: false,
    });
    expect(withQuiz).toMatchObject({
      annualRevenue: 900_000,
      ownerAgeBand: "40_54",
      hasRequiredLicenses: false,
    });
  });

  it("evaluates playbook hard limits as blockers or cautions from structured facts", () => {
    const playbook = buildGrantPlaybook({
      grantId: "hard-limits",
      title: "Small Business Growth Grant",
      noticeText: `Applicants must be at least 18 years old.
Annual revenue must not exceed $250,000.
Businesses must have 5 or fewer employees.
Must have been in business for at least 2 years.
Eligible industries include retail and child care.
Applicants must hold a valid business license.
The program is for established businesses.`,
    });
    expect(playbook.constraints.hardLimits).toMatchObject({
      minAge: 18,
      maxAnnualRevenue: 250_000,
      maxEmployees: 5,
      minMonthsInBusiness: 24,
      requiredLicenses: ["business license"],
    });
    const blocked = evaluateGrantPlaybook(playbook, {
      industry: "software company",
      annualRevenue: 300_000,
      employeeCount: 8,
      monthsInBusiness: 6,
      ownerAgeBand: "under_25",
      hasRequiredLicenses: false,
      lifecycleStage: "Established Business (1+ Years)",
    });
    expect(blocked.blockers.join(" ")).toMatch(/annual revenue/iu);
    expect(blocked.blockers.join(" ")).toMatch(/5 employees or fewer/iu);
    expect(blocked.blockers.join(" ")).toMatch(/24 months/iu);
    expect(blocked.blockers.join(" ")).toMatch(/business license/iu);
    expect(blocked.blockers.join(" ")).toMatch(/retail, child care/iu);
    const caution = evaluateGrantPlaybook(playbook, {});
    expect(caution.cautions.join(" ")).toMatch(/annual revenue/iu);
    expect(caution.cautions.join(" ")).toMatch(/business license/iu);
  });

  it("scores structured hard limits as disqualifiers and carries them from a mapped grant", () => {
    const baseProfile = {
      projectName: "Shop",
      entityType: "LLC",
      sectorCode: "RT",
      industry: "Retail shop",
      lifecycleStage: "Established Business (1+ Years)",
      fundingPurpose: "Equipment",
      fundingGoal: "10000",
      location: "Davenport, IA",
      demographics: [],
      monthsInBusiness: 48,
      annualRevenue: 180_000,
      employeeCount: 3,
      ownerAgeBand: "25_39",
      hasRequiredLicenses: true,
    };
    const opportunity = {
      id: "limited",
      title: "Retail Growth Grant",
      eligibleEntityTypes: ["for_profit"] as const,
      geographicScope: { level: "national" as const, allowedStates: ["ALL"] },
      summaryText: "For retail shops in the United States.",
      maxAnnualRevenue: 100_000,
      maxEmployees: 2,
      maxYearsInBusiness: 2,
      maxAge: 24,
      excludedIndustries: ["gambling"],
      requiredLicenses: ["business license"],
      stageTags: ["established", "operating"],
    };
    const result = scoreGrantOpportunity({
      opportunity,
      profile: baseProfile,
      evidence: [],
    });
    expect(result.eligible).toBe(false);
    expect(result.hardDisqualifiers.join(" ")).toMatch(/annual revenue/iu);
    expect(result.hardDisqualifiers.join(" ")).toMatch(/2 employees or fewer/iu);
    expect(result.hardDisqualifiers.join(" ")).toMatch(/no more than 2 years/iu);
    expect(result.hardDisqualifiers.join(" ")).toMatch(/age 24 or younger/iu);

    const disqualified = scoreGrantOpportunity({
      opportunity,
      profile: { ...baseProfile, hasRequiredLicenses: false },
      evidence: [],
    });
    expect(disqualified.hardDisqualifiers.join(" ")).toMatch(/business license/iu);
  });

  it("blocks the draft gate on revenue cap, licence, stage and named industries", () => {
    const grant = {
      id: "gate",
      title: "Retail Growth Grant",
      funder: "Example Funder",
      eligibilityReason: "For retail shops.",
      summaryText:
        "For retail shops. Annual revenue must not exceed $100,000. Applicants must hold a valid business license. Eligible industries include retail.",
      prerequisites: [],
      screen: {
        title: "Retail Growth Grant",
        maxAnnualRevenue: 100_000,
        requiredLicenses: ["business license"],
        eligibleIndustries: ["retail"],
      },
    };
    expect(
      draftVerdictForFacts({ ...owner, annualRevenue: 150_000 }, grant, "Retail shop").code,
    ).toBe("revenue_cap");
    expect(
      draftVerdictForFacts(
        { ...owner, annualRevenue: 50_000, hasRequiredLicenses: false },
        grant,
        "Retail shop",
      ).code,
    ).toBe("needs_license");
    expect(
      draftVerdictForFacts({ ...owner, annualRevenue: 50_000 }, grant, "Software company").code,
    ).toBe("industry_limit");
    expect(
      draftVerdictForFacts({ ...owner, annualRevenue: 50_000 }, grant, "Retail shop").status,
    ).toBe("eligible");
  });
});

describe("hard limit false positives", () => {
  it("does not read bonus points or employee counts as owner age", () => {
    const limits = extractHardEligibilityLimits(
      "BUSINESS BONUS POINTS Up to 25 additional points may be awarded, with a maximum 25 total bonus points. Eligible businesses must have 50 or fewer employees.",
    );
    expect(limits.maxAge).toBeUndefined();
    expect(limits.maxEmployees).toBe(50);
  });

  it("does not treat permit-approval or certification-fee wording as a licence requirement", () => {
    const permitText = extractHardEligibilityLimits(
      "Business Concierge does not guarantee relevant permit council permit approval processes and linking to other support. Have less than 20 full-time or equivalent employees.",
    );
    expect(permitText.requiredLicenses).toBeUndefined();
    expect(permitText.maxEmployees).toBe(19);

    const feeText = extractHardEligibilityLimits(
      "Eligible costs include payment of initial certification or initial licensing fees that must result in the business's receipt of the corresponding certification or license. Training, certification, license and dues are allowed costs.",
    );
    expect(feeText.requiredLicenses).toBeUndefined();
  });

  it("labels mixed early and established stage wording as a broad stage range", () => {
    const labels = hardLimitLabels({
      stageTags: ["established", "operating", "startup", "early_stage", "growth"],
    });
    expect(labels).toContain("Stage: early-stage through established businesses");
  });

  it("reads common tenure wording and keeps eligible-use or averaged-sales wording out", () => {
    expect(
      extractHardEligibilityLimits("Businesses must have 5 or more years in business.")
        .minMonthsInBusiness,
    ).toBe(60);
    expect(extractHardEligibilityLimits("5+ years in business").minMonthsInBusiness).toBe(60);
    expect(
      extractHardEligibilityLimits("Must have been in business 5 years or more.")
        .minMonthsInBusiness,
    ).toBe(60);
    expect(
      extractHardEligibilityLimits(
        "Eligible activities include hiring employees and buying equipment.",
      ).eligibleIndustries,
    ).toBeUndefined();
    expect(
      extractHardEligibilityLimits(
        "Commercial sales averaging $9 million or less over three years.",
      ).maxAnnualRevenue,
    ).toBeUndefined();
  });

  it("reads a startup-only rule as early stage only, not an excluded industry", () => {
    const limits = extractHardEligibilityLimits(
      "This program is for startups only. Established businesses are not eligible.",
    );
    expect(limits.stageTags).toEqual(["startup", "early_stage"]);
    expect(limits.excludedIndustries).toBeUndefined();
  });

  it("treats broad stage wording as all stages and drops scope-only excluded items", () => {
    for (const text of [
      "New and established businesses may apply.",
      "Open to small businesses and startups.",
      "For new and existing businesses.",
      "Based in the United States at any business stage, including idea stage.",
      "Business idea or existing business.",
    ]) {
      expect(extractHardEligibilityLimits(text).stageTags).toEqual(
        expect.arrayContaining(["all_stages"]),
      );
    }
    expect(
      extractHardEligibilityLimits("This program does not fund businesses outside Ohio.")
        .excludedIndustries,
    ).toBeUndefined();
  });

  it("does not read New York or other New place names as an early-stage word", () => {
    const limits = extractHardEligibilityLimits(
      "Physical New York presence and at least one year operating.",
    );
    expect(limits.stageTags).toEqual(expect.arrayContaining(["established", "operating"]));
    expect(limits.stageTags).not.toContain("all_stages");
    expect(limits.minMonthsInBusiness).toBe(12);
    const row = directoryPreviewPrograms("2026-12-22").find(
      (item) => item.id === "ny-global-ny-step",
    );
    expect(row).toBeTruthy();
    expect(row?.stage_tags).toEqual(expect.arrayContaining(["established"]));
  });
});

describe("startup-only and signed-in hard limit wiring", () => {
  const owner: OwnerFacts = {
    ...EMPTY_OWNER_FACTS,
    entityType: "LLC",
    hasEin: true,
    yearsInBusiness: 4,
    employeeCount: 3,
    state: "IA",
    city: "Davenport",
    ownerType: "none",
    hasUei: false,
    monthsInBusiness: 48,
    annualRevenue: 180_000,
    ownerAgeBand: "25_39",
    hasRequiredLicenses: true,
    lifecycleStage: "Established Business (1+ Years)",
  };
  const startupTags = ["startup", "early_stage"];

  it("blocks an established business on a startup-only rule in screen, preview, playbook and scoring", () => {
    expect(screenEligibility(owner, { title: "Startup only", stageTags: startupTags }).status).toBe(
      "blocked",
    );
    expect(
      screenEligibility(
        { ...owner, lifecycleStage: "Early Business", monthsInBusiness: 6 },
        { title: "Startup only", stageTags: startupTags },
      ).status,
    ).toBe("eligible");

    const baseFilters: PreviewFilters = {
      business: businessFor("retail"),
      state: "all",
      owner: "any",
      matchRequired: "any",
      closesThisMonth: false,
      fundingForm: "any",
      sort: "closing",
      today: "2026-12-22",
    };
    const row: PreviewProgram = {
      id: "startup-only",
      title: "Startup Only Grant",
      funder_name: "Example Funder",
      funder: "Example Funder",
      amount_max: 10_000,
      close_date: "2027-05-01",
      is_rolling: false,
      states: [],
      summary_text: "For startups only.",
      deadline_text: null,
      origin: "live",
      eligibility_line: "Open to startups only.",
      eligible_entity_types: ["for_profit"],
      region: { scope: "nationwide", states: [] },
      match_required: false,
      stage_tags: startupTags,
    };
    expect(applyFilters([row], { ...baseFilters, monthsInBusiness: 48 }).matches).toHaveLength(0);
    expect(applyFilters([row], { ...baseFilters, monthsInBusiness: 6 }).matches).toHaveLength(1);

    const playbook = buildGrantPlaybook({
      grantId: "startup-only",
      title: "Startup Only Grant",
      noticeText: "This program is for startups only. Established businesses are not eligible.",
    });
    expect(
      evaluateGrantPlaybook(playbook, { lifecycleStage: owner.lifecycleStage }).blockers.join(" "),
    ).toMatch(/startup|early-stage/iu);

    const scored = scoreGrantOpportunity({
      opportunity: {
        id: "startup-only",
        title: "Startup Only Grant",
        eligibleEntityTypes: ["for_profit"],
        geographicScope: { level: "national", allowedStates: ["ALL"] },
        summaryText: "For startups only.",
        stageTags: startupTags,
      },
      profile: {
        projectName: "Shop",
        entityType: "LLC",
        sectorCode: "RT",
        industry: "Retail shop",
        lifecycleStage: owner.lifecycleStage ?? "",
        fundingPurpose: "Equipment",
        fundingGoal: "10000",
        location: "Davenport, IA",
        demographics: [],
        monthsInBusiness: 48,
      },
      evidence: [],
    });
    expect(scored.eligible).toBe(false);
    expect(scored.hardDisqualifiers.join(" ")).toMatch(/startup|early-stage/iu);
  });

  it("checks named eligible and excluded industries in the eligibility screen", () => {
    expect(
      screenEligibility(
        owner,
        { title: "Retail only", eligibleIndustries: ["retail"] },
        { industryText: "software company" },
      ).status,
    ).toBe("blocked");
    expect(
      screenEligibility(
        owner,
        { title: "No gambling", excludedIndustries: ["gambling"] },
        { industryText: "gambling parlor" },
      ).status,
    ).toBe("blocked");
  });

  it("merges quiz employee and month answers into the eligibility screen facts", () => {
    const merged = factsWithQuizAnswers(EMPTY_OWNER_FACTS, {
      b_employees: 4,
      b_months: 30,
    });
    expect(merged).toMatchObject({
      employeeCount: 4,
      monthsInBusiness: 30,
      yearsInBusiness: 2,
    });
  });

  it("does not turn soft curated industry tags into exclusive eligible industries", () => {
    const rows = directoryPreviewPrograms("2026-12-22");
    const ohio = rows.find((item) => item.id === "oh-bwc-safety-intervention-grant");
    expect(ohio).toBeTruthy();
    expect(ohio?.eligible_industries ?? []).toEqual([]);
    const program = directoryPrograms.find(
      (item) => item.id === "oh-bwc-safety-intervention-grant",
    );
    expect(program).toBeTruthy();
    const verdict = draftVerdictForFacts(
      { ...owner, state: "OH", city: "Columbus" },
      {
        id: program!.id,
        title: program!.title,
        funder: program!.funderName,
        eligibilityReason: program!.eligibilityLine ?? "",
        summaryText: program!.summaryText ?? "",
        prerequisites: program!.prerequisites ?? [],
        screen: { title: program!.title },
      },
      "Salon",
    );
    expect(verdict.code).not.toBe("industry_limit");
  });

  it("keeps Galaxy, Kalamazoo and Greenville open to established businesses", () => {
    const rows = directoryPreviewPrograms("2026-12-22");
    // Kalamazoo closed on December 11, 2026, so its preview row is hidden. Its
    // own words still set a one-year floor, not a startup-only limit.
    expect(rows.map((row) => row.id)).not.toContain("kalamazoo-micro-enterprise-grants");
    const base = {
      business: businessFor("any"),
      state: "all",
      owner: "any" as const,
      matchRequired: "any" as const,
      closesThisMonth: false,
      fundingForm: "any" as const,
      sort: "closing" as const,
      today: "2026-12-22",
      monthsInBusiness: 48,
    };
    const galaxy = rows.find((row) => row.id === "galaxy-grant-women-minority");
    expect(galaxy?.stage_tags).toEqual(expect.arrayContaining(["all_stages"]));
    expect(classify(galaxy!, { ...base, owner: "woman" })).toBe("match");
    const kalamazoo = directoryPrograms.find(
      (program) => program.id === "kalamazoo-micro-enterprise-grants",
    );
    expect(kalamazoo?.status).toBe("closed");
    const kalamazooLimits = extractHardEligibilityLimits(
      [
        kalamazoo!.title,
        kalamazoo!.summaryText ?? "",
        kalamazoo!.eligibilityLine ?? "",
        ...(kalamazoo!.prerequisites ?? []),
      ]
        .filter(Boolean)
        .join("\n"),
    );
    expect(kalamazooLimits.stageTags).not.toContain("startup");
    expect(kalamazooLimits.stageTags).toEqual(expect.arrayContaining(["established"]));
    expect(kalamazooLimits.minMonthsInBusiness).toBe(12);
    const greenville = rows.find((row) => row.id === "sc-greenville-opportunity-microenterprise");
    expect(greenville?.stage_tags).toEqual(expect.arrayContaining(["all_stages"]));
    expect(classify(greenville!, { ...base, state: "SC", location: "Greenville, SC" })).toBe(
      "match",
    );
  });

  it("carries structured hard limits from live and unified scoring inputs", () => {
    const live = scoringInputFromLiveGrant({
      id: "live-limits",
      number: "LIVE-1",
      title: "Live Startup Grant",
      agency: "Agency",
      openDate: "2026-01-01",
      closeDate: "2027-01-01",
      daysLeft: 100,
      awardCeiling: 10000,
      awardFloor: 1000,
      numberOfAwards: 1,
      eligibility: ["Small businesses"],
      categories: ["Business"],
      url: "https://example.gov/live",
      description: "This program is for startups only. Annual revenue under $250,000.",
      eligibilityNotes: "Eligible industries include retail.",
    });
    expect(live).toMatchObject({
      maxAnnualRevenue: 250_000,
      eligibleIndustries: ["retail"],
      stageTags: ["startup", "early_stage"],
    });
    const unified = scoringInputFromUnifiedGrant({
      id: "unified-limits",
      title: "Unified Startup Grant",
      funderName: "Funder",
      eligibleEntityTypes: ["for_profit"],
      demographicSetAsides: [],
      awardFloor: 0,
      awardCeiling: 10000,
      costSharingRequired: false,
      summaryText: "For startups only.",
      eligibleIndustries: ["retail"],
      requiredLicenses: ["business license"],
      stageTags: ["startup", "early_stage"],
    } as unknown as Parameters<typeof scoringInputFromUnifiedGrant>[0]);
    expect(unified).toMatchObject({
      eligibleIndustries: ["retail"],
      requiredLicenses: ["business license"],
      stageTags: ["startup", "early_stage"],
    });
  });
});
