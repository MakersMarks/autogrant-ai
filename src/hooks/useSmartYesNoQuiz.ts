import { isResearchOnlyFederalListing } from "@/lib/grants/federal-relevance";
import { federalGeographicScope } from "@/lib/grants/federal-geography";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  FOLLOW_UP_QUESTION_BANK,
  STARTER_QUESTIONS,
  type YesNoQuestion,
} from "@/data/yesNoQuestionBank";
import { getMultiPoolRegistry } from "@/lib/grants-gov/grants.functions";
import { isNonDilutiveGrant } from "@/lib/grants/feed-policy";
import {
  fetchSiteGrantRows,
  siteGrantEntityType,
  siteGrantsQuery,
  todayIso,
} from "@/lib/grants/site-grants-query";

/**
 * Only the columns the count reads. The optional repayment, stage and
 * demographic-tag columns are absent on older tables, so they stay optional and
 * are read defensively rather than named in the SELECT.
 */
type SiteGrantRowLoose = {
  id: string;
  title?: string;
  summary_text?: string;
  requires_repayment?: boolean;
  is_dilutive?: boolean;
  status?: string;
  directory_only?: boolean;
  states?: string[];
  eligible_states?: string[];
  grant_tier?: string | null;
  pool_tier?: string | null;
  geographic_scope?: {
    allowedStates?: string[];
    allowedCities?: string[];
    allowedCounties?: string[];
  };
  eligible_entity_types?: string[];
  min_months_in_business?: number | null;
  stage_tags?: string[];
  demographic_tags?: string[];
  demographic_set_asides?: string[];
  demographic_match?: "all" | "any";
  requires_strict_demographic?: boolean;
};
import {
  demographicRequirementMatches,
  evaluateHonestEligibility,
  parseLocation,
  stateCodeFromLocation,
} from "@/lib/grants-gov/rules";
import { identityTagsOnly, standardizedDemographicTags } from "@/lib/grants-gov/scoring";
import { directoryPreviewPrograms } from "@/lib/grants/directory";
import { dedupePreviewRows, type PreviewProgram } from "@/lib/grants/preview-ranking";
import {
  deadlineRepeatText,
  deadlineTimeText,
  resolveDeadlineDetail,
} from "@/lib/grants/deadline-detail";
import {
  funderIdentityText,
  hasFunderIdentity,
  resolveGrantFunderIdentity,
} from "@/lib/grants/funder-identity";
import {
  applyFilters,
  applyGuestFilters,
  businessForIndustry,
  businessFromInput,
  closeLabel,
  eligibilityLine,
  legalEntityFromTags,
  legalEntityProfileValue,
  localToday,
  OTHER_BUSINESS_KEY,
  previewHardFacts,
  regionLabel,
  type GuestReadiness,
  type LegalEntity,
  type OwnerType,
  type PreviewFilters,
} from "@/lib/grants/preview-fit";
import {
  loadQuizBusiness,
  quizBusiness,
  saveQuizBusiness,
  skippedIndustryQuestions,
  SMART_QUIZ_SITTING_KEY,
} from "@/lib/quiz/business-choice";
import { trackLovableEvent } from "@/lib/lovable-error-reporting";
import { trackEvent } from "@/lib/analytics/tracker";

/** A yes/no answer, a chosen option value, or every value of a multi-choice. */
type Answer = string | string[];
type SiteGrantRow = {
  id: string;
  title?: string | null;
  summary_text?: string | null;
  requires_repayment?: boolean | null;
  is_dilutive?: boolean | null;
  states?: string[] | null;
  eligible_states?: string[] | null;
  geographic_scope?: {
    allowedStates?: string[];
    allowedCities?: string[];
    allowedCounties?: string[];
  } | null;
  eligible_entity_types?: string[] | null;
  min_months_in_business?: number | null;
  stage_tags?: string[] | null;
  demographic_tags?: string[] | null;
  demographic_set_asides?: string[] | null;
  demographic_match?: "all" | "any" | null;
  requires_strict_demographic?: boolean | null;
  directory_only?: boolean | null;
  status?: string | null;
};
type CustomTableClient = {
  from(table: "site_grants"): {
    select(columns: string): PromiseLike<{
      data: SiteGrantRow[] | null;
      error: { message: string } | null;
    }>;
  };
};
const customTables = supabase as unknown as CustomTableClient;

type MatchCountGrant = {
  status?: string | null;
  directoryOnly?: boolean | null;
  states?: readonly string[] | null;
  eligibleStates?: readonly string[] | null;
  cities?: readonly string[] | null;
  counties?: readonly string[] | null;
  eligibleEntityTypes?: readonly string[] | null;
  minMonthsInBusiness?: number | null;
  stageTags?: readonly string[] | null;
  demographicTags?: readonly string[] | null;
  demographicSetAsides?: readonly string[] | null;
  demographic_match?: "all" | "any";
  requiresStrictDemographic?: boolean | null;
};

