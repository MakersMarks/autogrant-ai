import type { GrantRequirementBOM } from "@/lib/ai/rfp-parser";
import {
  requiredDocumentsFromNotice,
  type RequiredDocument,
} from "@/lib/ai/document-standards";
import { buildNoticeTasks, type NoticeTask } from "@/lib/drafting/submission-tasks";
import type { AdminRequirement } from "./admin-requirements";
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
export type GrantPlaybookQuestion = {
  question: string;
  maxWords?: number | undefined;
  maxCharacters?: number | undefined;
  maxPages?: number | undefined;
  evidenceQuote?: string | undefined;
  sourceUrl?: string | undefined;
};

export type GrantPlaybookCriterion = {
  criterion: string;
  weightPercent?: number | undefined;
  evidenceQuote?: string | undefined;
  sourceUrl?: string | undefined;
};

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
  costShare?: { required: boolean; percentage?: number | undefined; evidenceQuote: string } | undefined;
  requiresCheckingAccount?: { evidenceQuote: string } | undefined;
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
  }>;
  steps: NoticeTask[];
  rules: GrantPlaybookRule[];
  constraints: GrantPlaybookConstraints;
  budgetRequired: boolean;
  noticeRead: boolean;
};

export type GrantPlaybookInput = {
  grantId: string;
  title: string;
  deadline?: string | null | undefined;
  today?: string | undefined;
  noticeText?: string | undefined;
  bom?: GrantRequirementBOM | null | undefined;
  section?:
    | Pick<SectionRequirementReport, "prompts" | "criteria" | "documents">
    | null
    | undefined;
  adminItems?: readonly GrantPlaybookAdminItem[] | null | undefined;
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
  evidenceNames?: readonly string[] | null | undefined;
};

export type GrantPlaybookEvaluation = {
  blockers: string[];
  cautions: string[];
  missingUploads: string[];
};

const NON_FILE_ATTACHMENT = /\b(?:EIN|SAM\.gov|UEI|DUNS|Unique Entity ID)\b/iu;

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
    /(?:create|creating)[^.]{0,80}?(?:minimum of|at least)\s*(\d+)[^.]{0,90}?jobs/iu.exec(
      source,
    ) ??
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
  const costShare = /(?:(\d{1,3})\s*%\s*(?:cash\s+)?(?:cost[- ]?share|match)|(?:cost[- ]?share|matching funds|match)(?: requirement| required)?)/iu.exec(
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

  return constraints;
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
  const questions: GrantPlaybookQuestion[] = (bom.extractedPrompts ?? []).slice(0, 40).map((item) => ({
    question: (item.question ?? "").replace(/\s*\b\d[\d,]*\s*(?:words?|characters?)\s*(?:max(?:imum)?|limit)\s*$/iu, "").trim() || item.question || "",
    ...(item.maxWords ? { maxWords: item.maxWords } : {}),
    ...(item.maxCharacters ? { maxCharacters: item.maxCharacters } : {}),
    ...(item.maxPages ? { maxPages: item.maxPages } : {}),
    ...(item.evidenceQuote ? { evidenceQuote: item.evidenceQuote } : {}),
    ...(item.sourceUrl ? { sourceUrl: item.sourceUrl } : {}),
  }));
  const criteria: GrantPlaybookCriterion[] = (bom.rubricCriteria ?? []).slice(0, 30).map((item) => ({
    criterion: item.criterion,
    ...(item.weightPercent !== undefined ? { weightPercent: item.weightPercent } : {}),
    ...(item.evidenceQuote ? { evidenceQuote: item.evidenceQuote } : {}),
    ...(item.sourceUrl ? { sourceUrl: item.sourceUrl } : {}),
  }));

  const uploads: GrantPlaybook["uploads"] = [];
  const seenUploads = new Set<string>();
  const addUpload = (nameValue: string, mandatory: boolean, evidenceQuote?: string) => {
    const name = uploadName(nameValue);
    if (!name || NON_FILE_ATTACHMENT.test(name)) return;
    const key = name
      .toLowerCase()
      .replace(/\breturns\b/gu, "return")
      .replace(/\bs\.?$/gu, "");
    if (seenUploads.has(key)) return;
    seenUploads.add(key);
    uploads.push({
      name,
      mandatory,
      ...(evidenceQuote ? { evidenceQuote } : {}),
    });
  };
  for (const item of bom.userRequiredEvidence ?? []) {
    addUpload(item.name, item.isMandatory, item.evidenceQuote);
  }
  for (const item of adminItems) {
    if (item.category !== "attachment") continue;
    addUpload(item.label, true, item.evidenceQuote);
  }

  const constraints = extractPlaybookConstraints(sourceText);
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
    evidence: uploads.map((upload) => ({ name: upload.name, mandatory: upload.mandatory })),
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
  const normalized = evidenceNames.join(" ").toLowerCase().replace(/[^a-z0-9]+/gu, " ");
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
    push(blockers, "This grant requires an existing operating business. Your profile is pre-launch.");
  }
  if (c.requiresPriorFederalAward) {
    if (facts.hasPriorFederalAward === false) {
      push(blockers, "This grant requires a prior federal award. Your profile says you do not have one.");
    } else if (facts.hasPriorFederalAward !== true) {
      push(
        cautions,
        "This grant requires a prior federal award. Add proof of your Phase I award to your Vault before you write.",
      );
    }
  }
  if (c.requiresEin) {
    if (facts.hasEin === false) push(blockers, "This grant requires an EIN. Your profile says you do not have one.");
    else if (facts.hasEin !== true) push(cautions, "This grant requires an EIN. Add it to your profile or Vault.");
  }
  if (c.requiresUei) {
    if (facts.hasUei === false) push(blockers, "This grant requires an active UEI. Your profile says you do not have one.");
    else if (facts.hasUei !== true) push(cautions, "This grant requires an active UEI. Confirm your SAM.gov registration.");
  }
  if (c.minAge && c.minAge.age > 18) {
    push(cautions, `This grant requires applicants to be age ${c.minAge.age} or older. Confirm you meet it.`);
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
