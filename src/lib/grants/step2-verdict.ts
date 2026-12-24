import type { GrantScore } from "@/lib/grants-gov/scoring";
import { MAX_FIT_SCORE } from "@/lib/grants-gov/scoring";
import type { GrantPlaybook } from "@/lib/grants/grant-playbook";

/**
 * Step 2 screening: profile-to-grant verdict, cost share, effort, and
 * opportunity bucket. Every value comes from the grant record or its saved
 * score. Nothing here predicts odds of winning or invents a requirement.
 */

export type Step2Bucket = "active" | "watchlist" | "directory";
export type GoNoGoVerdict = "GO" | "CAUTION" | "NO_GO";

export type Step2GrantLike = {
  id: string;
  title: string;
  summaryText?: string | null | undefined;
  description?: string | null | undefined;
  eligibilityNotes?: string | null | undefined;
  prerequisites?: readonly string[] | null | undefined;
  costSharingRequired?: boolean | null | undefined;
  costSharingPercentage?: number | null | undefined;
  costSharePercentage?: number | null | undefined;
  awardFloor?: number | null | undefined;
  awardCeiling?: number | null | undefined;
  directoryOnly?: boolean | null | undefined;
  status?: string | null | undefined;
  openDate?: string | null | undefined;
  closeDate?: string | null | undefined;
  isRolling?: boolean | null | undefined;
  grantTier?: string | null | undefined;
  funderName?: string | null | undefined;
  funder?: string | null | undefined;
  tier?: string | null | undefined;
  agency?: string | null | undefined;
  url?: string | null | undefined;
  sourceUrl?: string | null | undefined;
  sourceSolicitationUrl?: string | null | undefined;
  guidelinesUrl?: string | null | undefined;
  portalUrl?: string | null | undefined;
  directApplyUrl?: string | null | undefined;
  officialApplicationUrl?: string | null | undefined;
  deadline?: string | null | undefined;
};

export type Step2Listing = {
  id: string;
  title: string;
  summaryText: string;
  prerequisites: string[];
  costSharingRequired: boolean | null;
  costSharingPercentage: number | null;
  awardFloor: number | null;
  awardCeiling: number | null;
  directoryOnly: boolean;
  status: string;
  openDate: string;
  closeDate: string;
  isRolling: boolean;
  grantTier: string;
  funderName: string;
  officialUrl: string;
};

export type CostShareObligation = {
  status: "required" | "not_required" | "not_stated";
  required: boolean;
  percentage: number | null;
  cashAmount: number | null;
  cashAward: number | null;
  label: string;
  detail: string;
};

export type EffortTier = {
  tier: "micro" | "standard" | "complex";
  label: string;
  hours: string;
  detail: string;
};

export type ApplicationPreviewPrompt = {
  question: string;
  maxWords?: number | undefined;
  maxCharacters?: number | undefined;
  maxPages?: number | undefined;
  evidenceQuote?: string | undefined;
  sourceUrl?: string | undefined;
  /** Rubric criteria whose own words match this question. */
  matchedCriteria?:
    readonly { criterion: string; weightPercent?: number | undefined }[] | undefined;
  /** Word target from the whole-document limit and the rubric weights. */
  targetWords?: number | undefined;
  targetSharePercent?: number | undefined;
  /** True when the applicant pasted the question from the funder portal. */
  userProvided?: boolean | undefined;
};

export type ApplicationPreviewCriterion = {
  criterion: string;
  weightPercent?: number | undefined;
  evidenceQuote?: string | undefined;
  sourceUrl?: string | undefined;
};

export type ApplicationPreviewAdminItem = {
  id: string;
  category: string;
  label: string;
  requirement: string;
  evidenceQuote?: string | undefined;
  sourceUrl?: string | undefined;
};

export type GrantApplicationPreview = {
  grantId: string;
  readStatus: "read" | "partial" | "unreadable";
  prompts: ApplicationPreviewPrompt[];
  criteria: ApplicationPreviewCriterion[];
  administrativeItems: ApplicationPreviewAdminItem[];
  /** What this grant itself asks the founder to write, upload, and do. */
  playbook?: GrantPlaybook | undefined;
  periodOfPerformance?: { months?: number | undefined; evidenceQuote: string } | undefined;
  sourceDocuments?: Array<{
    label: string;
    url?: string | undefined;
    kind?: string | undefined;
    characters?: number | undefined;
  }>;
  notes: string[];
};