function matchesSmartMatchProfile(
  grant: MatchCountGrant,
  profile: {
    state: string;
    city?: string;
    county?: string;
    lifecycleStage: string;
    entityType: string;
    demographics: readonly string[];
  },
): boolean {
  const demographicTags = standardizedDemographicTags(
    grant.demographicTags?.length ? grant.demographicTags : (grant.demographicSetAsides ?? []),
  );
  const profileDemographicTags = standardizedDemographicTags(profile.demographics);
  const allRequired = grant.demographic_match === "all";
  const demographicMatch =
    demographicTags.length === 0
      ? false
      : allRequired
        ? demographicTags.every((tag) =>
            demographicRequirementMatches([tag], profileDemographicTags),
          )
        : demographicRequirementMatches(demographicTags, profileDemographicTags);
  if (grant.requiresStrictDemographic === true && demographicTags.length > 0 && !demographicMatch) {
    return false;
  }
  const states = grant.states ?? grant.eligibleStates;
  return evaluateHonestEligibility(
    {
      ...(grant.status === undefined ? {} : { status: grant.status }),
      ...(grant.directoryOnly === undefined ? {} : { directory_only: grant.directoryOnly }),
      ...(states === undefined ? {} : { states }),
      ...(grant.cities === undefined ? {} : { cities: grant.cities }),
      ...(grant.counties === undefined ? {} : { counties: grant.counties }),
      ...(grant.eligibleEntityTypes === undefined
        ? {}
        : { eligible_entity_types: grant.eligibleEntityTypes }),
      ...(grant.minMonthsInBusiness === undefined
        ? {}
        : { min_months_in_business: grant.minMonthsInBusiness }),
      ...(grant.stageTags === undefined ? {} : { stage_tags: grant.stageTags }),
      demographic_tags: demographicTags,
      ...(grant.requiresStrictDemographic === undefined
        ? {}
        : { requires_strict_demographic: grant.requiresStrictDemographic }),
      ...(grant.demographic_match === undefined ? {} : { requires_all_demographics: allRequired }),
    },
    {
      state: profile.state,
      ...(profile.city ? { city: profile.city } : {}),
      ...(profile.county ? { county: profile.county } : {}),
      lifecycle_stage: profile.lifecycleStage,
      entity_type: profile.entityType,
      demographic_tags: profileDemographicTags,
    },
  ).eligible;
}

export function applyDemographicAnswer(
  tags: readonly string[],
  questionTag: string,
  answer: Answer,
): string[] {
  if (answer === "skip") return [...tags];
  const retained = tags.filter(
    (tag) => tag !== questionTag && !standardizedDemographicTags([tag]).includes(questionTag),
  );
  return answer === "yes" ? [...new Set([...retained, questionTag])] : retained;
}

async function loadMatchCount(
  demographics: readonly string[],
  state: string,
  location: string,
  lifecycleStage: string,
  entityType: string,
): Promise<number> {
  const [siteGrantResult, registryResult] = await Promise.all([
    // Prefilter in SQL (the applicant's state plus national, still-open rows) so
    // the count does not download every state's directory to score in memory.
    fetchSiteGrantRows<SiteGrantRowLoose>(
      (plan) => siteGrantsQuery<SiteGrantRowLoose>(customTables, plan),
      {
        state,
        today: todayIso(),
        limit: 1000,
        ...(siteGrantEntityType(entityType) ? { entity: siteGrantEntityType(entityType)! } : {}),
      },
      1000,
    ),
    getMultiPoolRegistry({ data: { state, location, lifecycleStage } }),
  ]);

  const place = parseLocation(location);
  const profile = {
    state,
    ...(place.city ? { city: place.city } : {}),
    ...(place.county ? { county: place.county } : {}),
    lifecycleStage,
    entityType,
    demographics,
  };
  const matchingIds = new Set<string>();
  for (const grant of siteGrantResult.rows) {
    if (isResearchOnlyFederalListing(grant.title ?? "", grant.summary_text)) continue;
    if (
      !isNonDilutiveGrant({
        id: grant.id,
        title: grant.title ?? "",
        summaryText: grant.summary_text ?? "",
        requiresRepayment: grant.requires_repayment === true,
        isDilutive: grant.is_dilutive === true,
      })
    )
      continue;
    // Federal rows were stored as national. Read the state, county or city
    // from the notice's own words so the count only includes places that match.
    const federalRow =
      grant.grant_tier === "Federal" || grant.pool_tier === "federal" || grant.grant_tier == null;
    const derived = federalRow
      ? federalGeographicScope({ title: grant.title ?? "", summary: grant.summary_text ?? "" })
      : null;
    const scope = derived ?? grant.geographic_scope;
    const scopeStates = scope?.allowedStates?.length ? scope.allowedStates : undefined;
    if (
      matchesSmartMatchProfile(
        {
          ...(grant.status === undefined ? {} : { status: grant.status }),
          ...(grant.directory_only === undefined ? {} : { directoryOnly: grant.directory_only }),
          ...(scopeStates === undefined
            ? grant.states === undefined
              ? {}
              : { states: grant.states }
            : { states: scopeStates }),
          ...(grant.eligible_states === undefined ? {} : { eligibleStates: grant.eligible_states }),
          ...(scope?.allowedCities === undefined ? {} : { cities: scope.allowedCities }),
          ...(scope?.allowedCounties === undefined ? {} : { counties: scope.allowedCounties }),
          ...(grant.eligible_entity_types === undefined
            ? {}
            : { eligibleEntityTypes: grant.eligible_entity_types }),
          ...(grant.min_months_in_business === undefined
            ? {}
            : { minMonthsInBusiness: grant.min_months_in_business }),
          ...(grant.stage_tags === undefined ? {} : { stageTags: grant.stage_tags }),
          ...(grant.demographic_tags === undefined
            ? {}
            : { demographicTags: grant.demographic_tags }),
          ...(grant.demographic_set_asides === undefined
            ? {}
            : { demographicSetAsides: grant.demographic_set_asides }),
          ...(grant.requires_strict_demographic === undefined
            ? {}
            : { requiresStrictDemographic: grant.requires_strict_demographic }),
          ...(grant.demographic_match === undefined || grant.demographic_match === null
            ? {}
            : { requiresAllDemographics: grant.demographic_match === "all" }),
        },
        profile,
      )
    ) {
      matchingIds.add(grant.id);
    }
  }
  for (const grant of Object.values(registryResult.pools).flat()) {
    if (
      matchesSmartMatchProfile(
        {
          ...(grant.status === undefined ? {} : { status: grant.status }),
          ...(grant.directoryOnly === undefined ? {} : { directoryOnly: grant.directoryOnly }),
          ...(grant.geographicScope?.allowedStates?.length
            ? { states: grant.geographicScope.allowedStates }
            : grant.eligibleStates === undefined
              ? {}
              : { states: grant.eligibleStates }),
          ...(grant.geographicScope?.allowedCities === undefined
            ? {}
            : { cities: grant.geographicScope.allowedCities }),
          ...(grant.geographicScope?.allowedCounties === undefined
            ? {}
            : { counties: grant.geographicScope.allowedCounties }),
          ...(grant.eligibleEntityTypes === undefined
            ? {}
            : { eligibleEntityTypes: grant.eligibleEntityTypes }),
          ...(grant.minMonthsInBusiness === undefined
            ? {}
            : { minMonthsInBusiness: grant.minMonthsInBusiness }),
          ...(grant.stageTags === undefined ? {} : { stageTags: grant.stageTags }),
          ...(grant.demographicTags === undefined
            ? {}
            : { demographicTags: grant.demographicTags }),
          ...(grant.demographicSetAsides === undefined
            ? {}
            : { demographicSetAsides: grant.demographicSetAsides }),
          ...(grant.requiresStrictDemographic === undefined
            ? {}
            : { requiresStrictDemographic: grant.requiresStrictDemographic }),
        },
        profile,
      )
    ) {
      matchingIds.add(grant.id);
    }
  }
  return matchingIds.size;
}

