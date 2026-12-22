import { coreDocSlots, sectorName, vaultSlotLabel, type UnifiedGrant } from "@/lib/grants";
import { AUTOPILOT_REQUIREMENTS } from "@/lib/autopilot-readiness";
import {
  listingRequiresPriorFederalAward,
  mentionsDirectToPhaseTwo,
} from "@/lib/grants/prior-award";
import {
  detectProgramDomains,
  domainMismatchReason,
  profileMatchesProgramDomain,
} from "@/lib/grants/program-domain";
import { businessForIndustry, tradeFitsText } from "@/lib/grants/preview-fit";
import {
  entityRequirementDisqualification,
  semanticProfileForBusiness,
  semanticTradeDisqualification,
  stageRequirementDisqualification,
} from "@/lib/grants/business-semantic-profile";
import { businessStageFromLifecycle } from "@/lib/business-stage";
import {
  isNonBusinessFederalNotice,
  isResearchOnlyFederalListing,
} from "@/lib/grants/federal-relevance";
import {
  sectorLockForListing,
  sectorLockMatchesProfile,
  sectorMismatchReason,
} from "@/lib/grants/sector-gate";
import { federalGeographicScope, mergeGeographicScopes } from "@/lib/grants/federal-geography";
import { ageRangeForBand } from "@/lib/grants-gov/applicant-requirements";
import {
  compactLimits,
  evaluateHardLimits,
  extractHardEligibilityLimits,
} from "@/lib/grants/hard-limits";
import { reportedAwardOdds, resolveAwardOdds, type ReportedOdds } from "@/lib/grants/award-odds";
import {
  evaluateHonestEligibility,
  demographicRequirementMatches,
  entityMode,
  isEntityEligible,
  isOtherCityOnly,
  isOtherStateOnly,
  monthsInBusinessRange,
  parseLocation,
  placeNameMatches,
  stateCodeFromLocation,
  stateFromLocation,
  type HonestEligibilityGrant,
  type LiveGrant,
} from "@/lib/grants-gov/rules";

/** The five fit pillars add up to this, and the UI shows it as the denominator. */
export const MAX_FIT_SCORE = 55;

export type GrantScoringProfile = {
  projectName: string;
  entityType: string;
  sectorCode: string;
  industry: string;
  lifecycleStage: string;
  fundingPurpose: string;
  fundingGoal: string;
  location: string;
  problemStatement?: string | undefined;
  solutionArchitecture?: string | undefined;
  /** The founder's own story from Business basics. It ranks matches; it is never an eligibility gate. */
  businessStory?: string | undefined;
  demographics: readonly string[];
  monthsInBusiness?: number | null;
  demographicTags?: readonly string[] | null;
  annualRevenue?: number | null;
  employeeCount?: number | null;
  incomeBand?: string | null;
  samStatus?: string | null;
  naicsCode?: string | null;
  ownerAge?: number | null;
  ownerAgeBand?: string | null;
  hasRequiredLicenses?: boolean | null;
};

export type GrantScoringEvidence = {
  slotKey: string;
  categoryTag?: string | null;
  grantId?: string | null;
};

export type ReportedMetric = {
  value: number;
  sourceUrl: string;
};

export type CompetitionMetrics = {
  historicalAwards?: ReportedMetric;
  historicalApplications?: ReportedMetric;
  applicantCount?: ReportedMetric;
  awardsPerCycle?: ReportedMetric;
  unspentFunds?: ReportedMetric;
};

type Requirement = {
  evidenceId: string;
  autoMatchVaultTag: string;
  category: string;
  isMandatory: boolean;
};

export type ScoringOpportunity = {
  id: string;
  title: string;
  grantTier?: "Federal" | "State" | "Local" | "Foundation";
  agency?: string | undefined;
  funderName?: string | undefined;
  eligibility?: string[];
  categories?: string[];
  numberOfAwards?: number | null;
  naicsCodes?: readonly string[];
  openDate?: string | null;
  closeDate?: string | null;
  costSharePercentage?: number | null;
  prerequisites?: readonly string[];
  countryScope?: "US" | "US_CA";
  industryTags?: readonly string[];
  requiresPriorFederalAward?: boolean;
  requiresPrototype?: boolean;
  requiresDesignatedDistrict?: boolean;
  minEmployees?: number | null;
  unspentFundsReported?: boolean;
  eligibleEntityTypes?: readonly UnifiedGrant["eligibleEntityTypes"][number][];
  demographicSetAsides?: readonly UnifiedGrant["demographicSetAsides"][number][];
  demographicTags?: readonly string[];
  requiresStrictDemographic?: boolean;
  /** Every listed set-aside is required, not one of them. */
  requiresAllDemographics?: boolean;
  requiredDocuments?: readonly string[];
  geographicScope?: UnifiedGrant["geographicScope"];
  geographicRestriction?: LiveGrant["geographicRestriction"];
  summaryText?: string | undefined;
  requiredEvidence?: Requirement[];
  competitionMetrics?: CompetitionMetrics;
  status?: "open" | "closed" | "unknown" | string;
  directoryOnly?: boolean;
  eligibleStates?: readonly string[] | null;
  minMonthsInBusiness?: number | null;
  /** Inclusive employee cap the funder states (e.g. "five or fewer employees"). */
  maxEmployees?: number | null;
  /** Structured hard limits read from the funder's own words. */
  maxAnnualRevenue?: number | null;
  maxYearsInBusiness?: number | null;
  minAge?: number | null;
  maxAge?: number | null;
  eligibleIndustries?: readonly string[];
  excludedIndustries?: readonly string[];
  requiredLicenses?: readonly string[];
  /** Program requires low/moderate-income (HUD) eligibility. */
  requiresLowIncome?: boolean;
  stageTags?: readonly string[];
  awardFloor?: number | null;
  awardCeiling?: number | null;
  costSharingRequired?: boolean;
};

export type CompetitionComponent = {
  id:
    | "award_rate"
    | "applicant_scarcity"
    | "awards_per_cycle"
    | "unspent_funds"
    | "geographic_fence"
    | "friction_passed"
    | "fast_turnaround"
    | "set_aside_lock";
  /** Measured counts change the score. Context facts never do. */
  kind: "measured" | "context";
  label: string;
  score: number;
  source: "reported" | "estimated";
  explanation: string;
  sourceUrl?: string;
};

export type GrantScore = {
  eligible: boolean;
  vaultReadiness: {
    score: number;
    readyDocuments: number;
    totalDocuments: number;
    missing: string[];
    reasons: string[];
  };
  personalLowCompetitionScore: number | null;
  lowCompetitionScore: number | null;
  lowCompetitionTier: "Low" | "Moderate" | "High" | "Insufficient data";
  dataConfidence: "Reported" | "Estimated" | "Not estimable";
  whyLowCompetition: string[];
  qualificationProof: string[];
  historicalAwardRatePct: number | null;
  /** Share from reported award and applicant counts; never guessed. */
  reportedOdds: ReportedOdds;
  competitionDataStatus: "reported" | "mixed" | "estimated" | "partial" | "insufficient data";
  competitionComponents: CompetitionComponent[];
  eligibilityReasons: string[];
  hardDisqualifiers: string[];
  /** Program requirements the app cannot verify; confirm before spending time on the application. */
  fitWarnings: string[];
  fitScore: number;
  requiresSamWarning: boolean;
  fitBreakdown: {
    operatingStage: number;
    awardAndMatchBurden: number;
    demographicAndGeographicPriority: number;
    eligibilityMatch: number;
    vaultReadiness: number;
  };
};

export function standardizedDemographicTags(tags: readonly string[]): string[] {
  const aliases: Array<[string, RegExp]> = [
    ["black_owned", /black|african diaspora/],
    ["hispanic_owned", /hispanic|latino/],
    ["asian_owned", /asian/],
    ["pacific_islander_owned", /pacific islander|native hawaiian/],
    ["indigenous_owned", /indigenous|native american|alaska native|tribal/],
    ["mena_owned", /middle eastern|north african|mena/],
    ["immigrant_owned", /immigrant|refugee|first generation/],
    ["women_owned", /women owned|woman owned|female|wosb/],
    ["lgbtq_owned", /lgbtq|lgbt owned/],
    ["veteran_owned", /veteran/],
    ["military_spouse_owned", /military spouse/],
    ["disability_owned", /disability|disabled founder/],
    ["rural_business", /rural/],
    ["hubzone_or_low_income", /hubzone|opportunity zone|low income/],
    ["student_founder", /student|college|university/],
  ];
  return [
    ...new Set(
      tags.flatMap((tag) => {
        const normalizedTag = normalize(tag);
        const mapped = aliases
          .filter(([, pattern]) => pattern.test(normalizedTag))
          .map(([standardized]) => standardized);
        return mapped.length ? mapped : [tag];
      }),
    ),
  ];
}