export type GoNoGoDecision = {
  verdict: GoNoGoVerdict;
  label: string;
  summary: string;
  blockers: string[];
  cautions: string[];
  bucket: Step2Bucket;
  canStartDraft: boolean;
  alignmentLabel: string;
  costShare: CostShareObligation;
  effort: EffortTier;
};

const money = (value: number) => `$${Math.round(value).toLocaleString("en-US")}`;

const isoDay = (value: string | null | undefined): string => {
  const text = String(value ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}/u.test(text) ? text.slice(0, 10) : "";
};

export function step2ListingFromGrant(grant: Step2GrantLike): Step2Listing {
  const summaryText = [grant.summaryText, grant.description, grant.eligibilityNotes]
    .map((value) => String(value ?? "").trim())
    .filter(Boolean)
    .join(" ");
  const prerequisites = (grant.prerequisites ?? [])
    .map((value) => String(value ?? "").trim())
    .filter(Boolean);
  const ceiling =
    typeof grant.awardCeiling === "number" && Number.isFinite(grant.awardCeiling)
      ? grant.awardCeiling
      : null;
  const floor =
    typeof grant.awardFloor === "number" && Number.isFinite(grant.awardFloor)
      ? grant.awardFloor
      : null;
  const rawPercentage = grant.costSharingPercentage ?? grant.costSharePercentage;
  const statedPercentage =
    typeof rawPercentage === "number" && Number.isFinite(rawPercentage) && rawPercentage > 0
      ? rawPercentage
      : null;
  const explicitCostShare =
    typeof grant.costSharingRequired === "boolean"
      ? grant.costSharingRequired
      : statedPercentage !== null
        ? true
        : null;
  const closeFromDeadline = isoDay(grant.deadline);
  return {
    id: grant.id,
    title: grant.title,
    summaryText,
    prerequisites,
    costSharingRequired: explicitCostShare,
    costSharingPercentage: statedPercentage,
    awardFloor: floor,
    awardCeiling: ceiling,
    directoryOnly: grant.directoryOnly === true,
    status: String(grant.status ?? "")
      .trim()
      .toLowerCase(),
    openDate: isoDay(grant.openDate),
    closeDate: isoDay(grant.closeDate) || closeFromDeadline,
    isRolling: grant.isRolling === true,
    grantTier: String(grant.grantTier ?? (grant.agency ? "Federal" : (grant.tier ?? ""))).trim(),
    funderName: String(grant.funderName ?? grant.agency ?? grant.funder ?? "").trim(),
    officialUrl: String(
      grant.url ??
        grant.guidelinesUrl ??
        grant.sourceUrl ??
        grant.sourceSolicitationUrl ??
        grant.portalUrl ??
        grant.directApplyUrl ??
        grant.officialApplicationUrl ??
        "",
    ).trim(),
  };
}

const RESOURCE_DIRECTORY_TEXT =
  /\b(?:directory|directories|resource(?:s)?|technical assistance|navigator|help desk|program hub|links?)\b/iu;

/**
 * Active grants can be pursued now. Closed and future-cycle programs belong on
 * the watchlist. Pages that only list other programs or offer technical help
 * are directories, not cash grants.
 */
export function classifyOpportunity(listing: Step2Listing, now: Date = new Date()): Step2Bucket {
  const today = now.toISOString().slice(0, 10);
  const text = `${listing.title} ${listing.summaryText}`;
  if (listing.directoryOnly) {
    const ceiling = listing.awardCeiling ?? 0;
    if (ceiling <= 0 || RESOURCE_DIRECTORY_TEXT.test(text)) return "directory";
    return "watchlist";
  }
  if (listing.status === "closed" || listing.status === "archived") return "watchlist";
  if (listing.openDate && listing.openDate > today) return "watchlist";
  if (listing.closeDate && !listing.isRolling && listing.closeDate < today) return "watchlist";
  return "active";
}

/**
 * Whether the founder's intake answers allow cost-share programs to appear.
 * A "yes" to cost share, a stated match amount above zero, or a past grant win
 * (from the intake or the tracker) opens them. Everything else hides them.
 */
/**
 * Matching cash the intake states. Returns 0 when the founder said they cannot
 * match, a number when they named an amount, and null when the intake does not
 * say. Only an explicit 0 or "no" triggers the cash-match caution.
 */
export function cashMatchAmountFromAnswers(
  answers: Readonly<Record<string, unknown>> | null | undefined,
): number | null {
  if (!answers) return null;
  const match = answers["c_match_funds"];
  if (typeof match === "number" && Number.isFinite(match)) return Math.max(0, match);
  if (answers["c_cost_share"] === false) return 0;
  return null;
}