function isSatisfied(
  question: YesNoQuestion,
  tags: ReadonlySet<string>,
  documentKeys: ReadonlySet<string>,
): boolean {
  if ((question.satisfiedByDocument ?? []).some((key) => documentKeys.has(key))) return true;
  if (tags.has(question.tag)) return true;
  // A profile saved before the tags were standardised can hold a label such as
  // "Black or African American". Reading it as a tag keeps the ownership
  // question from being asked again on every visit.
  const canonical = standardizedDemographicTags([...tags]);
  if (canonical.includes(question.tag)) return true;
  if (question.tag === "legal_entity" && legalEntityFromTags([...tags]) !== null) return true;
  // Any ethnic group is an answer to "who owns 51% or more", so one saved group
  // also covers the minority-owned answer.
  return question.tag === "minority_owned" && canonical.some((tag) => MINORITY_TAGS.includes(tag));
}

/**
 * The sitting is kept in this tab, for a guest and for a signed-in applicant.
 *
 * A profile records the tags an answer added, not the answer itself, so a
 * deeper question such as the MBE certification one came back on every visit.
 * Saving the answers means an answered question is never asked again.
 *
 * The sitting carries its owner so a shared browser does not hand one
 * applicant's answers to the next account that signs in.
 */
const SITTING_KEY = SMART_QUIZ_SITTING_KEY;
const GUEST_OWNER = "guest";

type SavedSitting = { owner: string; answers: Record<string, string | string[]>; tags: string[] };

function readSitting(owner: string): { answers: Record<string, Answer>; tags: string[] } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(SITTING_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const {
      owner: savedOwner,
      answers,
      tags,
    } = parsed as {
      owner?: unknown;
      answers?: unknown;
      tags?: unknown;
    };
    // A sitting saved by another account stays out of this one.
    if (savedOwner !== owner && savedOwner !== GUEST_OWNER) return null;
    if (!answers || typeof answers !== "object" || Array.isArray(answers)) return null;
    const cleanAnswers: Record<string, Answer> = {};
    for (const [key, value] of Object.entries(answers as Record<string, unknown>)) {
      if (typeof value === "string") cleanAnswers[key] = value;
      else if (Array.isArray(value) && value.every((item) => typeof item === "string"))
        cleanAnswers[key] = value as string[];
    }
    return {
      answers: cleanAnswers,
      tags: Array.isArray(tags) ? tags.filter((tag): tag is string => typeof tag === "string") : [],
    };
  } catch {
    return null;
  }
}

function writeSitting(owner: string, answers: Record<string, Answer>, tags: string[]) {
  if (typeof window === "undefined") return;
  try {
    const sitting: SavedSitting = { owner, answers, tags };
    window.sessionStorage.setItem(SITTING_KEY, JSON.stringify(sitting));
  } catch {
    // A blocked store must not break the quiz.
  }
}

function clearSitting() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(SITTING_KEY);
  } catch {
    // A blocked store must not break the quiz.
  }
}

/** A signed-in sitting asks no more than this many questions in all. */
export const MAX_SITTING_QUESTIONS = 15;
/** A visitor with no account sees matches after this many questions. */
export const MAX_GUEST_QUESTIONS = 10;
/** A sitting ends with at most this many deeper questions. */
export const MAX_FOLLOW_UPS = 3;
/** How many deeper questions one matched path may add. */
const FOLLOW_UPS_PER_PATH = 2;

/**
 * The questions still to ask, in order.
 *
 * 1. Every shared question comes first, so two people who differ on one path
 *    still answer the same questions about business, money and paperwork.
 * 2. A question that was already answered is never asked again, whatever the
 *    answer was.
 * 3. A deeper question appears only for a tag the applicant has: a chosen
 *    ownership group, a chosen trait, or a saved profile tag. Each path adds at
 *    most two, and the whole tail stops at three, so a single set-aside never
 *    turns the sitting into that one path.
 * 4. Profile tags and Vault evidence still skip a question already covered.
 */
export function buildQuestionSequence(
  tags: ReadonlySet<string>,
  documentKeys: ReadonlySet<string>,
  answers: Readonly<Record<string, Answer>>,
  /** Questions the picked trade already answers "no" for. */
  skippedTags: ReadonlySet<string> = new Set<string>(),
  /** How many more questions this sitting may ask. A guest stops at 10. */
  maxQuestions: number = MAX_SITTING_QUESTIONS,
): YesNoQuestion[] {
  // A saved profile can hold a label such as "woman-owned" instead of the tag,
  // so the standard tag is read alongside it. Without this, a saved answer
  // never opened its path and the quiz asked the same question again.
  const known = new Set([...tags, ...standardizedDemographicTags([...tags])]);
  const answered = (question: YesNoQuestion) => answers[question.id] !== undefined;
  const stops = (question: YesNoQuestion) =>
    isSatisfied(question, known, documentKeys) || answered(question);

  const shared = STARTER_QUESTIONS.filter(
    (question) => !skippedTags.has(question.tag) && !stops(question),
  );

  const deeper: YesNoQuestion[] = [];
  const usedPerPath = new Map<string, number>();
  for (const followUp of FOLLOW_UP_QUESTION_BANK) {
    if (deeper.length >= MAX_FOLLOW_UPS) break;
    const parent = followUp.parentTag;
    if (!parent || !known.has(parent) || stops(followUp)) continue;
    if (followUp.skipForTags?.some((tag) => known.has(tag))) continue;
    const used = usedPerPath.get(parent) ?? 0;
    if (used >= FOLLOW_UPS_PER_PATH) continue;
    usedPerPath.set(parent, used + 1);
    deeper.push(followUp);
  }
  // The setup steps are not questions. `maxQuestions` is how many more this
  // sitting may ask, so the list stops there.
  return [...shared, ...deeper].slice(0, Math.max(0, maxQuestions));
}

