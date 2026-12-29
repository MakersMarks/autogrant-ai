import type { GrantRequirementBOM } from "@/lib/ai/rfp-parser";
import { requiredDocumentsFromNotice, type RequiredDocument } from "@/lib/ai/document-standards";
import {
  allocateSectionWords,
  criterionSectionIndex,
  type FunderCriterion,
  type SectionSpec,
} from "@/lib/ai/proposal-policy";
import { buildNoticeTasks, type NoticeTask } from "@/lib/drafting/submission-tasks";
import type { AdminRequirement } from "./admin-requirements";
import { grantDocumentLabel, grantDocumentUploadKey } from "./grant-needs";
import {
  compactLimits,
  evaluateHardLimits,
  extractHardEligibilityLimits,
  hasHardLimits,
  type HardEligibilityLimits,
} from "./hard-limits";
import { portalFileNaming, portalSafeFileName } from "./portal-file-names";
import type { SectionRequirementReport } from "./section-requirements";

type GrantPlaybookAdminItem = {
  id: string;
  category: AdminRequirement["category"];
  label: string;
  requirement: string;
  evidenceQuote: string;
  offset?: number | undefined;
  sourceUrl?: string | undefined;
};

/**
 * One grant's own application plan.
 *
 * Every grant asks for different work. This module turns the notice AutoGrant
 * read for one grant into a single plan: the documents it writes, the files
 * the founder uploads, the steps from the notice, the rules it sets, and the
 * eligibility limits the notice states. Verdict, audit, studio, uploads,
 * checklist and drafting all read this one plan.
 */
export type GrantPlaybookMatchedCriterion = {
  criterion: string;
  weightPercent?: number | undefined;
};

export type GrantPlaybookQuestion = {
  question: string;
  maxWords?: number | undefined;
  maxCharacters?: number | undefined;
  maxPages?: number | undefined;
  evidenceQuote?: string | undefined;
  sourceUrl?: string | undefined;
  /** Rubric criteria whose own words match this question. */
  matchedCriteria?: GrantPlaybookMatchedCriterion[] | undefined;
  /** Word target from the whole-document limit and the rubric weights. */
  targetWords?: number | undefined;
  /** Share of the whole-document word budget, rounded to a whole percent. */
  targetSharePercent?: number | undefined;
  /** True when the applicant pasted this question from the funder portal. */
  userProvided?: boolean | undefined;
};

export type PlaybookSpaceBudgetSection = {
  title: string;
  targetWords: number;
  sharePercent: number;
  matchedCriteria: string[];
};

export type PlaybookSpaceBudget = {
  /** Stated word cap, or a page cap turned into words at 500 words per page. */
  basis: "stated_words" | "estimated_from_pages";
  /** Whether the split follows a full rubric, part of one, or an equal split. */
  weightBasis: "rubric" | "rubric_partial" | "equal";
  /** Share of the score covered by the weights the notice publishes. */
  publishedWeightPercent: number;
  totalWords: number;
  pageLimit?: number | undefined;
  wordsPerPage?: number | undefined;
  sections: PlaybookSpaceBudgetSection[];
};

/** The usual single-spaced page estimate used only to split a stated page cap. */
export const WORDS_PER_PAGE_ESTIMATE = 500;

export type GrantPlaybookCriterion = {
  criterion: string;
  weightPercent?: number | undefined;
  evidenceQuote?: string | undefined;
  sourceUrl?: string | undefined;
  /** Reviewer instructions stated with this criterion, in the notice's own words. */
  reviewerInstructions?: string | undefined;
};

/** A plain scoring instruction a reviewer will apply beside a criterion. */
const REVIEWER_INSTRUCTION_CUE =
  /\b(?:reviewers?|panel|scor(?:e|ed|es|ing)|evaluat\w*|rated|rating|graded|judged|assessed|criteria|must|should|evidence|measurable|outcomes?|specific|demonstrate)\b/iu;

/**
 * The reviewer instruction printed beside a criterion: the sentence after its
 * weight, or the criterion's own question text when the notice says how it is
 * scored. Returns undefined when the notice gives only a label.
 */
export function criterionReviewerInstructions(
  criterion: string,
  evidenceQuote?: string | null,
): string | undefined {
  const name = criterion.replace(/\s+/gu, " ").trim();
  if (!name) return undefined;
  const quote = (evidenceQuote ?? "").replace(/\s+/gu, " ").trim();
  let instruction = "";
  if (quote) {
    let rest = quote.replace(/^(?:\d{1,2}|[a-z]|[ivxlc]{1,5})[.)]\s+/iu, "");
    const at = rest.toLowerCase().indexOf(name.toLowerCase());
    if (at >= 0 && at < 8) rest = rest.slice(at + name.length);
    rest = rest
      .replace(
        /^[\s:\u2013\u2014-]*\(?\s*(?:[a-z][a-z ]{0,24})?\d{1,3}(?:\s*(?:-|\u2013|to)\s*\d{1,3})?\s*(?:points?|pts?\.?|%)\s*\)?/iu,
        "",
      )
      .replace(/^[\s:\u2013\u2014.,;-]+/u, "")
      .replace(/[.:;\s]+$/u, "")
      .trim();
    if (rest.length >= 12 && REVIEWER_INSTRUCTION_CUE.test(rest)) instruction = rest;
  }
  if (
    !instruction &&
    /^(?:describe|explain|provide|discuss|outline|identify|demonstrate|show|detail|state)\b/iu.test(
      name,
    ) &&
    name.split(/\s+/u).length >= 5
  ) {
    instruction = name;
  }
  if (!instruction) return undefined;
  return instruction.length > 300 ? `${instruction.slice(0, 297)}...` : instruction;
}

/**
 * Reviewer instructions written near a criterion in the notice body, when the
 * criterion's own quote holds only its label and points.
 */
function reviewerInstructionsNear(criterion: string, noticeText: string): string | undefined {
  const name = criterion.replace(/\s+/gu, " ").trim();
  const text = noticeText.replace(/\s+/gu, " ").trim();
  if (name.length < 4 || !text) return undefined;
  const lower = text.toLowerCase();
  let from = 0;
  while (from < lower.length) {
    const at = lower.indexOf(name.toLowerCase(), from);
    if (at < 0) break;
    const tail = text.slice(at + name.length, at + name.length + 420);
    const sentences = tail.split(/(?<=[.!?])\s+/u).slice(0, 4);
    for (const sentence of sentences) {
      const clean = sentence
        .replace(
          /^[\s:\u2013\u2014.,;-]*\(?\s*(?:[a-z][a-z ]{0,24})?\d{1,3}(?:\s*(?:-|\u2013|to)\s*\d{1,3})?\s*(?:points?|pts?\.?|%)\s*\)?/iu,
          "",
        )
        .replace(/^[\s:\u2013\u2014.,;-]+/u, "")
        .replace(/[.:;\s]+$/u, "")
        .trim();
      if (clean.length < 12) continue;
      if (REVIEWER_INSTRUCTION_CUE.test(clean)) {
        return clean.length > 300 ? `${clean.slice(0, 297)}...` : clean;
      }
    }
    from = at + name.length;
  }
  return undefined;
}