/**
 * Tags that describe the owner or a set-aside, not a business fact. A saved
 * profile keeps only these, so a stage, purpose or trade answer never lands in
 * the demographics list as if it were an identity group.
 */
const IDENTITY_TAGS = new Set([
  "women_owned",
  "veteran_owned",
  "military_spouse_owned",
  "immigrant_owned",
  "lgbtq_owned",
  "disability_owned",
  "indigenous_owned",
  "justice_impacted",
  "hubzone_or_low_income",
  "black_owned",
  "hispanic_owned",
  "asian_owned",
  "pacific_islander_owned",
  "mena_owned",
  "minority_owned",
  "rural_business",
  "student_founder",
]);

/** The identity part of a tag list, standardized and in order. */
export function identityTagsOnly(tags: readonly string[]): string[] {
  return standardizedDemographicTags(tags).filter((tag) => IDENTITY_TAGS.has(tag));
}

/** Only reported award and applicant counts can change the competition score. */
const COMPETITION_WEIGHTS = {
  award_rate: 60,
  applicant_scarcity: 40,
} as const;

const normalize = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const words = (value: string) =>
  new Set(
    normalize(value)
      .split(/\s+/)
      .filter((word) => word.length > 3),
  );

function overlapScore(needles: string[], haystack: string): number {
  const wanted = new Set(needles.flatMap((needle) => [...words(needle)]));
  if (!wanted.size || !haystack.trim()) return 0;
  const available = words(haystack);
  let matches = 0;
  for (const word of wanted) if (available.has(word)) matches += 1;
  return Math.round((matches / wanted.size) * 100);
}

function matchesSetAside(setAside: string, demographics: readonly string[]): boolean {
  return demographicRequirementMatches([setAside], demographics);
}

function entityMatchesUnifiedGrant(
  entityType: string,
  allowed: readonly UnifiedGrant["eligibleEntityTypes"][number][],
): boolean {
  const normalized = normalize(entityType);
  const applicantType = /church|faith/.test(normalized)
    ? "church"
    : /fiscal sponsor/.test(normalized)
      ? "fiscal_sponsor"
      : /501|nonprofit|non profit/.test(normalized)
        ? "nonprofit_501c3"
        : /individual|pre launch founder/.test(normalized)
          ? "individual"
          : "for_profit";
  return allowed.includes(applicantType);
}

function stateMatches(allowedStates: readonly string[], profileLocation: string): boolean {
  const stateCode = stateCodeFromLocation(profileLocation);
  const stateName = stateFromLocation(profileLocation);
  return allowedStates.some((allowed) => {
    const value = allowed.trim().toUpperCase();
    return (
      value === "ALL" ||
      value === "NATIONAL" ||
      value === "US" ||
      value === stateCode ||
      allowed.trim().toLowerCase() === stateName?.toLowerCase()
    );
  });
}

/** Plain-language aliases so an industry tag can meet the words applicants use. */
const INDUSTRY_TAG_ALIASES: Record<string, readonly string[]> = {
  technology: [
    "software",
    "saas",
    "artificial intelligence",
    "ai",
    "data",
    "platform",
    "app",
    "tech",
    "information technology",
    "cybersecurity",
  ],
  "information technology": [
    "software",
    "saas",
    "artificial intelligence",
    "ai",
    "data",
    "platform",
    "app",
    "tech",
    "cybersecurity",
  ],
  "artificial intelligence": ["ai", "machine learning", "software", "technology", "data"],
  cybersecurity: ["security", "software", "technology", "information technology", "data"],
  "advanced manufacturing": [
    "manufacturing",
    "factory",
    "production",
    "fabrication",
    "maker",
    "3d printing",
  ],
  manufacturing: ["factory", "production", "fabrication", "maker", "assembly"],
  bioscience: [
    "biotech",
    "biotechnology",
    "life sciences",
    "pharmaceutical",
    "medical device",
    "therapeutics",
    "diagnostics",
  ],
  biotech: ["bioscience", "biotechnology", "life sciences", "pharmaceutical"],
  "life sciences": ["bioscience", "biotech", "biotechnology", "medical device"],
  agriculture: ["farm", "farming", "agribusiness", "agricultural", "ranch", "crop", "livestock"],
  farm: ["farming", "agriculture", "agribusiness", "ranch", "crop", "livestock"],
  farming: ["farm", "agriculture", "agribusiness", "ranch", "crop", "livestock"],
  agribusiness: ["agriculture", "farm", "farming", "ranch", "crop", "livestock"],
  retail: [
    "store",
    "shop",
    "storefront",
    "boutique",
    "restaurant",
    "cafe",
    "bakery",
    "food service",
    "hospitality",
  ],
  grocery: ["grocery store", "supermarket", "food store", "convenience store", "food retail"],
  "food retail": ["grocery", "supermarket", "food store", "convenience store", "food retail"],
  "child care": [
    "childcare",
    "child care",
    "child day care",
    "daycare",
    "day care",
    "preschool",
    "early childhood",
    "nursery school",
  ],
  "child day care": [
    "childcare",
    "child care",
    "daycare",
    "day care",
    "preschool",
    "early childhood",
    "nursery school",
  ],
  daycare: [
    "childcare",
    "child care",
    "child day care",
    "day care",
    "preschool",
    "early childhood",
  ],
  "early childhood": ["childcare", "child care", "child day care", "daycare", "preschool"],
  facilities: ["cleaning", "janitorial", "facility", "maintenance", "property management"],
  "etsy sellers": [
    "etsy",
    "ecommerce",
    "e-commerce",
    "online store",
    "shopify",
    "marketplace",
    "craft",
    "maker",
  ],
  "online shop or e-commerce": [
    "etsy",
    "ecommerce",
    "e-commerce",
    "online store",
    "shopify",
    "marketplace",
  ],
  "sidewalk vendor": [
    "food truck",
    "street food",
    "sidewalk vendor",
    "vendor",
    "market stall",
    "cart",
  ],
  "pet food": ["pet", "pet food", "dog food", "cat food", "veterinary"],
  wholesale: ["wholesale", "distributor", "distribution", "supplier"],
  export: ["export", "exporter", "international trade", "global market", "trade show"],
  import: ["import", "importer", "international trade", "global sourcing"],
  "international trade": ["export", "import", "exporter", "importer", "global market"],
  creative: [
    "artist",
    "designer",
    "photography",
    "photographer",
    "music",
    "musician",
    "maker",
    "craft",
    "creative",
  ],
  design: ["designer", "graphic design", "creative", "illustrator"],
  photography: ["photographer", "photography", "videograph"],
  music: ["musician", "music", "artist", "performer"],
  maker: ["maker", "craft", "artisan", "handmade"],
  "energy efficiency": ["energy", "efficiency", "weatherization", "retrofit"],
  energy: ["energy efficiency", "weatherization", "retrofit", "solar", "renewable"],
  "auto repair": ["auto", "automotive", "mechanic", "car repair", "detailing"],
  construction: ["contractor", "trades", "plumbing", "electrical", "hvac", "builder"],
  landscaping: ["landscaping", "lawn", "garden", "nursery", "tree service"],
  logistics: ["trucking", "delivery", "freight", "courier", "transportation", "shipping"],
  healthcare: ["health", "medical", "clinic", "dental", "pharmacy", "therapy", "therapist"],
  consulting: ["consultant", "professional services", "advisory", "coaching"],
  research: ["research", "research and development", "laboratory", "lab"],
};

/**
 * A program that names target industries only fits an applicant whose industry
 * overlaps one of them. "Advanced manufacturing" is not a gold mine, and a
 * generic small-business grant with no tags stays open to every industry.
 */