/**
 * The tags a choice question implies, replacing the ones its options implied
 * before. Changing an answer swaps the tags instead of piling them up.
 */
export function applyChoiceAnswer(
  tags: readonly string[],
  question: YesNoQuestion,
  values: readonly string[],
): string[] {
  const allowed = new Set((question.options ?? []).flatMap((option) => [...(option.tags ?? [])]));
  const retained = tags.filter(
    (tag) =>
      !allowed.has(tag) && !standardizedDemographicTags([tag]).some((alias) => allowed.has(alias)),
  );
  const chosen = (question.options ?? [])
    .filter((option) => values.includes(option.value))
    .flatMap((option) => [...(option.tags ?? [])]);
  return [...new Set([...retained, ...chosen])];
}

/**
 * The two answers a guest gives before the questions start. A visitor who
 * picks "Other" also types the trade in their own words.
 */
export type GuestSetup = {
  state: string;
  businessKey: string;
  businessDescription: string;
  /** The visitor's town, when they gave one. Optional; it sharpens local matches. */
  city?: string;
  /** The visitor's county, when they gave one. Optional; county programs need it. */
  county?: string;
};

/**
 * The guest count: checked non-federal programs in the one local directory that
 * fit the state and trade the visitor picked. It reads no network, asks for no
 * account and never adds federal rows. A program that needs a profile, or that
 * is fenced to another owner type, is not counted as a match.
 *
 * Throws when the directory cannot be read, so the caller can show a plain
 * error instead of a silent zero.
 */
/**
 * Every set-aside the visitor fits, not only one of them.
 *
 * A founder who is a Black woman owns two set-asides, and must not lose the
 * minority-only programs because the woman-owned answer came first. The ethnic
 * ownership answers are what a minority-owned set-aside means, so they count.
 */
const MINORITY_TAGS = [
  "minority_owned",
  "black_owned",
  "hispanic_owned",
  "asian_owned",
  "indigenous_owned",
  "pacific_islander_owned",
  "mena_owned",
];

export function ownersFromTags(tags: readonly string[]): OwnerType[] {
  const owners: OwnerType[] = [];
  if (tags.includes("women_owned")) owners.push("woman");
  if (tags.includes("veteran_owned")) owners.push("veteran");
  if (tags.some((tag) => MINORITY_TAGS.includes(tag))) owners.push("minority");
  // A program may name the set-aside with the row's tag, not the quiz tag:
  // african_diaspora for a Black founder, lgbtq for an LGBTQ+ one, and rural
  // for a rural business. Without these the row was open to everyone.
  if (tags.includes("black_owned")) owners.push("black");
  if (tags.includes("lgbtq_owned")) owners.push("lgbtq");
  if (tags.includes("rural_business")) owners.push("rural");
  // A funder that writes a grant only for immigrant or refugee founders uses
  // this tag; the founder's answer has to reach it or the row never matches.
  if (tags.includes("immigrant_owned") || tags.includes("refugee_owned")) {
    owners.push("immigrant");
  }
  // Every identity tag the quiz can set has to reach a row of the same kind.
  // Without these, the row stayed open to everyone or matched nobody.
  if (tags.includes("indigenous_owned")) owners.push("indigenous");
  if (tags.includes("hispanic_owned")) owners.push("hispanic");
  if (tags.includes("asian_owned")) owners.push("asian");
  if (tags.includes("pacific_islander_owned")) owners.push("pacific_islander");
  if (tags.includes("mena_owned")) owners.push("mena");
  if (tags.includes("military_spouse_owned")) owners.push("military_spouse");
  if (tags.includes("disability_owned")) owners.push("disability");
  if (tags.includes("hubzone_or_low_income")) owners.push("low_income");
  if (tags.includes("justice_impacted")) owners.push("justice_impacted");
  if (tags.includes("student_founder")) owners.push("student");
  return owners.length ? owners : ["any"];
}

/**
 * Whole months the business has traded, from the one question that asks it.
 * A program that wants more months is hidden; an unstated age hides nothing.
 */
function monthsFromTags(tags: readonly string[]): number | null {
  // "Not open yet" also sets under_one_year. Pre-launch is zero months, so a
  // program that wants an operating business is a real no.
  if (tags.includes("pre_launch")) return 0;
  if (tags.includes("under_one_year")) return 6;
  if (tags.includes("early_stage")) return 18;
  if (tags.includes("over_three_years")) return 48;
  return null;
}