export type GrantPlaybookRule = {
  id: string;
  category: AdminRequirement["category"];
  label: string;
  requirement: string;
  evidenceQuote: string;
};

export type GrantPlaybookConstraints = {
  eligibleActivities?: { activities: string[]; evidenceQuote: string } | undefined;
  minInvestment?: { amount: number; evidenceQuote: string } | undefined;
  minJobs?: { jobs: number; evidenceQuote: string } | undefined;
  maxRevenue?: { amount: number; evidenceQuote: string } | undefined;
  minAge?: { age: number; evidenceQuote: string } | undefined;
  requiresExistingBusiness?: { evidenceQuote: string } | undefined;
  requiresPriorFederalAward?: { evidenceQuote: string } | undefined;
  requiresEin?: { evidenceQuote: string } | undefined;
  requiresUei?: { evidenceQuote: string } | undefined;
  costShare?:
    { required: boolean; percentage?: number | undefined; evidenceQuote: string } | undefined;
  requiresCheckingAccount?: { evidenceQuote: string } | undefined;
  /** Costs the notice says the money cannot pay for, in its own words. */
  unallowableCosts?: { items: string[]; evidenceQuote: string } | undefined;
  /** The notice's file naming rule, when it states one. */
  fileNaming?:
    | {
        rule: string;
        allowed: string;
        evidenceQuote: string;
        separator: "_" | "-";
        /** An example file name printed in the rule, when there is one. */
        example?: string | undefined;
      }
    | undefined;
  /** How a character cap counts spaces, when the notice says so. */
  characterCountMode?: "including_spaces" | "excluding_spaces" | "not_stated" | undefined;
  /** Structured hard limits read from the notice's own words. */
  hardLimits?: HardEligibilityLimits | undefined;
};

export type GrantPlaybook = {
  grantId: string;
  title: string;
  deadline?: string | undefined;
  documents: RequiredDocument[];
  questions: GrantPlaybookQuestion[];
  criteria: GrantPlaybookCriterion[];
  uploads: Array<{
    name: string;
    mandatory: boolean;
    evidenceQuote?: string | undefined;
    /** Immediate means the applicant can get it alone; long lead needs someone else. */
    leadTime: "immediate" | "long_lead";
    leadTimeNote: string;
    /** A portal-safe file name example with no spaces or special characters. */
    safeFileName: string;
  }>;
  steps: NoticeTask[];
  rules: GrantPlaybookRule[];
  constraints: GrantPlaybookConstraints;
  budgetRequired: boolean;
  noticeRead: boolean;
  /** Point-weighted word targets from the whole-document cap, when one is stated. */
  spaceBudget?: PlaybookSpaceBudget | undefined;
  /** Rubric criteria that matched no question, so the founder can check them by hand. */
  unmatchedCriteria?: string[] | undefined;
};

export type GrantPlaybookInput = {
  grantId: string;
  title: string;
  deadline?: string | null | undefined;
  today?: string | undefined;
  noticeText?: string | undefined;
  bom?: GrantRequirementBOM | null | undefined;
  section?: Pick<SectionRequirementReport, "prompts" | "criteria" | "documents"> | null | undefined;
  adminItems?: readonly GrantPlaybookAdminItem[] | null | undefined;
  /** Documents the funder's own page names, saved on the grant when admitted. */
  requiredDocuments?: readonly string[] | null | undefined;
};

export type GrantPlaybookFacts = {
  industry?: string | null | undefined;
  businessStory?: string | null | undefined;
  lifecycleStage?: string | null | undefined;
  employeeCount?: number | null | undefined;
  monthsInBusiness?: number | null | undefined;
  annualRevenue?: number | null | undefined;
  fundingGoal?: number | null | undefined;
  hasEin?: boolean | null | undefined;
  hasUei?: boolean | null | undefined;
  hasPriorFederalAward?: boolean | null | undefined;
  ownerAgeBand?: string | null | undefined;
  hasRequiredLicenses?: boolean | null | undefined;
  evidenceNames?: readonly string[] | null | undefined;
};

export type GrantPlaybookEvaluation = {
  blockers: string[];
  cautions: string[];
  missingUploads: string[];
};

const NON_FILE_ATTACHMENT =
  /^(?:EIN|SAM\.gov(?:\s+registration)?|UEI|DUNS|Unique Entity ID)(?:\s+(?:number|registration))?$/iu;

function uploadName(label: string): string {
  return label
    .replace(/^required (?:document|attachment|file):?\s*/iu, "")
    .replace(/^attach(?:ment)?:?\s*/iu, "")
    .replace(/\s+/gu, " ")
    .trim();
}

function quoteFor(text: string, match: RegExpMatchArray | null): string {
  const raw = (match?.[0] ?? "").replace(/\s+/gu, " ").trim();
  return raw.length > 300 ? `${raw.slice(0, 297)}...` : raw;
}

function parseMoney(value: string, unit?: string | undefined): number | null {
  const amount = Number(value.replace(/,/gu, ""));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const suffix = (unit ?? "").toLowerCase();
  if (suffix === "k" || suffix === "thousand") return amount * 1_000;
  if (suffix === "m" || suffix === "million") return amount * 1_000_000;
  return amount;
}

function splitActivities(value: string): string[] {
  return value
    .replace(/\band\b/giu, ",")
    .replace(/\bor\b/giu, ",")
    .split(/[,;]/u)
    .map((item) =>
      item
        .replace(/\*+|\([^)]*\)/gu, "")
        .replace(/\s+/gu, " ")
        .trim()
        .toLowerCase(),
    )
    .filter((item) => item.length >= 3 && item.length <= 80);
}