function profileHasPhrase(profileText: string, phrase: string): boolean {
  const wanted = normalize(phrase);
  if (!wanted) return false;
  const escaped = wanted.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|\\s)${escaped}(?:\\s|$)`, "u").test(profileText);
}

export function industryTagsMatchProfile(
  tags: readonly string[],
  profile: Pick<GrantScoringProfile, "industry" | "sectorCode">,
): boolean {
  const profileText = normalize(
    `${profile.industry} ${profile.sectorCode} ${sectorName(profile.sectorCode)}`,
  );
  const profileTokens = new Set(profileText.split(" ").filter(Boolean));
  return tags.some((tag) => {
    const normalizedTag = normalize(tag);
    if (!normalizedTag) return false;
    // Match whole words only: "ai" must not match inside "hair" or "braiding".
    if (profileHasPhrase(profileText, normalizedTag)) return true;
    const tagTokens = normalizedTag.split(" ").filter((token) => token.length > 2);
    if (tagTokens.length && tagTokens.every((token) => profileTokens.has(token))) return true;
    return (INDUSTRY_TAG_ALIASES[normalizedTag] ?? []).some((alias) => {
      const normalizedAlias = normalize(alias);
      if (!normalizedAlias) return false;
      if (profileHasPhrase(profileText, normalizedAlias)) return true;
      const aliasTokens = normalizedAlias.split(" ").filter((token) => token.length > 2);
      return aliasTokens.length > 0 && aliasTokens.every((token) => profileTokens.has(token));
    });
  });
}

function hasFederalAwardEvidence(evidence: readonly GrantScoringEvidence[]): boolean {
  return evidence.some((document) => {
    // Normalise underscores and hyphens so `phase_i_award` and `sbir_phase_i`
    // read as words. A Phase II record alone is not proof of Phase I work.
    const text = `${document.slotKey} ${document.categoryTag ?? ""}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    if (/\bphase\s*(?:i|1)\b|\bfederal award\b/.test(text)) return true;
    if (/\bphase\s*(?:ii|2)\b/.test(text)) return false;
    return /\b(?:sbir|sttr)\b/.test(text);
  });
}

function tenureRange(profile: GrantScoringProfile) {
  return monthsInBusinessRange({
    lifecycle_stage: profile.lifecycleStage,
    ...(profile.monthsInBusiness === undefined
      ? {}
      : { months_in_business: profile.monthsInBusiness }),
  });
}

function computeVaultReadiness(
  opportunity: ScoringOpportunity,
  profile: GrantScoringProfile,
  evidence: readonly GrantScoringEvidence[],
): {
  score: number;
  readyDocuments: number;
  totalDocuments: number;
  missing: string[];
  reasons: string[];
} {
  const mandatory = opportunity.requiredEvidence?.filter((item) => item.isMandatory) ?? [];
  const matchingEvidence = (tag: string) =>
    evidence.some(
      (doc) =>
        (doc.grantId === opportunity.id || !doc.grantId) &&
        (doc.slotKey === tag || doc.categoryTag === tag),
    );

  if (mandatory.length) {
    const missing = mandatory.filter(
      (item) => !matchingEvidence(item.evidenceId) && !matchingEvidence(item.autoMatchVaultTag),
    );
    return {
      score: Math.round(((mandatory.length - missing.length) / mandatory.length) * 100),
      readyDocuments: mandatory.length - missing.length,
      totalDocuments: mandatory.length,
      missing: missing.map((item) => item.evidenceId),
      reasons: missing.map(
        (item) => `Required Vault evidence is missing: ${vaultSlotLabel(item.evidenceId)}.`,
      ),
    };
  }

  const requiredDocuments = opportunity.requiredDocuments ?? [];
  if (requiredDocuments.length) {
    const missing = requiredDocuments.filter((slot) => !matchingEvidence(slot));
    return {
      score: Math.round(
        ((requiredDocuments.length - missing.length) / requiredDocuments.length) * 100,
      ),
      readyDocuments: requiredDocuments.length - missing.length,
      totalDocuments: requiredDocuments.length,
      missing,
      reasons: [
        `${requiredDocuments.length - missing.length} of ${requiredDocuments.length} grant-specific Vault documents are available.`,
        ...missing.map((slot) => `Required Vault evidence is missing: ${vaultSlotLabel(slot)}.`),
      ],
    };
  }

  const baseline = coreDocSlots(profile.entityType, profile.lifecycleStage).filter(
    (slot) => slot.required,
  );
  const available = baseline.filter((slot) => matchingEvidence(slot.key));
  const missing = baseline.filter((slot) => !matchingEvidence(slot.key));
  return {
    score: baseline.length ? Math.round((available.length / baseline.length) * 100) : 0,
    readyDocuments: available.length,
    totalDocuments: baseline.length,
    missing: missing.map((slot) => slot.key),
    reasons: [
      `${available.length} of ${baseline.length} baseline Vault documents are available; grant-specific requirements have not been parsed.`,
      ...missing.map((slot) => `Baseline Vault evidence is missing: ${slot.name}.`),
    ],
  };
}

function buildCompetitionComponents(
  opportunity: ScoringOpportunity,
  profile: GrantScoringProfile,
  evidence: readonly GrantScoringEvidence[],
): CompetitionComponent[] {
  const metrics = opportunity.competitionMetrics;
  const result: CompetitionComponent[] = [];

  const historicalAwards = metrics?.historicalAwards;
  const historicalApplications = metrics?.historicalApplications;
  if (historicalAwards && historicalApplications && historicalApplications.value > 0) {
    const awardCount = historicalAwards.value;
    const applications = historicalApplications.value;
    const sourceUrl = historicalAwards.sourceUrl;
    result.push({
      id: "award_rate",
      kind: "measured",
      label: "Reported award rate",
      score: Math.round(Math.max(0, Math.min(awardCount / applications, 1)) * 100),
      source: "reported",
      explanation: `${awardCount} awards / ${applications} applications reported`,
      sourceUrl,
    });
  }

  if (metrics?.applicantCount && metrics.applicantCount.value > 0) {
    const applicantCount = Math.max(0, metrics.applicantCount.value);
    result.push({
      id: "applicant_scarcity",
      kind: "measured",
      label: "Reported applicant volume",
      score: Math.round((1 - Math.min(applicantCount, 1000) / 1000) * 100),
      source: "reported",
      explanation: `${applicantCount} applicants reported; the scale is a signal, not odds: 0 applicants = 100 and 1,000 or more = 0`,
      sourceUrl: metrics.applicantCount.sourceUrl,
    });
  }

  if (metrics?.unspentFunds && metrics.unspentFunds.value > 0) {
    result.push({
      id: "unspent_funds",
      kind: "context",
      label: "Unspent program funds",
      score: 100,
      source: "reported",
      explanation: `${metrics.unspentFunds.value.toLocaleString("en-US")} in reported unspent funds; this is a fact, not an award rate`,
      sourceUrl: metrics.unspentFunds.sourceUrl,
    });
  }

  const scope = opportunity.geographicScope;
  if (scope && opportunity.grantTier) {
    const stateMatch = !!scope.allowedStates?.includes(stateCodeFromLocation(profile.location));
    const localPlace = parseLocation(profile.location);
    const localCityOk = scope.allowedCities?.length
      ? placeNameMatches(scope.allowedCities, localPlace.city)
      : null;
    const localCountyOk = scope.allowedCounties?.length
      ? placeNameMatches(scope.allowedCounties, localPlace.county)
      : null;
    const localPlaceMatch =
      localCityOk === null && localCountyOk === null
        ? true
        : localCityOk === true || localCountyOk === true;
    const localMatch = scope.allowedStates?.length
      ? stateMatch && localPlaceMatch
      : localPlaceMatch;
    let geographicScore = 10;
    let geographicExplanation = "National / open geographic scope";
    if (scope.level === "local_county") {
      geographicScore = localMatch ? 45 : 0;
      geographicExplanation = localMatch
        ? "Local/county eligibility is restricted to your intake location"
        : "Local/county eligibility does not match your intake location";
    } else if (scope.level === "state_specific") {
      geographicScore = stateMatch ? 35 : 0;
      geographicExplanation = stateMatch
        ? "State-only eligibility matches your intake state"
        : "State-only eligibility does not match your intake state";
    } else if (/rural|hubzone/i.test(opportunity.summaryText ?? "")) {
      geographicScore = 35;
      geographicExplanation = "Federal rural/HUBZone geographic fence matches your profile";
    }
    result.push({
      id: "geographic_fence",
      kind: "context",
      label: "Geographic scope",
      score: geographicScore,
      source: "estimated",
      explanation: geographicExplanation,
    });
  }

  const prerequisites = opportunity.prerequisites ?? [];
  if (prerequisites.length) {
    const hasSam = prerequisites.some((item) => /SAM|UEI|CAGE/i.test(item));
    const hasRegistration = prerequisites.some((item) => /state|registration/i.test(item));
    const hasMatch =
      opportunity.costSharePercentage !== null &&
      opportunity.costSharePercentage !== undefined &&
      opportunity.costSharePercentage > 0;
    const samPassed =
      hasSam &&
      evidence.some((doc) => /sam|uei|cage/i.test(`${doc.slotKey} ${doc.categoryTag ?? ""}`));
    const registrationPassed =
      hasRegistration &&
      evidence.some((doc) =>
        /registration|good.standing|license|permit/i.test(
          `${doc.slotKey} ${doc.categoryTag ?? ""}`,
        ),
      );
    const matchPassed = evidence.some((doc) =>
      /financial|budget|match|cost.share|vendor.quote/i.test(
        `${doc.slotKey} ${doc.categoryTag ?? ""}`,
      ),
    );
    const passedCount =
      (samPassed ? 1 : 0) + (registrationPassed ? 1 : 0) + (hasMatch ? (matchPassed ? 1 : 0) : 0);
    if (passedCount > 0) {
      const passedLabels = [
        samPassed ? "SAM.gov/UEI" : "",
        registrationPassed ? "state registration" : "",
        hasMatch && matchPassed ? "cost-share/match" : "",
      ].filter(Boolean);
      result.push({
        id: "friction_passed",
        kind: "context",
        label: "Requirements you already meet",
        score: Math.min(30, 15 + passedCount * 5),
        source: "estimated",
        explanation: `Your intake/Vault confirms: ${passedLabels.join(", ")}`,
      });
    }
  }

  const toDate = (value?: string | null) => {
    if (!value) return null;
    const parsed = /^\d{2}\/\d{2}\/\d{4}$/.test(value)
      ? new Date(`${value.slice(6)}-${value.slice(0, 2)}-${value.slice(3, 5)}T00:00:00Z`)
      : new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  };
  const open = toDate(opportunity.openDate);
  const close = toDate(opportunity.closeDate);
  if (open && close) {
    const windowDays = Math.ceil((close.getTime() - open.getTime()) / 86400000);
    if (windowDays > 0 && windowDays < 30) {
      const coreReady = evidence.some((doc) =>
        /ein|business_plan|photo_id|pitch_deck/i.test(doc.slotKey),
      );
      result.push({
        id: "fast_turnaround",
        kind: "context",
        label: "Short application window",
        score: coreReady ? 15 : 0,
        source: "estimated",
        explanation: `${windowDays}-day open-to-close window${coreReady ? "; required core Vault assets are ready" : "; core Vault assets are not yet confirmed"}`,
      });
    }
  }

  const setAsides = opportunity.demographicSetAsides ?? [];
  if (opportunity.grantTier && (opportunity.naicsCodes?.length || setAsides.length)) {
    const profileText =
      `${profile.industry} ${profile.sectorCode} ${profile.demographics.join(" ")}`.toLowerCase();
    const matchedSetAside = setAsides.some((item) => matchesSetAside(item, profile.demographics));
    const matchedNaics = opportunity.naicsCodes?.some(
      (code) =>
        profileText.includes(code.toLowerCase()) ||
        profile.industry.toLowerCase().includes(code.toLowerCase()),
    );
    if (matchedSetAside || matchedNaics) {
      result.push({
        id: "set_aside_lock",
        kind: "context",
        label: "Narrow set-aside",
        score: 20,
        source: "estimated",
        explanation: matchedSetAside
          ? "A profile-matched statutory set-aside narrows the applicant pool"
          : "Your profile matches a listed NAICS/sector lock",
      });
    }
  }

  const awardsPerCycle = metrics?.awardsPerCycle?.value ?? opportunity.numberOfAwards ?? null;
  if (awardsPerCycle !== null && Number.isFinite(awardsPerCycle)) {
    result.push({
      id: "awards_per_cycle",
      kind: "context",
      label: "Awards listed per cycle",
      score: Math.round((Math.min(Math.max(awardsPerCycle, 0), 10) / 10) * 100),
      source: "reported",
      explanation: `${awardsPerCycle} awards listed; a fact, not an applicant count`,
      ...(metrics?.awardsPerCycle?.sourceUrl
        ? { sourceUrl: metrics.awardsPerCycle.sourceUrl }
        : {}),
    });
  }
  return result;
}