export function costShareOptInFromAnswers(
  answers: Readonly<Record<string, unknown>> | null | undefined,
  wonGrantBefore = false,
): boolean {
  if (wonGrantBefore) return true;
  if (!answers) return false;
  if (answers["c_cost_share"] === true) return true;
  const match = answers["c_match_funds"];
  if (typeof match === "number" && Number.isFinite(match) && match > 0) return true;
  if (answers["c_prior_grant"] === true || answers["c_prior_federal"] === true) return true;
  return false;
}

/** True when a listing or grant requires a cost share or match. */
export function grantRequiresCostShare(grant: Step2GrantLike): boolean {
  return costShareObligation(step2ListingFromGrant(grant)).required;
}

function statedCostSharePercentage(text: string): number | null {
  const patterns = [
    /\b(\d{1,2}(?:\.\d+)?)\s*%\s*(?:cash\s+)?(?:cost[- ]?share|match(?:ing)?)\b/iu,
    /\b(?:cost[- ]?share|match(?:ing)?(?:\s+funds)?)\b[^.%]{0,50}?\b(?:of|is|at|requires?|equal to|up to)?\s*(\d{1,2}(?:\.\d+)?)\s*%/iu,
    /\b(\d{1,2}(?:\.\d+)?)\s*(?:percent|%)\b[^.]{0,50}\b(?:cost[- ]?share|match(?:ing)?)\b/iu,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    const value = match ? Number(match[1]) : NaN;
    if (Number.isFinite(value) && value > 0 && value <= 100) return value;
  }
  return null;
}

/** Cost share stated by the listing, or a plain note that it is not stated. */
export function costShareObligation(listing: Step2Listing): CostShareObligation {
  const text = [listing.title, listing.summaryText, ...listing.prerequisites].join(" ");
  const statedPercentage = statedCostSharePercentage(text);
  const percentage =
    listing.costSharingPercentage !== null ? listing.costSharingPercentage : statedPercentage;
  const notRequired =
    /\bno\s+(?:cash\s+)?(?:cost[- ]?share|matching(?:\s+funds)?|match)\b/iu.test(text) ||
    /\b(?:cost[- ]?share|matching funds|match)\b[^.]{0,25}\b(?:is|are)?\s*(?:not|isn't|aren't)\s+(?:required|needed)\b/iu.test(
      text,
    );
  const textRequires =
    /\b(?:cost[- ]?share|matching funds|cash match|matching requirement)\b[^.]{0,70}\b(?:required|must|require[sd]?|shall|need(?:s)? to)\b/iu.test(
      text,
    ) ||
    /\b(?:must|shall|require[sd]?|need(?:s)? to)\s+(?:provide|contribute|document|show|include|have)\b[^.]{0,60}\b(?:match|cost[- ]?share)\b/iu.test(
      text,
    ) ||
    /\b(?:requires?|required)\b[^.]{0,35}\b(?:matching funds|cost[- ]?share|cash match)\b/iu.test(
      text,
    );
  // A prerequisite line such as "Cost-share/match" from the Grants.gov
  // synopsis marks the award as requiring a match even when no percentage is
  // printed in the description.
  const prerequisiteRequires = listing.prerequisites.some(
    (item) =>
      /^\s*(?:cost[- ]?share|match(?:ing)?(?:\s+funds)?)\b/iu.test(item) && !/\bno\b/iu.test(item),
  );
  const required =
    listing.costSharingRequired === true ||
    prerequisiteRequires ||
    (!notRequired && (percentage !== null || textRequires));
  const explicitlyNotRequired =
    listing.costSharingRequired === false && percentage === null && !textRequires;

  if (!required) {
    if (explicitlyNotRequired || notRequired) {
      return {
        status: "not_required",
        required: false,
        percentage: null,
        cashAmount: null,
        cashAward: null,
        label: "Cost share: not required.",
        detail: "",
      };
    }
    return {
      status: "not_stated",
      required: false,
      percentage: null,
      cashAmount: null,
      cashAward: null,
      label: "Cost share: the listing does not state a rule.",
      detail: "Check the funder's page before you write.",
    };
  }

  const fixedAward =
    listing.awardFloor !== null &&
    listing.awardCeiling !== null &&
    listing.awardFloor > 0 &&
    listing.awardFloor === listing.awardCeiling
      ? listing.awardFloor
      : null;
  const cashAmount =
    percentage !== null && fixedAward !== null
      ? Math.max(0, Math.round((fixedAward * percentage) / 100))
      : null;

  if (percentage !== null && cashAmount !== null && fixedAward !== null) {
    return {
      status: "required",
      required: true,
      percentage,
      cashAmount,
      cashAward: fixedAward,
      label: `Cost share required: ${percentage}% (about ${money(cashAmount)} on a ${money(fixedAward)} award).`,
      detail:
        "Set aside your own cash or matched funds. Confirm the match base on the funder's page.",
    };
  }
  if (percentage !== null) {
    return {
      status: "required",
      required: true,
      percentage,
      cashAmount: null,
      cashAward: fixedAward,
      label: `Cost share required: ${percentage}% match.`,
      detail: "The listing does not state a fixed award, so the dollar match is not estimated.",
    };
  }
  return {
    status: "required",
    required: true,
    percentage: null,
    cashAmount: null,
    cashAward: fixedAward,
    label: "Cost share required — the listing does not state the percentage.",
    detail: "Check the funder's page for the match amount before you write.",
  };
}