/** Read eligibility limits that a notice states in its own words. */
export function extractPlaybookConstraints(text: string): GrantPlaybookConstraints {
  const source = text.replace(/\s+/gu, " ");
  const constraints: GrantPlaybookConstraints = {};

  const activity =
    /(?:engaged in (?:an? )?eligible (?:business )?activit(?:y|ies)|eligible (?:business )?activities|eligible industries)[^.:\n]{0,80}?\(([^)]{8,300})\)/iu.exec(
      source,
    ) ??
    /(?:eligible (?:business )?activit(?:y|ies)|eligible industries)\s*(?:include|are|means|:)\s*([^.\n]{8,300})/iu.exec(
      source,
    );
  if (activity?.[1]) {
    const activities = splitActivities(activity[1]);
    if (activities.length >= 2) {
      constraints.eligibleActivities = {
        activities,
        evidenceQuote: quoteFor(source, activity),
      };
    }
  }

  const investment =
    /(?:expend|invest|investment|spend)[^.$]{0,80}\$\s*([\d,]+(?:\.\d+)?)\s*(million|m|thousand|k)?/iu.exec(
      source,
    ) ??
    /minimum of\s*\$\s*([\d,]+(?:\.\d+)?)\s*(million|m|thousand|k)?[^.]{0,80}(?:real property|capital investment|improvement)/iu.exec(
      source,
    );
  if (investment?.[1]) {
    const amount = parseMoney(investment[1], investment[2]);
    if (amount !== null && amount >= 10_000) {
      constraints.minInvestment = { amount, evidenceQuote: quoteFor(source, investment) };
    }
  }

  const jobs =
    /(?:create|creating)[^.]{0,80}?(?:minimum of|at least)\s*(\d+)[^.]{0,90}?jobs/iu.exec(source) ??
    /(?:create|creating)[^.]{0,80}?(\d+)[^.]{0,80}?(?:new\s+)?(?:permanent\s+)?(?:full[- ]time\s+)?(?:equivalent\s+)?jobs/iu.exec(
      source,
    ) ??
    /(?:minimum of|at least)\s*(\d+)[^.]{0,80}?new\s+(?:permanent\s+)?(?:full[- ]time\s+)?(?:equivalent\s+)?jobs/iu.exec(
      source,
    );
  if (jobs?.[1]) {
    const count = Number(jobs[1]);
    if (Number.isFinite(count) && count >= 1 && count <= 10_000) {
      constraints.minJobs = { jobs: count, evidenceQuote: quoteFor(source, jobs) };
    }
  }

  const revenue =
    /(?:annual\s+|gross\s+)?revenue[^.]{0,50}?\$\s*([\d.,]+)\s*(million|m|thousand|k)?[^.]{0,25}?(?:or less|or under|maximum|max)/iu.exec(
      source,
    ) ??
    /\$\s*([\d.,]+)\s*(million|m|thousand|k)?\s*(?:or less|or under)\s*(?:in\s+)?(?:annual\s+)?revenue/iu.exec(
      source,
    );
  if (revenue?.[1]) {
    const amount = parseMoney(revenue[1], revenue[2]);
    if (amount !== null && amount >= 1_000) {
      constraints.maxRevenue = { amount, evidenceQuote: quoteFor(source, revenue) };
    }
  }

  const age =
    /(?:age\s+(\d{2})|(\d{2})\s*(?:years?\s+)?(?:of age\s+)?)\s*(?:or older|and older|or over)/iu.exec(
      source,
    );
  if (age?.[1] ?? age?.[2]) {
    const years = Number(age[1] ?? age[2]);
    if (Number.isFinite(years) && years >= 13 && years <= 30) {
      constraints.minAge = { age: years, evidenceQuote: quoteFor(source, age) };
    }
  }

  const existing =
    /\b(?:existing business only|must be (?:an? )?existing business|already operating|currently operating|operating business only|not (?:for|open to) (?:startups?|pre-launch|idea stage))\b/iu.exec(
      source,
    );
  if (existing && !/\b(?:pre-launch|idea stage|planning stage)\b/iu.test(source)) {
    constraints.requiresExistingBusiness = { evidenceQuote: quoteFor(source, existing) };
  }

  const priorFederal =
    /\b(?:direct to phase ii|phase i award|prior federal (?:award|grant)|existing sbir|sbir phase i award|must have (?:completed|received) phase i)\b/iu.exec(
      source,
    );
  if (priorFederal) {
    constraints.requiresPriorFederalAward = { evidenceQuote: quoteFor(source, priorFederal) };
  }

  const ein =
    /\b(?:employer identification number|EIN)\b[^.]{0,60}\b(?:required|needed|must|provide|submit)\b/iu.exec(
      source,
    ) ??
    /\b(?:provide|submit|include|need|requires?)\b[^.]{0,40}\b(?:an?\s+)?(?:EIN|employer identification number)\b/iu.exec(
      source,
    );
  if (ein) constraints.requiresEin = { evidenceQuote: quoteFor(source, ein) };

  const uei =
    /\b(?:unique entity id|UEI|SAM\.gov registration)\b[^.]{0,70}\b(?:required|needed|must|active|register)\b/iu.exec(
      source,
    );
  if (uei) constraints.requiresUei = { evidenceQuote: quoteFor(source, uei) };

  const noCostShare =
    /\bno\s+(?:cash\s+)?(?:cost[- ]?share|matching(?: funds)?|match)\b|\b(?:cost[- ]?share|matching funds|match)\b[^.]{0,25}\b(?:is|are)?\s*(?:not|isn't|aren't)\s+(?:required|needed)\b/iu.test(
      source,
    );
  const costShare =
    /(?:(\d{1,3})\s*%\s*(?:cash\s+)?(?:cost[- ]?share|match)|(?:cost[- ]?share|matching funds|match)(?: requirement| required)?)/iu.exec(
      source,
    );
  if (costShare && !noCostShare) {
    const percentage = costShare[1] ? Number(costShare[1]) : undefined;
    constraints.costShare = {
      required: true,
      ...(percentage !== undefined && Number.isFinite(percentage) ? { percentage } : {}),
      evidenceQuote: quoteFor(source, costShare),
    };
  } else if (noCostShare) {
    constraints.costShare = { required: false, evidenceQuote: quoteFor(source, costShare) };
  }

  const checking = /\b(?:verified )?business checking account\b/iu.exec(source);
  if (checking) constraints.requiresCheckingAccount = { evidenceQuote: quoteFor(source, checking) };

  const unallowable = extractUnallowableCosts(source);
  if (unallowable) constraints.unallowableCosts = unallowable;
  const fileNaming = extractFileNamingRule(source);
  if (fileNaming) constraints.fileNaming = fileNaming;
  const characterCountMode = extractCharacterCountMode(source);
  if (characterCountMode !== "not_stated") constraints.characterCountMode = characterCountMode;
  const hardLimits = compactLimits(extractHardEligibilityLimits(source));
  if (hasHardLimits(hardLimits)) constraints.hardLimits = hardLimits;

  return constraints;
}