export function scoreGrantOpportunity(input: {
  opportunity: ScoringOpportunity;
  profile: GrantScoringProfile;
  evidence: readonly GrantScoringEvidence[];
}): GrantScore {
  const { opportunity, profile, evidence } = input;
  const semanticProfile = semanticProfileForBusiness({
    businessStory: profile.businessStory,
    industry: profile.industry,
    fundingPurpose: profile.fundingPurpose,
  });
  const hardDisqualifiers: string[] = [];
  const eligibilityReasons: string[] = [];
  const fitWarnings: string[] = [];
  const missingProfile: Array<[keyof GrantScoringProfile, string]> = [
    ["projectName", "Project name"],
    ["entityType", "Entity type"],
    ["sectorCode", "Sector"],
    ["industry", "Industry"],
    ["lifecycleStage", "Business stage"],
    ["fundingPurpose", "Funding purpose"],
    ["fundingGoal", "Funding goal"],
  ];
  // Matching needs a completed intake: a profile without entity, sector,
  // industry, stage, purpose or goal cannot be scored honestly. The project name
  // is presentational, so a blank one only costs fit. Onboarding enforces the
  // rest before it will save, so this block cannot strand a finished applicant.
  for (const [key, label] of missingProfile) {
    if (String(profile[key]).trim()) continue;
    if (key === "projectName") fitWarnings.push(`Complete the intake field: ${label}.`);
    else hardDisqualifiers.push(`Complete the intake field: ${label}.`);
  }

  if (opportunity.status === "closed" || opportunity.directoryOnly) {
    hardDisqualifiers.push(
      opportunity.status === "closed"
        ? "This opportunity is closed or inactive."
        : "This listing is directory-only and does not accept applications directly.",
    );
  }

  // Grants.gov carries no state column, so a federal notice's own words decide
  // where the money may be spent. Derive that here for every federal listing,
  // including rows already stored as "national", before any eligibility check.
  const isFederalTier = (opportunity.grantTier ?? "Federal") === "Federal";
  const derivedScope = isFederalTier
    ? federalGeographicScope({
        title: opportunity.title,
        summary: opportunity.summaryText,
        eligibilityNotes: (opportunity.prerequisites ?? []).join(" "),
      })
    : null;
  const effectiveScope =
    mergeGeographicScopes(opportunity.geographicScope, derivedScope) ?? opportunity.geographicScope;
  const nonNational = (list: readonly string[] | null | undefined) =>
    (list ?? []).filter(
      (code) => !["ALL", "US", "NATIONAL"].includes(String(code).trim().toUpperCase()),
    );
  const scopeStates = nonNational(effectiveScope?.allowedStates);
  const listedStates = nonNational(opportunity.eligibleStates);
  const sharedStates =
    scopeStates.length && listedStates.length
      ? scopeStates.filter((code) =>
          listedStates.some((listed) => listed.toUpperCase() === code.toUpperCase()),
        )
      : [];
  const effectiveStates = sharedStates.length
    ? sharedStates
    : scopeStates.length
      ? scopeStates
      : listedStates.length
        ? listedStates
        : undefined;
  // Only apply the title place check when the notice is place-fenced. A title
  // like "California National Small Business Equipment Program" that states it
  // is national is left to the national scope, not blocked by its title.
  const titleLocationFenced =
    derivedScope !== null ||
    (effectiveScope?.level !== "national" && opportunity.geographicRestriction !== "national");

  if (opportunity.eligibility) {
    if (!isEntityEligible(opportunity.eligibility, entityMode(profile.entityType))) {
      hardDisqualifiers.push(
        "The official applicant types do not explicitly include this entity, or applicant type is unverified.",
      );
    } else {
      eligibilityReasons.push(
        `Official applicant types include: ${opportunity.eligibility.join(", ")}.`,
      );
    }
  }
  if (
    titleLocationFenced &&
    isOtherStateOnly(opportunity.title, stateFromLocation(profile.location))
  ) {
    hardDisqualifiers.push("The opportunity title restricts eligibility to a different state.");
  }
  if (titleLocationFenced && isOtherCityOnly(opportunity.title, profile.location)) {
    hardDisqualifiers.push(
      "The opportunity title restricts eligibility to a different city than the profile location.",
    );
  }

  if (opportunity.eligibleEntityTypes) {
    if (!entityMatchesUnifiedGrant(profile.entityType, opportunity.eligibleEntityTypes)) {
      hardDisqualifiers.push(
        "The directory's listed entity types do not include this applicant type.",
      );
    } else {
      eligibilityReasons.push(`Applicant entity matches the listed type: ${profile.entityType}.`);
    }
  }

  const profileCountry = parseLocation(profile.location).countryCode;
  // The hard country verdict belongs to evaluateHonestEligibility, which owns
  // eligibility and adds the reason at the end. Here we only warn when the
  // profile does not identify a country at all.
  if (opportunity.countryScope && !profileCountry) {
    fitWarnings.push(
      `This program is limited to applicants based in ${
        opportunity.countryScope === "US_CA" ? "the United States or Canada" : "the United States"
      }; add a state or country to the profile to confirm eligibility.`,
    );
  }

  const industryTags = opportunity.industryTags ?? [];
  if (industryTags.length && !industryTagsMatchProfile(industryTags, profile)) {
    hardDisqualifiers.push(
      `This program targets ${industryTags.join(", ")}; the profile industry (${
        profile.industry || "not stated"
      }) is outside those target industries.`,
    );
  } else if (industryTags.length) {
    eligibilityReasons.push(
      `The profile industry matches the program's target industries: ${industryTags.join(", ")}.`,
    );
  }

  // Trade fit: the program's own words must fit the saved industry. The public
  // preview has used these trade rules for years; the signed-in feed also reads
  // the title, summary and stated requirements, so a salon-suite or restaurant
  // disaster program cannot match a garage just because both sit in the broad
  // "other services" sector. The founder's story is not read here.
  const tradeHead = [opportunity.title, opportunity.funderName, ...(opportunity.categories ?? [])]
    .filter(Boolean)
    .join(" ");
  const tradeDetail = [opportunity.summaryText, ...(opportunity.prerequisites ?? [])]
    .filter(Boolean)
    .join(" ");
  // SBIR/STTR excluded a non-research trade only when the program itself names
  // SBIR or STTR in its title, funder or categories. A summary line that
  // mentions SBIR does not turn a health or farm grant into an SBIR topic.
  const tradeProgramText = /\b(?:sbir|sttr)\b/iu.test(tradeHead)
    ? `${tradeHead} ${tradeDetail}`
    : `${tradeHead} ${tradeDetail.replace(/\b(?:sbir|sttr)\b/giu, " ")}`;
  const trade = businessForIndustry(profile.industry);
  if (!tradeFitsText(tradeProgramText, trade)) {
    hardDisqualifiers.push(
      `This program's own description is for a different kind of business, not ${profile.industry || "this profile"}.`,
    );
  }
  const requirementsText = [
    opportunity.title,
    opportunity.summaryText,
    ...(opportunity.prerequisites ?? []),
  ]
    .filter(Boolean)
    .join(" ");
  // Semantic trade gate: a software company never sees a salon, farm,
  // restaurant, diesel, clinical-trial, maritime, construction or daycare
  // program, even when the notice says "small businesses" are eligible. The
  // same gate keeps physical trade and food businesses out of software-only
  // R&D grants.
  const semanticTradeBlock = semanticTradeDisqualification(semanticProfile, requirementsText);
  if (semanticTradeBlock && !hardDisqualifiers.includes(semanticTradeBlock)) {
    hardDisqualifiers.push(semanticTradeBlock);
  }
  // Strict nonprofit-only rules and pre-launch revenue or tenure rules are
  // hard gates, never cautions.
  const entityBlock = entityRequirementDisqualification(profile.entityType, requirementsText);
  if (entityBlock && !hardDisqualifiers.includes(entityBlock)) {
    hardDisqualifiers.push(entityBlock);
  }
  const stageBlock = stageRequirementDisqualification(
    profile.lifecycleStage,
    profile.monthsInBusiness,
    requirementsText,
  );
  if (stageBlock && !hardDisqualifiers.includes(stageBlock)) {
    hardDisqualifiers.push(stageBlock);
  }
  // A program that pays a college, city or partner, not the applicant, is not a
  // direct grant match even when its applicant list includes for-profit firms.
  if (
    /\b(?:money|award|grant|funds?)\s+go(?:es|ing)?\s+to\s+(?:a|an|the)\s+[^.]{0,80}\bnot\s+to\s+(?:you|the (?:business|company|applicant))\b/iu.test(
      requirementsText,
    ) ||
    /\bnot (?:paid|given) to (?:you|the applicant|the business)\b/iu.test(requirementsText)
  ) {
    hardDisqualifiers.push(
      "This program pays another organization, not the applicant, so it is not a direct grant match.",
    );
  }

  // A pre-launch founder cannot use disaster relief (it needs a business that
  // was registered and operating before the event) or a program whose own
  // requirements say the business must already be operating.
  if (businessStageFromLifecycle(profile.lifecycleStage) === "pre_launch") {
    if (
      /\b(?:disaster relief|disaster recovery|declared disaster|qualifying disaster|natural disaster|after (?:a )?(?:qualifying )?disaster|uninsured losses|disaster[- ]affected)\b/iu.test(
        requirementsText,
      )
    ) {
      hardDisqualifiers.push(
        "This program is disaster relief for a business that was already open when a disaster happened. The profile is pre-launch.",
      );
    }
    if (
      /\b(?:actively operating|already operating|currently operating|not an idea|must be (?:currently )?operating|business must be (?:open|operating)|registered before the disaster|existing business only)\b/iu.test(
        requirementsText,
      )
    ) {
      hardDisqualifiers.push(
        "This program requires a business that is already operating. The profile is pre-launch.",
      );
    }
  }

  // Hard domain gate: a missing industry tag must never let a DoD topic, an NIH
  // clinical trial, a farm grant or a teacher program match a general business
  // profile. The founder's existing sector and industry unlock the domain.
  const domains = detectProgramDomains({
    title: opportunity.title,
    funderName: opportunity.funderName,
    agency: opportunity.agency,
    categories: opportunity.categories,
    summaryText: opportunity.summaryText,
  });
  const countryCode = parseLocation(profile.location).countryCode;
  const subjectDomains = domains.filter((domain) => domain !== "international");
  let blockedDomain: (typeof domains)[number] | null = null;
  if (
    domains.includes("international") &&
    !profileMatchesProgramDomain("international", profile, countryCode)
  ) {
    blockedDomain = "international";
  } else if (
    subjectDomains.length > 0 &&
    !subjectDomains.some((domain) => profileMatchesProgramDomain(domain, profile, countryCode))
  ) {
    blockedDomain = subjectDomains[0] ?? null;
  }
  if (blockedDomain) {
    hardDisqualifiers.push(domainMismatchReason(blockedDomain));
  } else if (domains.length) {
    eligibilityReasons.push(
      `The profile's sector or industry matches this ${domains.join(" and ")} program.`,
    );
  }

  // Strict sector gate: discovery rows carry their situation in the id or title
  // prefix, and titles name their trade. A sector-locked listing is invisible
  // to a profile outside that sector, even when its tags are absent.
  const sectorLock = sectorLockForListing({
    id: opportunity.id,
    title: opportunity.title,
  });
  if (
    sectorLock &&
    !sectorLockMatchesProfile(sectorLock, {
      industry: profile.industry,
      sectorCode: profile.sectorCode,
      ...(profile.naicsCode ? { naicsCode: profile.naicsCode } : {}),
    })
  ) {
    if (!blockedDomain) hardDisqualifiers.push(sectorMismatchReason(sectorLock));
  } else if (sectorLock) {
    eligibilityReasons.push("The profile sector matches the program's stated trade or industry.");
  }

  // Federal research and social-service notices are not small-business
  // programs, even when their applicant list includes for-profit entities.
  if (
    domains.length === 0 &&
    (opportunity.grantTier ?? "Federal") === "Federal" &&
    (isResearchOnlyFederalListing(opportunity.title, opportunity.summaryText) ||
      isNonBusinessFederalNotice(opportunity.title, opportunity.summaryText))
  ) {
    hardDisqualifiers.push(
      "This federal notice is for research or social services, not a small-business grant program.",
    );
  }

  const requiresPriorFederalAward = listingRequiresPriorFederalAward({
    title: opportunity.title,
    summaryText: opportunity.summaryText,
    requiresPriorFederalAward: opportunity.requiresPriorFederalAward,
  });
  if (requiresPriorFederalAward && !hasFederalAwardEvidence(evidence)) {
    hardDisqualifiers.push(
      mentionsDirectToPhaseTwo(`${opportunity.title} ${opportunity.summaryText ?? ""}`)
        ? "This Direct to Phase II program requires a completed Phase I SBIR/STTR award; add the federal award letter to the Vault to confirm eligibility."
        : "This program pays only after a federal SBIR/STTR Phase I award; add the federal award letter to the Vault to confirm eligibility.",
    );
  }
  if (opportunity.requiresPrototype) {
    fitWarnings.push(
      "The funder requires a working prototype; confirm yours meets its definition before applying.",
    );
  }
  if (opportunity.requiresDesignatedDistrict) {
    fitWarnings.push(
      "Only businesses inside the program's designated district or zone qualify; confirm the address with the funder — AutoGrant cannot verify boundaries.",
    );
  }

  if (listedStates.length && !stateMatches(listedStates, profile.location)) {
    hardDisqualifiers.push(
      `The grant is limited to ${listedStates.join(", ")}; the profile location is outside that area.`,
    );
  }

  const minimumMonths = opportunity.minMonthsInBusiness;
  if (typeof minimumMonths === "number" && minimumMonths > 0) {
    // The eligibility engine owns the tenure verdict; this adds only the proof line.
    const tenure = tenureRange(profile);
    if (tenure && minimumMonths <= tenure.minimum) {
      eligibilityReasons.push(
        `The profile confirms at least ${tenure.minimum} months in business; this grant requires ${minimumMonths}.`,
      );
    }
  }

  const structuredLimits = compactLimits({
    ...(typeof opportunity.maxEmployees === "number"
      ? { maxEmployees: opportunity.maxEmployees }
      : {}),
    ...(typeof opportunity.minEmployees === "number"
      ? { minEmployees: opportunity.minEmployees }
      : {}),
    ...(typeof opportunity.maxAnnualRevenue === "number"
      ? { maxAnnualRevenue: opportunity.maxAnnualRevenue }
      : {}),
    ...(typeof opportunity.maxYearsInBusiness === "number"
      ? { maxYearsInBusiness: opportunity.maxYearsInBusiness }
      : {}),
    ...(typeof opportunity.minAge === "number" ? { minAge: opportunity.minAge } : {}),
    ...(typeof opportunity.maxAge === "number" ? { maxAge: opportunity.maxAge } : {}),
    ...(opportunity.eligibleIndustries?.length
      ? { eligibleIndustries: [...opportunity.eligibleIndustries] }
      : {}),
    ...(opportunity.excludedIndustries?.length
      ? { excludedIndustries: [...opportunity.excludedIndustries] }
      : {}),
    ...(opportunity.requiredLicenses?.length
      ? { requiredLicenses: [...opportunity.requiredLicenses] }
      : {}),
    ...(opportunity.stageTags?.length ? { stageTags: [...opportunity.stageTags] } : {}),
  });
  const hardFindings = evaluateHardLimits(
    structuredLimits,
    {
      annualRevenue: profile.annualRevenue,
      employeeCount: profile.employeeCount,
      ownerAge: profile.ownerAge,
      ownerAgeBand: profile.ownerAgeBand,
      monthsInBusiness: profile.monthsInBusiness,
      hasRequiredLicenses: profile.hasRequiredLicenses,
      lifecycleStage: profile.lifecycleStage,
      industryText: `${profile.industry} ${profile.businessStory ?? ""}`.trim(),
    },
    { subject: "This program" },
  );
  for (const finding of hardFindings) {
    // The existing tenure engine adds its own verified months verdict.
    if (finding.code === "min_months") continue;
    if (finding.severity === "block") hardDisqualifiers.push(finding.message);
    else fitWarnings.push(`${finding.message} The profile does not confirm this yet.`);
  }
  if (
    typeof opportunity.maxEmployees === "number" &&
    typeof profile.employeeCount === "number" &&
    profile.employeeCount > 0 &&
    profile.employeeCount <= opportunity.maxEmployees
  ) {
    eligibilityReasons.push(
      `The profile reports ${profile.employeeCount} employees; this program allows ${opportunity.maxEmployees} employees or fewer.`,
    );
  }

  if (opportunity.requiresLowIncome === true) {
    if (profile.incomeBand === "above_lmi") {
      hardDisqualifiers.push(
        "This program requires low- or moderate-income eligibility, and the profile reports income above that limit.",
      );
    } else if (profile.incomeBand === "lmi") {
      eligibilityReasons.push(
        "The profile reports low- or moderate-income eligibility; confirm it against the funder's HUD income limits.",
      );
    } else {
      eligibilityReasons.push(
        "This program requires low- or moderate-income eligibility; add an income band to the profile or verify it with the funder.",
      );
    }
  }

  const setAsides = opportunity.demographicSetAsides ?? [];
  const matchingSetAside = setAsides.find((item) => matchesSetAside(item, profile.demographics));
  const profileTags = standardizedDemographicTags([
    ...profile.demographics,
    ...(profile.demographicTags ?? []),
  ]);
  const grantTags = opportunity.demographicTags?.length
    ? standardizedDemographicTags(opportunity.demographicTags)
    : standardizedDemographicTags(setAsides);
  const demographicMatch =
    grantTags.length === 0
      ? false
      : opportunity.requiresAllDemographics === true
        ? grantTags.every((tag) => demographicRequirementMatches([tag], profileTags))
        : demographicRequirementMatches(grantTags, profileTags);
  if (opportunity.requiresStrictDemographic === true && grantTags.length > 0 && !demographicMatch) {
    hardDisqualifiers.push(`Restricted to founders matching: ${grantTags.join(", ")}.`);
  }
  if (matchingSetAside) {
    eligibilityReasons.push(
      `Self-reported profile qualification matches the listed ${matchingSetAside.replaceAll("_", " ")} set-aside; certification is not verified.`,
    );
  } else if (setAsides.length) {
    eligibilityReasons.push(
      `Listed set-aside(s) ${setAsides.map((item) => item.replaceAll("_", " ")).join(", ")} are not confirmed by the profile; verify the official eligibility rules.`,
    );
  } else {
    eligibilityReasons.push("No demographic/set-aside restriction is listed for this opportunity.");
  }

  const scope = effectiveScope;
  if (
    (scope?.level === "state_specific" || scope?.level === "local_county") &&
    scopeStates.length > 0
  ) {
    const stateCode = stateCodeFromLocation(profile.location);
    if (!stateMatches(scopeStates, profile.location)) {
      hardDisqualifiers.push(
        "Applicant location does not match the listed geographic restriction.",
      );
    } else {
      eligibilityReasons.push(
        `Applicant location matches the listed ${stateCode} geographic scope.`,
      );
    }
  }

  const vault = computeVaultReadiness(opportunity, profile, evidence);
  const sectorText = opportunity.categories?.join(" ") ?? "";
  const sectorFit = opportunity.categories?.some(
    (category) =>
      normalize(category).includes(normalize(profile.sectorCode)) ||
      normalize(category).includes(normalize(sectorName(profile.sectorCode))) ||
      overlapScore([profile.industry], category) >= 50,
  )
    ? 100
    : overlapScore(
        [profile.industry],
        `${opportunity.title} ${opportunity.summaryText ?? ""} ${sectorText}`,
      );
  eligibilityReasons.push(
    sectorFit > 0
      ? "Published categories or opportunity text mention this business's sector."
      : "No published category or opportunity-text match was found for this business's sector.",
  );
  eligibilityReasons.push(
    ...vault.reasons.filter((reason) => !reason.startsWith("Required Vault evidence is missing")),
  );

  const honestFit = evaluateHonestEligibility(
    {
      ...(opportunity.status !== undefined ? { status: opportunity.status } : {}),
      ...(opportunity.directoryOnly !== undefined
        ? { directory_only: opportunity.directoryOnly }
        : {}),
      ...(opportunity.countryScope !== undefined
        ? { country_scope: opportunity.countryScope }
        : {}),
      ...(effectiveStates !== undefined ? { states: effectiveStates } : {}),
      ...(effectiveScope?.allowedCities !== undefined
        ? { cities: effectiveScope.allowedCities }
        : {}),
      ...(effectiveScope?.allowedCounties !== undefined
        ? { counties: effectiveScope.allowedCounties }
        : {}),
      ...(opportunity.eligibleEntityTypes !== undefined
        ? { eligible_entity_types: opportunity.eligibleEntityTypes }
        : {}),
      ...(opportunity.minMonthsInBusiness !== undefined
        ? { min_months_in_business: opportunity.minMonthsInBusiness }
        : {}),
      ...(opportunity.requiresStrictDemographic !== undefined
        ? { requires_strict_demographic: opportunity.requiresStrictDemographic }
        : {}),
      ...(opportunity.requiresAllDemographics !== undefined
        ? { requires_all_demographics: opportunity.requiresAllDemographics }
        : {}),
      demographic_tags: grantTags,
      ...(opportunity.costSharingRequired !== undefined
        ? { cost_sharing_required: opportunity.costSharingRequired }
        : {}),
      ...(opportunity.costSharePercentage !== undefined
        ? { cost_share_percentage: opportunity.costSharePercentage }
        : {}),
      ...(opportunity.awardFloor !== undefined ? { amount_min: opportunity.awardFloor } : {}),
      ...(opportunity.awardCeiling !== undefined ? { amount_max: opportunity.awardCeiling } : {}),
      ...(opportunity.requiresLowIncome !== undefined
        ? { requires_low_income: opportunity.requiresLowIncome }
        : {}),
      ...(opportunity.stageTags !== undefined ? { stage_tags: opportunity.stageTags } : {}),
      ...(opportunity.requiredDocuments !== undefined
        ? { required_documents: opportunity.requiredDocuments }
        : {}),
    } satisfies HonestEligibilityGrant,
    {
      state: stateFromLocation(profile.location) ?? profile.location,
      country_code: parseLocation(profile.location).countryCode,
      ...(() => {
        const parsed = parseLocation(profile.location);
        return {
          ...(parsed.city ? { city: parsed.city } : {}),
          ...(parsed.county ? { county: parsed.county } : {}),
        };
      })(),
      entity_type: profile.entityType,
      lifecycle_stage: profile.lifecycleStage,
      demographic_tags: profileTags,
      ...(profile.monthsInBusiness === undefined
        ? {}
        : { months_in_business: profile.monthsInBusiness }),
      ...(profile.annualRevenue === undefined ? {} : { annual_revenue: profile.annualRevenue }),
      ...(profile.incomeBand === undefined ? {} : { income_band: profile.incomeBand }),
      funding_goal: profile.fundingGoal,
      ...(profile.samStatus === undefined ? {} : { sam_status: profile.samStatus }),
    },
    evidence.map((document) => document.slotKey),
  );
  for (const reason of honestFit.disqualifierReasons) {
    if (!hardDisqualifiers.includes(reason)) hardDisqualifiers.push(reason);
  }
  const eligible = hardDisqualifiers.length === 0 && honestFit.eligible;
  const fitBreakdown = eligible
    ? honestFit.fitBreakdown
    : {
        operatingStage: 0,
        awardAndMatchBurden: 0,
        demographicAndGeographicPriority: 0,
        eligibilityMatch: 0,
        vaultReadiness: 0,
      };
  const fitScore = eligible ? honestFit.fitScore : 0;

  const competitionComponents = buildCompetitionComponents(opportunity, profile, evidence);
  const metrics = opportunity.competitionMetrics;
  const resolvedOdds = resolveAwardOdds({
    text: [opportunity.title, opportunity.summaryText ?? "", ...(opportunity.prerequisites ?? [])]
      .filter(Boolean)
      .join("\n"),
    awardCount: opportunity.numberOfAwards ?? metrics?.awardsPerCycle?.value,
    applicantCount: metrics?.applicantCount?.value,
  });
  const reportedOdds = reportedAwardOdds({
    awardCount: resolvedOdds.awardCount,
    applicantCount: resolvedOdds.applicantCount,
    historicalAwards: metrics?.historicalAwards?.value ?? null,
    historicalApplications: metrics?.historicalApplications?.value ?? null,
  });
  const measuredComponents = competitionComponents.filter(
    (
      component,
    ): component is CompetitionComponent & {
      id: "award_rate" | "applicant_scarcity";
    } => component.kind === "measured",
  );
  const measuredWeight = measuredComponents.reduce(
    (total, component) => total + COMPETITION_WEIGHTS[component.id],
    0,
  );
  // A competition score needs both an award rate and applicant volume. One
  // reported count is useful context, but it is not a score.
  const lowCompetitionScore =
    measuredComponents.length === 2 && measuredWeight > 0
      ? Math.round(
          measuredComponents.reduce(
            (total, component) => total + component.score * COMPETITION_WEIGHTS[component.id],
            0,
          ) / measuredWeight,
        )
      : null;
  const personalLowCompetitionScore =
    eligible && lowCompetitionScore !== null
      ? Math.min(100, Math.round((lowCompetitionScore * fitScore) / MAX_FIT_SCORE))
      : null;
  const awardRate = competitionComponents.find((component) => component.id === "award_rate");
  const historicalAwardRatePct = eligible && awardRate ? awardRate.score : null;
  const competitionDataStatus = !measuredComponents.length
    ? "insufficient data"
    : measuredComponents.length < 2
      ? "partial"
      : "reported";
  const lowCompetitionTier =
    lowCompetitionScore === null
      ? "Insufficient data"
      : lowCompetitionScore >= 70
        ? "Low"
        : lowCompetitionScore >= 40
          ? "Moderate"
          : "High";
  const dataConfidence: "Reported" | "Estimated" | "Not estimable" =
    lowCompetitionScore === null ? "Not estimable" : "Reported";
  const whyLowCompetition =
    lowCompetitionScore === null
      ? [
          measuredComponents.length > 0
            ? "Only one reported count is available; a competition score needs both an award rate and applicant volume. Eligibility limits and deadlines are context, not odds."
            : "No reported award or applicant counts; competition is not estimable. Eligibility limits and deadlines are context, not odds.",
        ]
      : [
          ...measuredComponents
            .filter((component) => component.score > 0)
            .map((component) => `${component.label}: ${component.explanation}.`),
          "Only reported award and applicant counts change this score. Eligibility limits and deadlines are context, not odds.",
        ];
  const qualificationProof = [
    ...eligibilityReasons,
    ...vault.reasons.filter((reason) => !reason.startsWith("Required Vault evidence is missing")),
  ];

  return {
    eligible,
    vaultReadiness: {
      score: vault.score,
      readyDocuments: vault.readyDocuments,
      totalDocuments: vault.totalDocuments,
      missing: vault.missing,
      reasons: vault.reasons,
    },
    personalLowCompetitionScore,
    lowCompetitionScore,
    lowCompetitionTier,
    dataConfidence,
    whyLowCompetition,
    qualificationProof,
    historicalAwardRatePct,
    reportedOdds,
    competitionDataStatus,
    competitionComponents,
    eligibilityReasons,
    hardDisqualifiers,
    fitWarnings: [...new Set(fitWarnings)],
    fitScore,
    requiresSamWarning: honestFit.requiresSamWarning,
    fitBreakdown,
  };
}