/**
 * Effort is an estimate tier, not a promise. A read notice gives the strongest
 * signal. Without one, federal notices are complex, small awards are micro,
 * and other grants are standard.
 */
export function effortTier(
  listing: Step2Listing,
  preview?: GrantApplicationPreview | null,
): EffortTier {
  const federal =
    listing.grantTier === "Federal" ||
    /\b(?:SBIR|STTR|federal (?:grant|notice|opportunity)|\bNOFO\b)\b/iu.test(
      `${listing.title} ${listing.summaryText}`,
    );
  if (federal) {
    return {
      tier: "complex",
      label: "Complex / Federal — multi-volume proposal. Plan for 40 or more hours.",
      hours: "40+",
      detail: "Federal notices usually need a full narrative, budget, and forms.",
    };
  }
  const readPreview = preview && preview.readStatus !== "unreadable" ? preview : null;
  const prompts = readPreview?.prompts ?? [];
  const pageLimit = prompts.reduce((max, prompt) => Math.max(max, prompt.maxPages ?? 0), 0);
  const attachments = (readPreview?.administrativeItems ?? []).filter(
    (item) => item.category === "attachment",
  ).length;
  if (readPreview && prompts.length > 0) {
    if (prompts.length <= 3 && pageLimit <= 2 && attachments <= 2) {
      return {
        tier: "micro",
        label: "Microgrant — 1–3 short answers. Plan about 2 hours.",
        hours: "2",
        detail: "The notice shows a short set of questions.",
      };
    }
    if (prompts.length >= 8 || pageLimit >= 15) {
      return {
        tier: "complex",
        label: "Complex grant — full narrative and budget. Plan for 20 or more hours.",
        hours: "20+",
        detail: "The notice asks for a long narrative or many answers.",
      };
    }
  }
  const ceiling = listing.awardCeiling ?? 0;
  if (!readPreview && ceiling > 0 && ceiling <= 10_000) {
    return {
      tier: "micro",
      label: "Microgrant — small award. Plan about 2 hours.",
      hours: "2",
      detail: "Confirm the questions on the funder's page.",
    };
  }
  return {
    tier: "standard",
    label: "Standard grant — full narrative and budget. Plan about 10 hours.",
    hours: "10",
    detail: "Check the notice for exact questions and limits.",
  };
}