/** Wording that introduces a list of costs the money cannot pay for. */
const UNALLOWABLE_PATTERNS: readonly RegExp[] = [
  /\b(?:unallowable|ineligible|prohibited|disallowed|non[- ]?allowable)\s+(?:costs?|expenses?|uses?|items?|purchases?|activities)\b[^.]{0,60}?(?:include|includes|are|is|means|:)\s*([^.]{4,300})/iu,
  /\b(?:funds?|money|grant|award|proceeds|this money|these funds?)\b[^.]{0,70}?\b(?:may not|cannot|can not|can't|will not|won't|must not|shall not|is not|are not)\s+(?:be\s+)?(?:used|spent|expended|applied|budgeted|paid|pay|cover|reimburse(?:d)?)(?:\s+(?:for|on|toward|to pay for|to cover))?\s*:?\s+([^.]{4,300})/iu,
  /\b(?:may not|cannot|can not|will not|must not|shall not)\s+(?:be\s+)?(?:used|spent|expended|applied)\s+(?:for|on|toward|to pay for|to cover)\s*:?\s+([^.]{4,300})/iu,
];

function tidyCostItem(value: string): string {
  const item = value
    .replace(/^(?:[-–—•]\s*)+/u, "")
    .replace(/^(?:\(?[a-z0-9]{1,2}[).:]\s*)+/iu, "")
    .replace(
      /^(?:any|the|a|an|such as|including|including but not limited to|for example)\s+/iu,
      "",
    )
    .replace(/^(?:or|and)\s+/iu, "")
    .replace(/^for\s*:\s*/iu, "")
    .replace(/^(?:[-–—•]\s*)+/u, "")
    .replace(/[.:;]+$/u, "")
    .trim();
  if (!item) return "";
  if (/^[A-Z]{2,}/u.test(item)) return item;
  return item.charAt(0).toLowerCase() + item.slice(1);
}

function splitCostItems(phrase: string): string[] {
  const cleaned = phrase
    .replace(/\bwithout (?:prior )?[^.]+$/iu, "")
    .replace(/\bunless [^.]+$/iu, "")
    .replace(/\bunder this (?:grant|program|award)\b/iu, "")
    .trim();
  const items = cleaned
    .split(/\s*(?:,|;|\bor\b|\band\b)\s*/iu)
    .map(tidyCostItem)
    .filter((item) => item.length >= 2 && item.length <= 80 && /[a-z]{2}/iu.test(item));
  return [...new Set(items.map((item) => item.toLowerCase()))]
    .map((lower) => items.find((item) => item.toLowerCase() === lower)!)
    .slice(0, 12);
}

/**
 * Read the notice's own list of costs the money cannot pay for. Only an
 * explicit sentence about the money or an "unallowable costs" list counts, so
 * a general program scope line never becomes a budget exclusion.
 */
export function extractUnallowableCosts(
  text: string,
): { items: string[]; evidenceQuote: string } | undefined {
  const source = text.replace(/\s+/gu, " ");
  for (const pattern of UNALLOWABLE_PATTERNS) {
    const match = pattern.exec(source);
    if (!match?.[1]) continue;
    const items = splitCostItems(match[1]);
    if (!items.length) continue;
    return { items, evidenceQuote: quoteFor(source, match) };
  }
  return undefined;
}

/** The notice's own file naming instruction, and a safe way to follow it. */
export function extractFileNamingRule(text: string):
  | {
      rule: string;
      allowed: string;
      evidenceQuote: string;
      separator: "_" | "-";
      example?: string | undefined;
    }
  | undefined {
  const source = text.replace(/\s+/gu, " ");
  const match =
    /\b(?:file naming(?: convention| rules?)?|naming convention|name (?:your|the|each|all) (?:files?|documents?|attachments?)|file names?|files?\s+(?:must|should|shall|need to|are to)\s+be\s+named|label (?:your|the) files?)\b[^.]{0,300}/iu.exec(
      source,
    );
  if (!match) return undefined;
  let sentence = quoteFor(source, match);
  // An example file name carries a dot before its extension. Keep that whole
  // token in the sentence so the example and its separator are not lost.
  const tail = source.slice((match.index ?? 0) + match[0].length);
  const extension = /^\.[A-Za-z0-9]{1,5}\b/u.exec(tail)?.[0];
  if (extension) sentence += extension;
  const noSpaces =
    /\b(?:no|without|do not use|don't use|avoid|never use)\s+spaces?\b|\bspaces? (?:are|is) not (?:allowed|permitted)\b/iu.test(
      sentence,
    );
  const noSpecial =
    /\b(?:no|without|avoid|never use)\s+(?:special characters?|punctuation|symbols?)\b/iu.test(
      sentence,
    );
  const example = /\b([A-Za-z0-9][A-Za-z0-9._-]{2,60}\.(?:pdf|docx?|xlsx?|txt))\b/iu.exec(
    sentence,
  )?.[1];
  const preferHyphen =
    (/\bhyphens?\b/iu.test(sentence) && !/\bunderscores?\b/iu.test(sentence)) ||
    (!!example && example.includes("-") && !example.includes("_"));
  const separator: "_" | "-" = preferHyphen ? "-" : "_";
  const asked = [noSpaces ? "no spaces" : "", noSpecial ? "no special characters" : ""]
    .filter(Boolean)
    .join(", ");
  const allowed = asked
    ? `Use only letters, numbers and ${preferHyphen ? "hyphens" : "underscores"} (${asked}).`
    : `Use only letters, numbers and ${preferHyphen ? "hyphens" : "underscores"}.`;
  return {
    rule: sentence,
    allowed,
    evidenceQuote: sentence,
    separator,
    ...(example ? { example } : {}),
  };
}

/** "Including spaces" is the usual portal rule; read the notice's own words. */
export function extractCharacterCountMode(
  text: string,
): "including_spaces" | "excluding_spaces" | "not_stated" {
  const source = text.replace(/\s+/gu, " ");
  if (
    /\b(?:excluding|exclude|not including|not include|does not include|do not include|without|not counting|don'?t count)\s+(?:all\s+)?spaces?\b|\bspaces? (?:are|is) (?:not included|not counted|excluded)\b/iu.test(
      source,
    )
  ) {
    return "excluding_spaces";
  }
  if (
    /\b(?:including|include|includes|counts?|counting)\s+(?:all\s+)?spaces?\b|\bspaces? (?:are|is) (?:included|counted)\b|\bspaces?\s+counts?\s+(?:toward|towards|in|against)\b|\bspaces?\s+(?:are|is)\s+counted\b/iu.test(
      source,
    )
  ) {
    return "including_spaces";
  }
  return "not_stated";
}