/** The shared published filters for one guest sitting. */
function guestPreviewFilters(
  state: string,
  businessKey: string,
  tags: readonly string[],
  businessDescription = "",
  city = "",
  entityOverride?: LegalEntity | null,
  answers: Readonly<Record<string, unknown>> = {},
  county = "",
): PreviewFilters {
  if (!state || !businessKey) throw new Error("Choose a state and a business type first.");
  if (businessKey === OTHER_BUSINESS_KEY && !businessDescription.trim()) {
    throw new Error("Type your business in your own words first.");
  }
  const entity = entityOverride !== undefined ? entityOverride : legalEntityFromTags(tags);
  const months = monthsFromTags(tags);
  const hardFacts = previewHardFacts(answers);
  const place = [city.trim(), county.trim(), state.trim()].filter(Boolean).join(", ");
  return {
    business: businessFromInput(businessKey, businessDescription),
    state,
    // A town or county makes local programs accurate: one for Davenport is not
    // a match for a founder in Cedar Rapids, and a county program needs the
    // county the visitor is in.
    ...(place ? { location: place } : {}),
    ...(months === null ? {} : { monthsInBusiness: months }),
    ...hardFacts,
    owner: ownersFromTags(tags),
    matchRequired: "any",
    fundingForm: "any",
    closesThisMonth: false,
    sort: "closing",
    // undefined keeps the older public preview. Hook callers pass null or a
    // legal shape, so the entity rule is always checkable there.
    ...(entity === undefined ? {} : { entityType: entity }),
  };
}

/**
 * Legacy list used by callers that did not collect a legal setup. It keeps the
 * old rule for those callers; the live quiz always passes an entity value.
 */
function filteredGuestMatches(
  state: string,
  businessKey: string,
  tags: readonly string[],
  businessDescription = "",
  city = "",
  entityOverride?: LegalEntity | null,
  answers: Readonly<Record<string, unknown>> = {},
  county = "",
) {
  const rows = dedupePreviewRows(directoryPreviewPrograms());
  const filters = guestPreviewFilters(
    state,
    businessKey,
    tags,
    businessDescription,
    city,
    entityOverride,
    answers,
    county,
  );
  if (entityOverride === undefined && legalEntityFromTags(tags) === null) {
    return applyFilters(rows, filters).matches;
  }
  return applyGuestFilters(rows, filters).fitsNow;
}

export function guestMatchCount(
  state: string,
  businessKey: string,
  tags: readonly string[] = [],
  businessDescription = "",
  city = "",
  entityOverride?: LegalEntity | null,
  answers: Readonly<Record<string, unknown>> = {},
  county = "",
): number {
  return filteredGuestMatches(
    state,
    businessKey,
    tags,
    businessDescription,
    city,
    entityOverride,
    answers,
    county,
  ).length;
}

/** One named program, so a guest can read which ones fit, not only a count. */
export type GuestMatch = {
  id: string;
  title: string;
  funder: string;
  region: string;
  /** "Closes Mar 1, 2027", or a plain line when the funder stated no date. */
  deadline: string;
  /** One plain sentence: who this money is for. */
  reason: string;
  /** Present when the money does not go to one business. */
  audienceNote: string | null;
  /** The funder's own page, or the page where the application is filed. */
  url: string | null;
  /** Fits now, fix this first, or not eligible. */
  readiness?: GuestReadiness;
  /** One plain sentence for the readiness group. */
  readinessReason?: string;
  /** The missing fact or file, when there is one. */
  missing?: string;
  /** The exact files that block eligibility, when there are one or two. */
  missingDocuments?: string[];
};

export type GuestMatchGroups = {
  fitsNow: GuestMatch[];
  fixFirst: GuestMatch[];
  notEligible: GuestMatch[];
};

function guestMatchFromRow(
  row: PreviewProgram,
  today: string,
  detail?: {
    readiness: GuestReadiness;
    reason: string;
    missing?: string;
    missingDocuments?: string[];
  },
): GuestMatch {
  const deadlineDetail = resolveDeadlineDetail({
    text: row.deadline_text,
    closeDate: row.close_date,
    stored: row.deadline_detail,
    today,
  });
  const deadlineTime = deadlineTimeText(deadlineDetail);
  const deadlineRepeat = deadlineRepeatText(deadlineDetail);
  const closingText = closeLabel(row.close_date, today, row.is_rolling === true, deadlineDetail);
  const funderIdentity = resolveGrantFunderIdentity(row, { funderType: null, tier: null });
  return {
    id: row.id,
    title: row.title,
    funder:
      (hasFunderIdentity(funderIdentity) ? funderIdentityText(funderIdentity) : null) ??
      row.funder_name ??
      row.funder ??
      "",
    region: regionLabel(row),
    deadline: [
      closingText,
      deadlineTime && !closingText.includes(deadlineDetail.time ?? "__no_time__")
        ? deadlineTime
        : "",
      deadlineRepeat ?? "",
    ]
      .filter(Boolean)
      .join(" · "),
    reason: eligibilityLine(row),
    audienceNote: row.audience_note ?? null,
    url: row.apply_url ?? row.source_url ?? null,
    ...(detail
      ? {
          readiness: detail.readiness,
          readinessReason: detail.reason,
          ...(detail.missing ? { missing: detail.missing } : {}),
          ...(detail.missingDocuments ? { missingDocuments: detail.missingDocuments } : {}),
        }
      : {}),
  };
}

export function guestMatchList(
  state: string,
  businessKey: string,
  tags: readonly string[] = [],
  businessDescription = "",
  limit = Number.POSITIVE_INFINITY,
  city = "",
  entityOverride?: LegalEntity | null,
  county = "",
): GuestMatch[] {
  const today = localToday();
  return filteredGuestMatches(
    state,
    businessKey,
    tags,
    businessDescription,
    city,
    entityOverride,
    {},
    county,
  )
    .slice(0, limit)
    .map((row) => guestMatchFromRow(row, today));
}

/**
 * The goal group for the live guest quiz: Fits now, Fix this first, and Not
 * eligible, each with one plain reason and ordered by close date.
 */
export function guestReadinessGroups(
  state: string,
  businessKey: string,
  tags: readonly string[] = [],
  businessDescription = "",
  city = "",
  entityOverride?: LegalEntity | null,
  answers: Readonly<Record<string, unknown>> = {},
  county = "",
): GuestMatchGroups {
  const today = localToday();
  const rows = dedupePreviewRows(directoryPreviewPrograms());
  const filters = guestPreviewFilters(
    state,
    businessKey,
    tags,
    businessDescription,
    city,
    entityOverride,
    answers,
    county,
  );
  const groups = applyGuestFilters(rows, filters);
  const map = (rowsInGroup: typeof rows, readiness: GuestReadiness) =>
    rowsInGroup.map((row) =>
      guestMatchFromRow(row, today, {
        ...(groups.details[row.id] ?? { readiness, reason: "" }),
        readiness,
      }),
    );
  return {
    fitsNow: map(groups.fitsNow, "fit"),
    fixFirst: map(groups.fixFirst, "fix"),
    notEligible: map(groups.notEligible, "not_eligible"),
  };
}