export function evaluateAutopilotGate(input: {
  projectName: string;
  evidence: readonly GrantScoringEvidence[];
}): { allowed: boolean; missing: string[] } {
  const missing: string[] = [];
  if (!input.projectName.trim()) missing.push(AUTOPILOT_REQUIREMENTS.projectName);
  if (!input.evidence.some((doc) => doc.slotKey === "photo_id"))
    missing.push(AUTOPILOT_REQUIREMENTS.photoId);
  if (!input.evidence.length) missing.push(AUTOPILOT_REQUIREMENTS.vaultDocument);
  return { allowed: missing.length === 0, missing };
}

export function scoringInputFromLiveGrant(grant: LiveGrant): ScoringOpportunity {
  const hardLimits = extractHardEligibilityLimits(
    [grant.title, grant.description ?? "", grant.eligibilityNotes ?? ""].filter(Boolean).join("\n"),
  );
  const resolvedOdds = resolveAwardOdds({
    text: [grant.title, grant.description ?? "", grant.eligibilityNotes ?? ""]
      .filter(Boolean)
      .join("\n"),
    awardCount: grant.numberOfAwards,
    applicantCount: grant.historicalApplicantCount,
  });
  const reportedApplicantCount = resolvedOdds.applicantCount;
  const reportedAwards = grant.historicalAwards;
  const numberOfAwards = resolvedOdds.awardCount ?? null;
  const derived = federalGeographicScope({
    title: grant.title,
    summary: grant.description,
    eligibilityNotes: grant.eligibilityNotes,
  });
  const geographicScope = derived
    ? {
        level: derived.level,
        allowedStates: derived.allowedStates,
        ...(derived.allowedCities ? { allowedCities: derived.allowedCities } : {}),
        ...(derived.allowedCounties ? { allowedCounties: derived.allowedCounties } : {}),
      }
    : undefined;
  return {
    id: grant.id,
    title: grant.title,
    agency: grant.agency,
    summaryText: grant.description,
    grantTier: grant.grantTier ?? "Federal",
    eligibility: grant.eligibility,
    categories: grant.categories,
    awardFloor: grant.awardFloor,
    awardCeiling: grant.awardCeiling,
    geographicRestriction: derived?.restriction ?? grant.geographicRestriction,
    ...(geographicScope ? { geographicScope } : {}),
    ...(derived?.allowedStates.length ? { eligibleStates: derived.allowedStates } : {}),
    numberOfAwards,
    ...(grant.naicsCodes ? { naicsCodes: grant.naicsCodes } : {}),
    openDate: grant.openDate,
    closeDate: grant.closeDate,
    ...(grant.costSharePercentage !== undefined
      ? { costSharePercentage: grant.costSharePercentage }
      : {}),
    costSharingRequired: (grant.costSharePercentage ?? 0) > 0,
    ...(grant.prerequisites ? { prerequisites: grant.prerequisites } : {}),
    ...(hardLimits.maxAnnualRevenue !== undefined
      ? { maxAnnualRevenue: hardLimits.maxAnnualRevenue }
      : {}),
    ...(hardLimits.maxYearsInBusiness !== undefined
      ? { maxYearsInBusiness: hardLimits.maxYearsInBusiness }
      : {}),
    ...(hardLimits.minAge !== undefined ? { minAge: hardLimits.minAge } : {}),
    ...(hardLimits.maxAge !== undefined ? { maxAge: hardLimits.maxAge } : {}),
    ...(hardLimits.maxEmployees !== undefined ? { maxEmployees: hardLimits.maxEmployees } : {}),
    ...(hardLimits.minEmployees !== undefined ? { minEmployees: hardLimits.minEmployees } : {}),
    ...(hardLimits.eligibleIndustries?.length
      ? { eligibleIndustries: hardLimits.eligibleIndustries }
      : {}),
    ...(hardLimits.excludedIndustries?.length
      ? { excludedIndustries: hardLimits.excludedIndustries }
      : {}),
    ...(hardLimits.requiredLicenses?.length
      ? { requiredLicenses: hardLimits.requiredLicenses }
      : {}),
    ...(hardLimits.stageTags?.length ? { stageTags: hardLimits.stageTags } : {}),
    competitionMetrics: {
      ...(reportedApplicantCount !== undefined
        ? { applicantCount: { value: reportedApplicantCount, sourceUrl: grant.url } }
        : {}),
      ...(reportedAwards !== undefined
        ? { historicalAwards: { value: reportedAwards, sourceUrl: grant.url } }
        : {}),
      ...(numberOfAwards !== null
        ? { awardsPerCycle: { value: numberOfAwards, sourceUrl: grant.url } }
        : {}),
    },
  };
}