const LONG_LEAD_UPLOAD: readonly RegExp[] = [
  /\bletters? of (?:support|commitment|recommendation|intent|interest|agreement|authorization)\b/iu,
  /\b(?:memorandum of understanding|memoranda of understanding|MOUs?)\b/iu,
  /\b(?:vendor|supplier|contractor|equipment|fabricator)\s+(?:quotes?|estimates?|bids?|proposals?)\b/iu,
  /\b(?:quotes?|estimates?|bids?)\s+from\s+(?:a\s+|an\s+|the\s+|your\s+)?(?:vendor|supplier|contractor|landlord|lender|bank|manufacturer)\b/iu,
  /\b(?:lease(?: agreements?)?|subcontracts?|subcontract(?:or)? agreements?)\b/iu,
  /\b(?:written approval|cost estimates?|construction bids?|contractor bids?)\b/iu,
  /\b(?:certificates? of insurance|proof of insurance|insurance certificate)\b/iu,
  /\b(?:landlord|property owner|partner|municipality|city|county)\s+(?:letter|consent|approval|commitment)\b/iu,
  /\bsigned (?:agreement|contract|letter|commitment|quote)\b/iu,
];

/**
 * Separate the files the applicant can get alone from the ones that wait on
 * another person or company. Long-lead items go to the top of the task list.
 */
export function uploadLeadTime(name: string): {
  leadTime: "immediate" | "long_lead";
  note: string;
} {
  if (LONG_LEAD_UPLOAD.some((pattern) => pattern.test(name))) {
    return {
      leadTime: "long_lead",
      note: "Start this now. Another person or company must prepare it, so it can take days or weeks.",
    };
  }
  return {
    leadTime: "immediate",
    note: "You can download or prepare this yourself. Do it before you write.",
  };
}

/** A plain, portal-safe example name: letters, numbers and one separator only. */
export function safeUploadFileName(
  name: string,
  index = 0,
  separator: "_" | "-" = "_",
  prefix = "Attachment",
): string {
  return portalSafeFileName(name, index, separator, prefix, "pdf");
}

export { portalFileNaming, portalSafeFileName } from "./portal-file-names";

const CROSSWALK_STOP = new Set([
  "about",
  "also",
  "applicant",
  "applicants",
  "describe",
  "discuss",
  "explain",
  "from",
  "give",
  "have",
  "identify",
  "include",
  "into",
  "list",
  "outline",
  "provide",
  "share",
  "show",
  "state",
  "tell",
  "that",
  "their",
  "this",
  "what",
  "when",
  "where",
  "which",
  "will",
  "with",
  "your",
  "yours",
]);

function wordStem(word: string): string {
  let value = word;
  if (value.length > 4 && value.endsWith("ies")) value = `${value.slice(0, -3)}y`;
  else if (value.length > 4 && /(?:sses|xes|ches|shes)$/u.test(value)) value = value.slice(0, -2);
  else if (value.length > 3 && value.endsWith("s") && !value.endsWith("ss"))
    value = value.slice(0, -1);
  if (value.length > 5 && value.endsWith("ing")) value = value.slice(0, -3);
  else if (value.length > 4 && value.endsWith("ed")) value = value.slice(0, -2);
  if (value.length > 4 && value.endsWith("e")) value = value.slice(0, -1);
  return value;
}

function crosswalkTerms(value: string): string[] {
  const terms = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, " ")
    .split(" ")
    .filter((word) => word.length > 3 && !CROSSWALK_STOP.has(word))
    .map(wordStem)
    .filter((word) => word.length > 3);
  return [...new Set(terms)];
}

function stemMatch(left: string, right: string): boolean {
  if (left === right) return true;
  const [short, long] = left.length <= right.length ? [left, right] : [right, left];
  return short.length >= 5 && long.startsWith(short);
}

/**
 * Link each question to the rubric criteria that grade it. The link is made
 * only from shared words, so it stays a reading of the notice and never a
 * guess. A criterion that matches no question is returned so the founder can
 * check the rubric by hand.
 */
export function complianceCrosswalk(
  questions: readonly GrantPlaybookQuestion[],
  criteria: readonly GrantPlaybookCriterion[],
): { matched: GrantPlaybookMatchedCriterion[][]; unmatchedCriteria: string[] } {
  const questionTerms = questions.map((question) =>
    crosswalkTerms(`${question.question} ${question.evidenceQuote ?? ""}`),
  );
  const normalizedQuestions = questions.map((question) =>
    question.question.toLowerCase().replace(/[^a-z0-9]+/gu, ""),
  );
  const matched: GrantPlaybookMatchedCriterion[][] = questions.map(() => []);
  const used = new Set<number>();
  criteria.forEach((criterion, criterionIndex) => {
    const terms = crosswalkTerms(criterion.criterion);
    const normalizedCriterion = criterion.criterion.toLowerCase().replace(/[^a-z0-9]+/gu, "");
    if (!terms.length && normalizedCriterion.length < 8) return;
    let hit = false;
    questions.forEach((_, questionIndex) => {
      const shared = terms.filter((term) =>
        questionTerms[questionIndex]!.some((other) => stemMatch(term, other)),
      );
      const direct =
        normalizedCriterion.length >= 8 &&
        normalizedQuestions[questionIndex]!.includes(normalizedCriterion);
      if (!shared.length && !direct) return;
      matched[questionIndex]!.push({
        criterion: criterion.criterion,
        ...(criterion.weightPercent !== undefined
          ? { weightPercent: criterion.weightPercent }
          : {}),
      });
      hit = true;
    });
    if (hit) used.add(criterionIndex);
  });
  for (const list of matched) {
    list.sort((left, right) => (right.weightPercent ?? 0) - (left.weightPercent ?? 0));
  }
  return {
    matched,
    unmatchedCriteria: criteria
      .filter((_, index) => !used.has(index))
      .map((criterion) => criterion.criterion),
  };
}

/**
 * Split a whole-document word or page cap across the notice's questions by
 * rubric weight. A stated section limit stays a hard cap, and the shares never
 * add up past the whole limit. Without a stated whole cap, no budget is made:
 * AutoGrant does not invent one.
 */