export function useSmartYesNoQuiz() {
  const [tags, setTags] = useState<string[]>(() => readSitting(GUEST_OWNER)?.tags ?? []);
  const [documentKeys, setDocumentKeys] = useState<string[]>([]);
  const [answers, setAnswers] = useState<Record<string, Answer>>(
    () => readSitting(GUEST_OWNER)?.answers ?? {},
  );
  // The sitting belongs to this account once the session is known, so one
  // shared browser cannot carry answers across accounts.
  const sittingOwner = useRef(GUEST_OWNER);
  // Writing before the session is read would overwrite a signed-in sitting
  // with the empty guest state.
  const [sittingReady, setSittingReady] = useState(false);
  const [index, setIndex] = useState(0);
  // A snapshot before each answer, so Back can undo both the answer and any tag
  // it added. Without this, Back left the tag behind and the question vanished.
  const [history, setHistory] = useState<
    Array<{ answers: Record<string, Answer>; tags: string[]; index: number }>
  >([]);
  // A sitting is optional: an applicant who has answered enough can end it and
  // see the matches their saved answers produce instead of being walked through
  // every remaining question.
  const [finished, setFinished] = useState(false);
  const [matchCount, setMatchCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [matchCountError, setMatchCountError] = useState("");
  // A visitor with no account can use the quiz. Their answers stay in this
  // browser; only the state and trade they pick decide the checked count, and
  // nothing is written to their profile until they sign in.
  const [guest, setGuest] = useState(false);
  const guestRef = useRef(false);
  // A trade typed in this tab comes back when the quiz reopens, so a returning
  // visitor does not have to type it again.
  const [guestSetup, setGuestSetup] = useState<GuestSetup>(() => {
    const saved = loadQuizBusiness();
    return saved
      ? {
          state: saved.state ?? "",
          businessKey: saved.key,
          businessDescription: saved.description,
          city: saved.city ?? "",
          county: saved.county ?? "",
        }
      : { state: "", businessKey: "", businessDescription: "", city: "", county: "" };
  });
  const [profileContext, setProfileContext] = useState({
    state: "",
    location: "",
    lifecycleStage: "",
    entityType: "",
    industry: "",
  });

  const markGuest = useCallback((value: boolean) => {
    guestRef.current = value;
    setGuest(value);
  }, []);

  const loadProfileAndVault = useCallback(async () => {
    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();
      if (authError) {
        if (/auth session missing|not authenticated/i.test(authError.message)) {
          markGuest(true);
          return;
        }
        throw authError;
      }
      if (!user) {
        markGuest(true);
        return;
      }
      markGuest(false);
      sittingOwner.current = user.id;

      const [{ data: profile, error: profileError }, { data: documents, error: docsError }] =
        await Promise.all([
          supabase
            .from("profiles")
            .select("demographics, location, lifecycle_stage, entity_type, industry")
            .eq("id", user.id)
            .maybeSingle(),
          supabase.from("vault_documents").select("slot_key").eq("user_id", user.id),
        ]);
      if (profileError) throw profileError;
      if (docsError) throw docsError;

      const nextDocumentKeys = (documents ?? []).map((document) => document.slot_key);
      const docSatisfiedTags = STARTER_QUESTIONS.filter((question) =>
        (question.satisfiedByDocument ?? []).some((key) => nextDocumentKeys.includes(key)),
      ).map((question) => question.tag);
      const profileTags = profile?.demographics ?? [];
      // The saved profile and any sitting from this tab both count, so a
      // returning applicant never answers the same question again.
      const savedSitting = readSitting(user.id);
      if (savedSitting && Object.keys(savedSitting.answers).length > 0) {
        setAnswers((current) => (Object.keys(current).length > 0 ? current : savedSitting.answers));
        // A guest who answered the whole ten-question sitting and then made an
        // account comes back to the matches they just earned, not to more questions.
        if (Object.keys(savedSitting.answers).length >= MAX_GUEST_QUESTIONS) setFinished(true);
      }
      const effectiveTags = [
        ...new Set([...profileTags, ...docSatisfiedTags, ...(savedSitting?.tags ?? [])]),
      ];
      // A guest who signs in keeps the answers given in this tab. Copy them
      // into the new, empty profile once, so the quiz never asks those
      // questions again and a draft starts with the same facts. A profile that
      // already holds answers is never overwritten.
      const choice = loadQuizBusiness();
      const profileLocation = (profile?.location ?? "").trim();
      const carriedPlace = [choice?.city?.trim(), choice?.county?.trim(), choice?.state]
        .filter(Boolean)
        .join(", ");
      const carriedLocation =
        !profileLocation && choice?.state ? carriedPlace || choice.state : profileLocation;
      if (profileTags.length === 0 && savedSitting) {
        const carried: {
          demographics?: string[];
          location?: string;
          industry?: string;
          entity_type?: string;
        } = {};
        const carriedIdentity = identityTagsOnly(savedSitting.tags);
        if (carriedIdentity.length > 0) carried["demographics"] = carriedIdentity;
        if (carriedLocation && carriedLocation !== profileLocation) {
          carried["location"] = carriedLocation;
        }
        // The picked trade becomes the matching industry when the profile has none.
        const quizIndustry = choice?.key ? quizBusiness(choice.key, choice.description).label : "";
        if (!(profile?.industry ?? "").trim() && quizIndustry) {
          carried["industry"] = quizIndustry;
        }
        // A guest legal-setup answer carries into the new profile too, so the
        // same question is not asked again in Onboarding.
        const guestEntity = legalEntityFromTags(savedSitting.tags);
        if (guestEntity && !(profile?.entity_type ?? "").trim()) {
          carried["entity_type"] = legalEntityProfileValue(guestEntity);
        }
        if (Object.keys(carried).length > 0) {
          const { error: carryError } = await supabase
            .from("profiles")
            .update(carried)
            .eq("id", user.id);
          // The answers stay in this tab, so a failed copy loses nothing the
          // quiz cannot read again.
          if (carryError) {
            toast.error(`Could not save your quiz answers: ${carryError.message}`);
          }
        }
      }
      const context = {
        state: stateCodeFromLocation(carriedLocation) ?? "",
        location: carriedLocation,
        lifecycleStage: profile?.lifecycle_stage ?? "",
        entityType: profile?.entity_type ?? "",
        industry: profile?.industry ?? "",
      };
      setTags(effectiveTags);
      setDocumentKeys(nextDocumentKeys);
      setProfileContext(context);
      try {
        setMatchCount(
          await loadMatchCount(
            effectiveTags,
            context.state,
            context.location,
            context.lifecycleStage,
            context.entityType,
          ),
        );
        setMatchCountError("");
      } catch (error) {
        setMatchCountError(
          `Could not calculate the match count: ${error instanceof Error ? error.message : "Grant sources are unavailable."}`,
        );
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not load your quiz profile.";
      if (/sign in|auth session missing|not authenticated/i.test(message)) {
        markGuest(true);
      } else {
        toast.error(message);
      }
    } finally {
      setSittingReady(true);
      setLoading(false);
    }
  }, [markGuest]);

  useEffect(() => {
    void loadProfileAndVault();
    const refreshOnFocus = () => void loadProfileAndVault();
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void loadProfileAndVault();
    };
    window.addEventListener("focus", refreshOnFocus);
    document.addEventListener("visibilitychange", refreshWhenVisible);

    // Supabase emits SIGNED_IN while restoring an existing session, not only
    // after a fresh login. Reloading the page on it looped forever, so refresh
    // the quiz's own data instead, and only when the quiz was waiting to sign in.
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" && session && guestRef.current) {
        void loadProfileAndVault();
      }
    });

    return () => {
      window.removeEventListener("focus", refreshOnFocus);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      data.subscription.unsubscribe();
    };
  }, [loadProfileAndVault]);

  const guestReady =
    guest &&
    Boolean(guestSetup.state && guestSetup.businessKey) &&
    (guestSetup.businessKey !== OTHER_BUSINESS_KEY ||
      guestSetup.businessDescription.trim().length > 1);

  useEffect(() => {
    // Saved as a pair, so a reload does not ask for the state again.
    saveQuizBusiness({
      key: guestSetup.businessKey,
      description: guestSetup.businessDescription,
      state: guestSetup.state,
      city: guestSetup.city ?? "",
      county: guestSetup.county ?? "",
    });
  }, [
    guestSetup.businessKey,
    guestSetup.businessDescription,
    guestSetup.state,
    guestSetup.city,
    guestSetup.county,
  ]);

  useEffect(() => {
    if (!guestReady) return;
    try {
      setMatchCount(
        guestMatchCount(
          guestSetup.state,
          guestSetup.businessKey,
          tags,
          guestSetup.businessDescription,
          guestSetup.city ?? "",
          legalEntityFromTags(tags),
          answers as unknown as Record<string, unknown>,
          guestSetup.county ?? "",
        ),
      );
      setMatchCountError("");
    } catch (error) {
      setMatchCountError(
        `Could not count the checked programs: ${
          error instanceof Error ? error.message : "the directory could not be read."
        }`,
      );
    }
    // Every identity answer can add or remove set-aside programs, so the count
    // follows the answers and never stays stale.
  }, [
    guestReady,
    guestSetup.state,
    guestSetup.businessKey,
    guestSetup.businessDescription,
    guestSetup.city,
    guestSetup.county,
    tags,
    answers,
  ]);

  // A known trade skips the work questions it cannot use: a salon is never
  // asked about software or prototypes.
  const business = useMemo(
    () =>
      guest
        ? quizBusiness(guestSetup.businessKey, guestSetup.businessDescription)
        : businessForIndustry(profileContext.industry),
    [guest, guestSetup.businessKey, guestSetup.businessDescription, profileContext.industry],
  );
  const skippedQuestions = useMemo(() => skippedIndustryQuestions(business), [business]);

  // A guest has an account still to make, so the quiz stops after 10 questions
  // and shows the real matches. A signed-in founder can answer up to 15. The
  // budget counts the answers already given, so a deeper question that comes
  // free when an earlier one is answered cannot extend the sitting.
  const questions = useMemo(() => {
    const budget =
      (guest ? MAX_GUEST_QUESTIONS : MAX_SITTING_QUESTIONS) - Object.keys(answers).length;
    return buildQuestionSequence(
      new Set(tags),
      new Set(documentKeys),
      answers,
      skippedQuestions,
      Math.max(0, budget),
    );
  }, [answers, documentKeys, guest, tags, skippedQuestions]);

  // The sitting survives a reload or a return to the tab, so no question is
  // asked twice.
  useEffect(() => {
    if (!sittingReady) return;
    writeSitting(sittingOwner.current, answers, tags);
  }, [answers, sittingReady, tags]);
  // The shared questions are the progress bar. Deeper questions come after, so
  // the bar fills on the shared questions and then says "Extra". A skipped
  // trade question is not counted, so the bar can reach the end.
  const coreTotal = Math.max(
    1,
    STARTER_QUESTIONS.filter((question) => !skippedQuestions.has(question.tag)).length,
  );
  const coreAnswered = Math.max(
    0,
    coreTotal - questions.filter((question) => !question.parentTag).length,
  );
  // The deeper tail is counted the same way: answered follow-ups plus the ones
  // still to ask. The progress can then name the last step instead of "Extra".
  const extraAnswered = Object.keys(answers).filter((id) => id.includes("-followup-")).length;
  const extraTotal = extraAnswered + questions.filter((question) => question.parentTag).length;

  /** The profile tags are the saved record of the identity answers. */
  const persistTags = useCallback(async (nextTags: string[]) => {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError) throw authError;
    if (!user) throw new Error("Sign in to save your quiz answers.");
    // Only identity answers belong in the profile. A stage, purpose or trade
    // tag is a business fact, and storing it here inflated the owner board's
    // demographic reach with founders who named no group at all.
    const { error } = await supabase
      .from("profiles")
      .update({ demographics: identityTagsOnly(nextTags) })
      .eq("id", user.id);
    if (error) throw new Error(`Could not save your profile: ${error.message}`);
  }, []);
  // Changing the trade can shorten the list under the sitting. Clamp to the
  // last open question instead of jumping to the matches screen.
  const currentQuestion = finished
    ? null
    : (questions[Math.min(index, questions.length - 1)] ?? null);

  const answer = useCallback(
    async (value: Answer) => {
      if (!currentQuestion || saving) return;
      const current = currentQuestion;
      const nextAnswers = { ...answers, [current.id]: value };
      const nextTags = current.options?.length
        ? applyChoiceAnswer(tags, current, Array.isArray(value) ? value : [value])
        : applyDemographicAnswer(tags, current.tag, value as "yes" | "no" | "skip");
      const tagsChanged =
        nextTags.length !== tags.length || nextTags.some((tag, tagIndex) => tag !== tags[tagIndex]);
      if (tagsChanged && !guestRef.current) {
        setSaving(true);
        try {
          await persistTags(nextTags);
          setTags(nextTags);
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Could not save your quiz answer.");
          return;
        } finally {
          setSaving(false);
        }
      }

      setHistory((previous) => [...previous, { answers, tags, index }]);
      setTags(nextTags);
      setAnswers(nextAnswers);
      const nextQuestions = buildQuestionSequence(
        new Set(nextTags),
        new Set(documentKeys),
        nextAnswers,
        skippedQuestions,
      );
      trackEvent("quiz_step_complete", {
        properties: { question: current.id, step: index + 1 },
      });
      // The answered question leaves the sequence, so the next question now
      // sits in the same slot. Moving the index forward here used to send the
      // sitting back to the first question, which asked the same question twice.
      setIndex((position) => Math.min(position, nextQuestions.length));
      if (nextQuestions.length === 0) trackLovableEvent("smart_match_quiz_completed");

      if (tagsChanged && !guestRef.current) {
        try {
          setMatchCount(
            await loadMatchCount(
              nextTags,
              profileContext.state,
              profileContext.location,
              profileContext.lifecycleStage,
              profileContext.entityType,
            ),
          );
          setMatchCountError("");
        } catch (error) {
          setMatchCountError(
            `Could not calculate the match count: ${error instanceof Error ? error.message : "Grant sources are unavailable."}`,
          );
        }
      }
    },
    [
      answers,
      currentQuestion,
      documentKeys,
      index,
      persistTags,
      profileContext,
      saving,
      skippedQuestions,
      tags,
    ],
  );

  const goBack = useCallback(() => {
    setFinished(false);
    const snapshot = history[history.length - 1];
    if (!snapshot) {
      setIndex(0);
      return;
    }
    setAnswers(snapshot.answers);
    setTags(snapshot.tags);
    setIndex(snapshot.index);
    setHistory((previous) => previous.slice(0, -1));
    // The undone answer may have added a tag, so the saved profile follows it.
    if (!guestRef.current) {
      void persistTags(snapshot.tags).catch((error: unknown) => {
        toast.error(error instanceof Error ? error.message : "Could not save your quiz answer.");
      });
    }
  }, [history, persistTags]);

  // Once a sitting ends, its finish is stored once. A guest who answers the
  // tenth question reaches the matches without pressing Finish, so an effect
  // below records that ending too.
  const finishTracked = useRef(false);
  const trackFinish = useCallback((automatic: boolean) => {
    if (finishTracked.current) return;
    finishTracked.current = true;
    trackEvent("quiz_finished", {
      properties: { guest: guestRef.current, ...(automatic ? { automatic: true } : {}) },
    });
  }, []);
  const finish = useCallback(() => {
    setFinished(true);
    trackFinish(false);
  }, [trackFinish]);
  useEffect(() => {
    if (loading || finished || !sittingReady) return;
    if (currentQuestion) return;
    if (Object.keys(answers).length === 0) return;
    trackFinish(true);
  }, [answers, currentQuestion, finished, loading, sittingReady, trackFinish]);

  const guestGroups = useMemo<GuestMatchGroups>(() => {
    if (!guest || !guestReady) {
      return { fitsNow: [], fixFirst: [], notEligible: [] };
    }
    try {
      return guestReadinessGroups(
        guestSetup.state,
        guestSetup.businessKey,
        tags,
        guestSetup.businessDescription,
        guestSetup.city ?? "",
        legalEntityFromTags(tags),
        answers as unknown as Record<string, unknown>,
        guestSetup.county ?? "",
      );
    } catch {
      return { fitsNow: [], fixFirst: [], notEligible: [] };
    }
  }, [guest, guestReady, guestSetup, tags, answers]);
  const guestMatches = guestGroups.fitsNow;

  const chooseGuestSetup = useCallback((patch: Partial<GuestSetup>) => {
    setGuestSetup((current) => ({ ...current, ...patch }));
  }, []);

  return {
    answer,
    currentQuestion,
    finish,
    goBack,
    index,
    loading,
    matchCount,
    matchCountError,
    guest,
    guestMatches,
    guestGroups,
    guestReady,
    guestSetup,
    chooseGuestSetup,
    questionCount: questions.length,
    /** The ids still to ask, so a caller can check one question is gone. */
    questionIds: questions.map((question) => question.id),
    answeredCount: history.length,
    coreAnswered,
    coreTotal,
    extraAnswered,
    extraTotal,
    saving,
  };
}