export function scoringInputFromUnifiedGrant(grant: UnifiedGrant): ScoringOpportunity {
  const grantTier =
    grant.grantTier ??
    (grant.poolTier === "state_territory"
      ? "State"
      : grant.poolTier === "foundation"
        ? "Foundation"
        : "Federal");
  const derived =
    grantTier === "Federal"
      ? federalGeographicScope({
          title: grant.title,
          summary: grant.summaryText,
          eligibilityNotes: (grant.prerequisites ?? []).join(" "),
        })
      : null;
  const mergedScope = (mergeGeographicScopes(grant.geographicScope, derived) ??
    grant.geographicScope) as NonNullable<ScoringOpportunity["geographicScope"]>;
  const mergedScopeStates = (mergedScope?.allowedStates ?? []).filter(
    (code) => !["ALL", "US", "NATIONAL"].includes(String(code).trim().toUpperCase()),
  );
  const eligibleStates = mergedScopeStates.length ? mergedScopeStates : grant.eligibleStates;
  const resolvedOdds = resolveAwardOdds({
    text: [grant.title, grant.summaryText ?? "", ...(grant.prerequisites ?? [])]
      .filter(Boolean)
      .join("\n"),
    awardCount: grant.awardCount,
    applicantCount: grant.historicalApplicantCount,
  });
  const awardCount = resolvedOdds.awardCount ?? null;
  const applicantCount = resolvedOdds.applicantCount;
  const oddsSourceUrl = grant.officialApplicationUrl ?? grant.directApplyUrl;
  const derivedLimits = extractHardEligibilityLimits(
    [grant.title, grant.summaryText ?? "", ...(grant.prerequisites ?? [])]
      .filter(Boolean)
      .join("\n"),
  );
  // A text that explicitly includes both new and established businesses is
  // broad, so it overrides a stale narrow tag. A narrow phrase inside a larger
  // program (for example one prize category) must not gate the whole program.
  const derivedStages = derivedLimits.stageTags?.some(
    (tag) => tag === "all_stages" || tag === "0_plus",
  )
    ? derivedLimits.stageTags
    : undefined;
  const stageTags = derivedStages?.length ? derivedStages : grant.stageTags;
  return {
    id: grant.id,
    title: grant.title,
    funderName: grant.funderName,
    grantTier,
    eligibleEntityTypes: grant.eligibleEntityTypes,
    demographicSetAsides: grant.demographicSetAsides,
    ...(grant.demographicTags !== undefined ? { demographicTags: grant.demographicTags } : {}),
    ...(grant.requiresStrictDemographic !== undefined
      ? { requiresStrictDemographic: grant.requiresStrictDemographic }
      : {}),
    ...(grant.demographicMatch !== undefined
      ? { requiresAllDemographics: grant.demographicMatch === "all" }
      : {}),
    ...(grant.requiredDocuments !== undefined
      ? { requiredDocuments: grant.requiredDocuments }
      : {}),
    geographicScope: mergedScope,
    ...(eligibleStates !== undefined ? { eligibleStates } : {}),
    ...(grant.minMonthsInBusiness !== undefined
      ? { minMonthsInBusiness: grant.minMonthsInBusiness }
      : {}),
    ...(grant.maxEmployees !== undefined ? { maxEmployees: grant.maxEmployees } : {}),
    ...(grant.requiresLowIncome !== undefined
      ? { requiresLowIncome: grant.requiresLowIncome }
      : {}),
    ...(stageTags !== undefined ? { stageTags } : {}),
    numberOfAwards: awardCount,
    awardFloor: grant.awardFloor,
    awardCeiling: grant.awardCeiling,
    costSharingRequired: grant.costSharingRequired,
    ...(grant.status !== undefined ? { status: grant.status } : {}),
    ...(grant.directoryOnly !== undefined ? { directoryOnly: grant.directoryOnly } : {}),
    summaryText: grant.summaryText,
    ...(grant.naicsCodes ? { naicsCodes: grant.naicsCodes } : {}),
    ...(grant.openDate ? { openDate: grant.openDate } : {}),
    ...(grant.closeDate ? { closeDate: grant.closeDate } : {}),
    ...(grant.costSharingPercentage !== undefined
      ? { costSharePercentage: grant.costSharingPercentage }
      : {}),
    ...(grant.prerequisites ? { prerequisites: grant.prerequisites } : {}),
    ...(grant.countryScope ? { countryScope: grant.countryScope } : {}),
    ...(grant.industryTags ? { industryTags: grant.industryTags } : {}),
    ...(grant.requiresPriorFederalAward !== undefined
      ? { requiresPriorFederalAward: grant.requiresPriorFederalAward }
      : {}),
    ...(grant.requiresPrototype !== undefined
      ? { requiresPrototype: grant.requiresPrototype }
      : {}),
    ...(grant.requiresDesignatedDistrict !== undefined
      ? { requiresDesignatedDistrict: grant.requiresDesignatedDistrict }
      : {}),
    ...(grant.minEmployees !== undefined ? { minEmployees: grant.minEmployees } : {}),
    ...(grant.maxAnnualRevenue !== undefined && grant.maxAnnualRevenue !== null
      ? { maxAnnualRevenue: grant.maxAnnualRevenue }
      : {}),
    ...(grant.maxYearsInBusiness !== undefined && grant.maxYearsInBusiness !== null
      ? { maxYearsInBusiness: grant.maxYearsInBusiness }
      : {}),
    ...(grant.minAge !== undefined && grant.minAge !== null ? { minAge: grant.minAge } : {}),
    ...(grant.maxAge !== undefined && grant.maxAge !== null ? { maxAge: grant.maxAge } : {}),
    ...(grant.eligibleIndustries?.length ? { eligibleIndustries: grant.eligibleIndustries } : {}),
    ...(grant.excludedIndustries?.length ? { excludedIndustries: grant.excludedIndustries } : {}),
    ...(grant.requiredLicenses?.length ? { requiredLicenses: grant.requiredLicenses } : {}),
    ...(applicantCount !== undefined || awardCount !== null
      ? {
          competitionMetrics: {
            ...(applicantCount !== undefined
              ? {
                  applicantCount: {
                    value: applicantCount,
                    sourceUrl: oddsSourceUrl,
                  },
                }
              : {}),
            ...(awardCount !== null
              ? { awardsPerCycle: { value: awardCount, sourceUrl: oddsSourceUrl } }
              : {}),
          },
        }
      : {}),
  };
}