export function allocatePlaybookSpaceBudget(input: {
  questions: readonly GrantPlaybookQuestion[];
  criteria: readonly GrantPlaybookCriterion[];
  formatting?: { wordCountLimit?: number | undefined; pageLimit?: number | undefined } | null;
}): PlaybookSpaceBudget | undefined {
  const questions = input.questions.filter((question) => question.question.trim());
  if (!questions.length) return undefined;
  const statedWords = input.formatting?.wordCountLimit;
  const pageLimit = input.formatting?.pageLimit;
  let totalWords: number;
  let basis: PlaybookSpaceBudget["basis"];
  if (typeof statedWords === "number" && Number.isFinite(statedWords) && statedWords > 0) {
    totalWords = Math.floor(statedWords);
    basis = "stated_words";
  } else if (typeof pageLimit === "number" && Number.isFinite(pageLimit) && pageLimit > 0) {
    totalWords = Math.floor(pageLimit * WORDS_PER_PAGE_ESTIMATE);
    basis = "estimated_from_pages";
  } else {
    return undefined;
  }
  const specs: SectionSpec[] = questions.map((question) => ({
    title: question.question.slice(0, 220),
    ...(question.maxWords ? { maxWords: question.maxWords } : {}),
    ...(question.maxCharacters ? { maxCharacters: question.maxCharacters } : {}),
    ...(question.maxPages ? { maxPages: question.maxPages } : {}),
  }));
  const weights: FunderCriterion[] = input.criteria
    .filter(
      (criterion) =>
        typeof criterion.weightPercent === "number" &&
        Number.isFinite(criterion.weightPercent) &&
        criterion.weightPercent > 0,
    )
    .map((criterion) => ({
      criterion: criterion.criterion,
      weightPercent: criterion.weightPercent,
    }));
  const titles = questions.map((question) => question.question.slice(0, 220));
  let publishedWeightPercent = 0;
  for (const criterion of input.criteria) {
    const weight = criterion.weightPercent;
    if (
      typeof weight === "number" &&
      Number.isFinite(weight) &&
      weight > 0 &&
      criterionSectionIndex(titles, criterion.criterion) >= 0
    ) {
      publishedWeightPercent += weight;
    }
  }
  const weightBasis: PlaybookSpaceBudget["weightBasis"] =
    publishedWeightPercent >= 99
      ? "rubric"
      : publishedWeightPercent > 0
        ? "rubric_partial"
        : "equal";
  const allocated = allocateSectionWords(
    specs,
    weights,
    totalWords,
    weights.length ? { minWords: 0 } : {},
  );
  const sections: PlaybookSpaceBudgetSection[] = allocated
    .map((section, index) => ({
      title: questions[index]!.question,
      targetWords: section.maxWords ?? 0,
      sharePercent: totalWords > 0 ? Math.round(((section.maxWords ?? 0) / totalWords) * 100) : 0,
      matchedCriteria: (questions[index]!.matchedCriteria ?? []).map((item) => item.criterion),
    }))
    .filter((section) => section.targetWords > 0);
  if (!sections.length) return undefined;
  return {
    basis,
    weightBasis,
    publishedWeightPercent: Math.min(100, Math.round(publishedWeightPercent)),
    totalWords,
    ...(basis === "estimated_from_pages" && typeof pageLimit === "number"
      ? { pageLimit, wordsPerPage: WORDS_PER_PAGE_ESTIMATE }
      : {}),
    sections,
  };
}

function buildRequirementsBOM(input: GrantPlaybookInput): GrantRequirementBOM {
  if (input.bom) {
    return {
      ...input.bom,
      ...(input.adminItems && !input.bom.administrativeRequirements
        ? {
            administrativeRequirements: input.adminItems.map((item) => ({
              id: item.id,
              category: item.category,
              label: item.label,
              requirement: item.requirement,
              evidenceQuote: item.evidenceQuote,
              ...(item.offset !== undefined ? { offset: item.offset } : {}),
              ...(item.sourceUrl ? { sourceUrl: item.sourceUrl } : {}),
            })),
          }
        : {}),
    };
  }
  const documents = input.section?.documents ?? [];
  const adminItems = input.adminItems ?? [];
  return {
    grantId: input.grantId,
    grantTitle: input.title,
    extractedPrompts: [...(input.section?.prompts ?? [])],
    rubricCriteria: [...(input.section?.criteria ?? [])],
    formatting: { submissionMedium: "not_stated" },
    aiDraftableDocuments: documents.map((document) => ({
      documentType: document.documentType,
      requiredHeadings: [...document.requiredHeadings],
      ...(document.wordLimitsPerSection
        ? { wordLimitsPerSection: document.wordLimitsPerSection }
        : {}),
      ...(document.pageLimitsPerSection
        ? { pageLimitsPerSection: document.pageLimitsPerSection }
        : {}),
      ...(document.fileFormats ? { fileFormats: document.fileFormats } : {}),
      ...(document.evidenceQuote ? { evidenceQuote: document.evidenceQuote } : {}),
      ...(document.sourceUrl ? { sourceUrl: document.sourceUrl } : {}),
    })),
    userRequiredEvidence: [],
    administrativeRequirements: [...adminItems],
  };
}