export function goNoGoDecision(input: {
  listing: Step2Listing;
  score?: GrantScore | null | undefined;
  preview?: GrantApplicationPreview | null | undefined;
  screeningGaps?: readonly string[] | undefined;
  playbookEvaluation?:
    | {
        blockers?: readonly string[] | undefined;
        cautions?: readonly string[] | undefined;
      }
    | null
    | undefined;
  /** Matching cash the founder has available; 0 means none is available. */
  cashMatchAvailable?: number | null | undefined;
  now?: Date | undefined;
}): GoNoGoDecision {
  const { listing, score, preview } = input;
  const bucket = classifyOpportunity(listing, input.now);
  const costShare = costShareObligation(listing);
  const effort = effortTier(listing, preview);
  const alignmentLabel = score
    ? `Profile alignment ${score.fitScore}/${MAX_FIT_SCORE}. This is not odds of winning.`
    : "Profile alignment has not been scored yet.";

  if (bucket === "directory") {
    return {
      verdict: "NO_GO",
      label: "Resource directory — not a grant",
      summary: "This page lists programs. It does not take one application.",
      blockers: ["This is a resource directory, not a direct cash grant."],
      cautions: [],
      bucket,
      canStartDraft: false,
      alignmentLabel,
      costShare,
      effort,
    };
  }
  if (bucket === "watchlist") {
    const openNote = listing.openDate
      ? `This program opens on ${listing.openDate}.`
      : "This program is closed or between cycles.";
    return {
      verdict: "NO_GO",
      label: "Not open now",
      summary: `${openNote} Check the funder's page before you apply.`,
      blockers: ["This program is not taking applications right now."],
      cautions: [],
      bucket,
      canStartDraft: false,
      alignmentLabel,
      costShare,
      effort,
    };
  }

  if (!score) {
    return {
      verdict: "CAUTION",
      label: "Caution — profile check needed",
      summary: "Complete your profile so AutoGrant can check this grant.",
      blockers: [],
      cautions: ["Complete your profile to score this grant."],
      bucket,
      canStartDraft: false,
      alignmentLabel,
      costShare,
      effort,
    };
  }

  const blockers = [
    ...new Set([
      ...score.hardDisqualifiers.filter(Boolean),
      ...(input.playbookEvaluation?.blockers ?? []).filter(Boolean),
    ]),
  ];
  if (!score.eligible && blockers.length === 0) {
    blockers.push("Your profile does not meet the basic rules for this grant.");
  }
  const cautions: string[] = [];
  if (costShare.required) {
    if (input.cashMatchAvailable === 0) {
      const amount =
        costShare.cashAmount !== null
          ? `$${costShare.cashAmount.toLocaleString("en-US")}`
          : costShare.percentage !== null
            ? `a ${costShare.percentage}%`
            : "a";
      cautions.push(`Caution: Requires ${amount} cash match. ${costShare.detail}`.trim());
    } else {
      cautions.push(costShare.label);
    }
  }
  for (const caution of input.playbookEvaluation?.cautions ?? []) {
    if (caution && !cautions.includes(caution)) cautions.push(caution);
  }
  const grantSpecificMissing =
    score.vaultReadiness.missing.length > 0 &&
    score.vaultReadiness.reasons.some((reason) =>
      reason.startsWith("Required Vault evidence is missing"),
    );
  if (grantSpecificMissing) {
    cautions.push(
      `Vault evidence required: ${score.vaultReadiness.missing.length} file${score.vaultReadiness.missing.length === 1 ? "" : "s"} not in your Vault.`,
    );
  }
  for (const warning of score.fitWarnings) {
    if (warning && !cautions.includes(warning)) cautions.push(warning);
  }
  if (score.fitScore / MAX_FIT_SCORE < 0.6) {
    cautions.push(`Low alignment score: ${score.fitScore}/${MAX_FIT_SCORE}. Read the notes first.`);
  }
  for (const gap of input.screeningGaps ?? []) {
    if (gap && !cautions.includes(gap)) cautions.push(`Confirm this profile fact: ${gap}.`);
  }

  if (blockers.length > 0) {
    const tradeBlocker = blockers.find((blocker) =>
      blocker.startsWith("No-Go: Incompatible Trade"),
    );
    return {
      verdict: "NO_GO",
      label: tradeBlocker ?? "No-Go — blocked",
      summary: tradeBlocker ? tradeBlocker : `Do not write this grant. ${blockers[0]}`,
      blockers,
      cautions,
      bucket,
      canStartDraft: false,
      alignmentLabel,
      costShare,
      effort,
    };
  }

  if (cautions.length > 0) {
    const hasCost = costShare.required;
    const hasVault = grantSpecificMissing;
    const label =
      hasCost && hasVault
        ? "Caution — cost share and Vault evidence required"
        : hasCost
          ? "Caution — cost share required"
          : hasVault
            ? "Caution — Vault evidence required"
            : score.fitScore / MAX_FIT_SCORE < 0.6
              ? "Caution — low alignment"
              : score.fitWarnings.length > 0
                ? "Caution — confirm the requirements"
                : (input.playbookEvaluation?.cautions?.length ?? 0) > 0
                  ? "Caution — check this grant's notice rules"
                  : "Caution — check the notes before writing";
    return {
      verdict: "CAUTION",
      label,
      summary: "Read the cautions first. They show what to confirm before you write.",
      blockers: [],
      cautions,
      bucket,
      canStartDraft: true,
      alignmentLabel,
      costShare,
      effort,
    };
  }

  return {
    verdict: "GO",
    label: "Go — high alignment",
    summary: "Your profile aligns with this grant. Confirm the notes before you start.",
    blockers: [],
    cautions: [],
    bucket,
    canStartDraft: true,
    alignmentLabel,
    costShare,
    effort,
  };
}