function uniqueRules(
  items: readonly GrantPlaybookAdminItem[],
  questions: readonly GrantPlaybookQuestion[],
): GrantPlaybookRule[] {
  const seen = new Set<string>();
  const seenDeadlineDates = new Set<string>();
  const rules: GrantPlaybookRule[] = [];
  const normalize = (value: string) => value.toLowerCase().replace(/\s+/gu, " ").trim();
  const promptQuestions = questions.map((item) => normalize(item.question));
  const deadlineDates = (value: string) =>
    [
      ...value.matchAll(
        /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/giu,
      ),
    ].map((match) => `${match[1]!.toLowerCase()} ${Number(match[2])} ${match[3]}`);
  for (const item of items) {
    const requirement = normalize(item.requirement);
    const quote = normalize(item.evidenceQuote ?? "");
    if (item.category === "length") {
      if (requirement.includes("form question:") || quote.includes("form question:")) continue;
      if (
        promptQuestions.some(
          (question) =>
            question.length > 10 &&
            (question.includes(requirement) || requirement.includes(question)),
        )
      ) {
        continue;
      }
    }
    if (item.category === "deadline") {
      if (/\bnot a deadline\b/iu.test(item.requirement)) continue;
      const dates = deadlineDates(item.requirement);
      if (dates.some((date) => seenDeadlineDates.has(date))) continue;
      for (const date of dates) seenDeadlineDates.add(date);
    }
    const key = `${item.category}:${normalize(item.label)}:${requirement}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rules.push({
      id: item.id,
      category: item.category,
      label: item.label,
      requirement: item.requirement,
      evidenceQuote: item.evidenceQuote,
    });
  }
  return rules;
}

export function buildGrantPlaybook(input: GrantPlaybookInput): GrantPlaybook {
  const bom = buildRequirementsBOM(input);
  const adminItems = bom.administrativeRequirements ?? [];
  const sourceText = [
    input.noticeText ?? "",
    ...(bom.extractedPrompts ?? []).map((item) => item.evidenceQuote ?? ""),
    ...(bom.administrativeRequirements ?? []).map((item) => item.evidenceQuote ?? ""),
  ]
    .filter(Boolean)
    .join("\n");
  const noticeRead = Boolean(
    input.noticeText?.trim() ||
    (bom.extractedPrompts?.length ?? 0) > 0 ||
    (bom.aiDraftableDocuments?.length ?? 0) > 0 ||
    adminItems.length > 0,
  );

  // Only what this notice names. A silent notice gets no invented documents.
  const documents = requiredDocumentsFromNotice(bom, "executive_summary", {
    verifiedOnly: true,
  });
  const questions: GrantPlaybookQuestion[] = (bom.extractedPrompts ?? [])
    .slice(0, 40)
    .map((item) => ({
      question:
        (item.question ?? "")
          .replace(/\s*\b\d[\d,]*\s*(?:words?|characters?)\s*(?:max(?:imum)?|limit)\s*$/iu, "")
          .trim() ||
        item.question ||
        "",
      ...(item.maxWords ? { maxWords: item.maxWords } : {}),
      ...(item.maxCharacters ? { maxCharacters: item.maxCharacters } : {}),
      ...(item.maxPages ? { maxPages: item.maxPages } : {}),
      ...(item.evidenceQuote ? { evidenceQuote: item.evidenceQuote } : {}),
      ...(item.sourceUrl ? { sourceUrl: item.sourceUrl } : {}),
      ...(item.userProvided === true ? { userProvided: true } : {}),
    }));
  const criteria: GrantPlaybookCriterion[] = (bom.rubricCriteria ?? []).slice(0, 30).map((item) => {
    const reviewerInstructions =
      criterionReviewerInstructions(item.criterion, item.evidenceQuote) ??
      reviewerInstructionsNear(item.criterion, input.noticeText ?? "");
    return {
      criterion: item.criterion,
      ...(item.weightPercent !== undefined ? { weightPercent: item.weightPercent } : {}),
      ...(item.evidenceQuote ? { evidenceQuote: item.evidenceQuote } : {}),
      ...(item.sourceUrl ? { sourceUrl: item.sourceUrl } : {}),
      ...(reviewerInstructions ? { reviewerInstructions } : {}),
    };
  });
  const crosswalk = complianceCrosswalk(questions, criteria);
  questions.forEach((question, index) => {
    const matches = crosswalk.matched[index] ?? [];
    if (matches.length) question.matchedCriteria = matches;
  });
  const spaceBudget = allocatePlaybookSpaceBudget({
    questions,
    criteria,
    formatting: bom.formatting,
  });
  for (const section of spaceBudget?.sections ?? []) {
    const question = questions.find((item) => item.question === section.title);
    if (!question) continue;
    question.targetWords = section.targetWords;
    question.targetSharePercent = section.sharePercent;
  }

  const constraints = extractPlaybookConstraints(sourceText);
  const { separator: fileSeparator, prefix: filePrefix } = portalFileNaming(constraints.fileNaming);
  const uploads: GrantPlaybook["uploads"] = [];
  const seenUploads = new Set<string>();
  const addUpload = (nameValue: string, mandatory: boolean, evidenceQuote?: string) => {
    const name = uploadName(nameValue);
    if (!name || NON_FILE_ATTACHMENT.test(name)) return;
    const key = grantDocumentUploadKey(name);
    if (!key || seenUploads.has(key)) return;
    seenUploads.add(key);
    const lead = uploadLeadTime(name);
    uploads.push({
      name,
      mandatory,
      ...(evidenceQuote ? { evidenceQuote } : {}),
      leadTime: lead.leadTime,
      leadTimeNote: lead.note,
      safeFileName: safeUploadFileName(name, uploads.length, fileSeparator, filePrefix),
    });
  };
  for (const item of bom.userRequiredEvidence ?? []) {
    addUpload(item.name, item.isMandatory, item.evidenceQuote);
  }
  for (const item of adminItems) {
    if (item.category !== "attachment") continue;
    addUpload(item.label, true, item.evidenceQuote);
  }
  for (const item of input.requiredDocuments ?? []) {
    const name = grantDocumentLabel(String(item ?? ""));
    if (name) addUpload(name, true);
  }

  const wordLimits: Record<string, number> = {};
  const pageLimits: Record<string, number> = {};
  for (const document of documents) {
    Object.assign(wordLimits, document.wordLimits);
    Object.assign(pageLimits, document.pageLimits);
  }
  const budgetRequired =
    adminItems.some((item) => item.category === "budget") ||
    documents.some((document) => document.type === "budget_justification");
  const steps = buildNoticeTasks({
    ...(input.deadline ? { deadline: input.deadline } : {}),
    ...(input.today ? { today: input.today } : {}),
    ...(input.noticeText ? { noticeText: input.noticeText } : {}),
    ...(constraints.costShare?.required === true ? { costShare: true } : {}),
    ...(constraints.costShare?.required === false ? { costShare: false } : {}),
    documents: documents.map((document) => ({
      label: document.noticeTitle || document.label,
    })),
    evidence: uploads.map((upload) => ({
      name: upload.name,
      mandatory: upload.mandatory,
      leadTime: upload.leadTime,
    })),
    wordLimits,
    pageLimits,
    budgetRequired,
  });

  return {
    grantId: input.grantId,
    title: input.title,
    ...(input.deadline ? { deadline: input.deadline } : {}),
    documents,
    questions,
    criteria,
    uploads,
    steps,
    rules: uniqueRules(adminItems, questions),
    constraints,
    budgetRequired,
    noticeRead,
    ...(spaceBudget ? { spaceBudget } : {}),
    ...(crosswalk.unmatchedCriteria.length
      ? { unmatchedCriteria: crosswalk.unmatchedCriteria }
      : {}),
  };
}

const SIGNIFICANT_WORD = /\b[a-z][a-z0-9-]{3,}\b/giu;
const ACTIVITY_STOP = new Set([
  "and",
  "the",
  "for",
  "with",
  "that",
  "this",
  "from",
  "other",
  "services",
  "service",
  "business",
  "businesses",
  "industry",
  "industries",
  "sector",
  "related",
]);

function activityMatches(activity: string, haystack: string): boolean {
  const words = (activity.match(SIGNIFICANT_WORD) ?? [])
    .map((word) => word.toLowerCase())
    .filter((word) => !ACTIVITY_STOP.has(word));
  if (!words.length) return true;
  return words.some((word) => {
    const stem = word.length > 5 ? word.replace(/(?:ing|ed|s)$/u, "") : word;
    return haystack.includes(word) || (stem.length >= 4 && haystack.includes(stem));
  });
}

function evidenceContains(evidenceNames: readonly string[], uploadNameValue: string): boolean {
  const normalized = evidenceNames
    .join(" ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, " ");
  const compact = normalized.replace(/\s+/gu, "");
  const words = (uploadNameValue.toLowerCase().match(/[a-z0-9]+/gu) ?? []).filter(
    (word) => !["the", "and", "for", "form", "your", "copy"].includes(word),
  );
  if (!words.length) return true;
  const joined = words.join("");
  if (joined && compact.includes(joined)) return true;
  return words.every((word) => normalized.includes(word) || compact.includes(word));
}

/**
 * Apply one grant's own rules and file list to one applicant's saved facts.
 * Only rules stated by the notice can block. Missing files or unknown facts
 * become cautions so the applicant can confirm them before writing.
 */
export function evaluateGrantPlaybook(
  playbook: GrantPlaybook,
  facts: GrantPlaybookFacts,
): GrantPlaybookEvaluation {
  const blockers: string[] = [];
  const cautions: string[] = [];
  const missingUploads: string[] = [];
  const push = (list: string[], value: string) => {
    if (value && !list.includes(value)) list.push(value);
  };
  const c = playbook.constraints;
  const industry = (facts.industry ?? "").trim();
  const story = (facts.businessStory ?? "").trim();
  const profileText = `${industry} ${story}`.toLowerCase();
  const stage = (facts.lifecycleStage ?? "").toLowerCase();
  const preLaunch = /pre-launch|idea|concept|planning|not registered|startup/u.test(stage);

  if (c.eligibleActivities?.activities.length && (industry || story)) {
    const fits = c.eligibleActivities.activities.some((activity) =>
      activityMatches(activity, profileText),
    );
    if (!fits) {
      push(
        blockers,
        `This grant is for these activities: ${c.eligibleActivities.activities.join(", ")}. Your business industry is ${industry || "not stated"}.`,
      );
    }
  }
  if (c.minInvestment) {
    const amount = c.minInvestment.amount;
    if (facts.fundingGoal !== null && facts.fundingGoal !== undefined && facts.fundingGoal > 0) {
      if (facts.fundingGoal < amount) {
        push(
          blockers,
          `This grant requires at least $${amount.toLocaleString("en-US")} in project investment. Your funding goal is $${facts.fundingGoal.toLocaleString("en-US")}.`,
        );
      }
    } else {
      push(
        cautions,
        `This grant requires at least $${amount.toLocaleString("en-US")} in project investment. Confirm your project meets it.`,
      );
    }
  }
  if (c.minJobs && preLaunch) {
    push(
      cautions,
      `This grant requires creating at least ${c.minJobs.jobs} new job${c.minJobs.jobs === 1 ? "" : "s"}. Your profile is pre-launch.`,
    );
  }
  if (
    c.maxRevenue &&
    facts.annualRevenue !== null &&
    facts.annualRevenue !== undefined &&
    facts.annualRevenue > c.maxRevenue.amount
  ) {
    push(
      blockers,
      `This grant limits annual revenue to $${c.maxRevenue.amount.toLocaleString("en-US")}. Your saved annual revenue is $${facts.annualRevenue.toLocaleString("en-US")}.`,
    );
  }
  if (c.requiresExistingBusiness && preLaunch) {
    push(
      blockers,
      "This grant requires an existing operating business. Your profile is pre-launch.",
    );
  }
  if (c.requiresPriorFederalAward) {
    if (facts.hasPriorFederalAward === false) {
      push(
        blockers,
        "This grant requires a prior federal award. Your profile says you do not have one.",
      );
    } else if (facts.hasPriorFederalAward !== true) {
      push(
        cautions,
        "This grant requires a prior federal award. Add proof of your Phase I award to your Vault before you write.",
      );
    }
  }
  if (c.requiresEin) {
    if (facts.hasEin === false)
      push(blockers, "This grant requires an EIN. Your profile says you do not have one.");
    else if (facts.hasEin !== true)
      push(cautions, "This grant requires an EIN. Add it to your profile or Vault.");
  }
  if (c.requiresUei) {
    if (facts.hasUei === false)
      push(blockers, "This grant requires an active UEI. Your profile says you do not have one.");
    else if (facts.hasUei !== true)
      push(cautions, "This grant requires an active UEI. Confirm your SAM.gov registration.");
  }
  if (c.minAge && c.minAge.age > 18) {
    push(
      cautions,
      `This grant requires applicants to be age ${c.minAge.age} or older. Confirm you meet it.`,
    );
  }
  const hard = c.hardLimits;
  if (hard) {
    const findings = evaluateHardLimits(
      hard,
      {
        annualRevenue: facts.annualRevenue,
        employeeCount: facts.employeeCount,
        ownerAgeBand: facts.ownerAgeBand,
        monthsInBusiness: facts.monthsInBusiness,
        hasRequiredLicenses: facts.hasRequiredLicenses,
        lifecycleStage: preLaunch ? "pre-launch" : facts.lifecycleStage,
        industryText: industry || story ? `${industry} ${story}` : "",
      },
      { subject: "This grant" },
    );
    for (const finding of findings) {
      if (finding.code === "revenue_cap" && c.maxRevenue) continue;
      if (finding.code === "age_min" && c.minAge) continue;
      if (finding.code === "eligible_industry" && c.eligibleActivities) continue;
      if (finding.severity === "block") push(blockers, finding.message);
      else push(cautions, `${finding.message} Confirm you meet it.`);
    }
  }
  if (c.costShare?.required) {
    push(
      cautions,
      c.costShare.percentage
        ? `Cost share required: ${c.costShare.percentage}% match from the notice.`
        : "Cost share is required by the notice. Confirm the match before you write.",
    );
  }
  if (c.requiresCheckingAccount) {
    const hasChecking = evidenceContains(facts.evidenceNames ?? [], "business checking account");
    if (!hasChecking) {
      push(
        cautions,
        "The notice names a verified business checking account. Have the proof ready for the funder.",
      );
    }
  }
  for (const upload of playbook.uploads) {
    if (!upload.mandatory) continue;
    if (evidenceContains(facts.evidenceNames ?? [], upload.name)) continue;
    missingUploads.push(upload.name);
    push(cautions, `Funder asks for ${upload.name}. Add it to your Vault before you draft.`);
  }
  return { blockers, cautions, missingUploads };
}
