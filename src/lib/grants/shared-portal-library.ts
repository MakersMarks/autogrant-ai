/**
 * Grant questions the owner read behind a portal login and shared with every
 * signed-in user.
 *
 * Only written-answer field labels, their help text, and scoring criteria are
 * copied. The page text, the applicant's answers, login details and account
 * data never enter this library. Each item keeps `userProvided: true`, so the
 * dossier stays partial and the app never calls these items publicly verified.
 *
 * This module is pure so the filters and file shape can be tested without a
 * browser, storage or a network call.
 */

import { z } from "zod";
import {
  pageSnapshotFieldQuestions,
  pageSnapshotQuestions,
  type PageSnapshot,
} from "@/lib/grants/page-snapshot";
import { portalHost } from "@/lib/grants/portal-browser";
import type { PortalCriterion, PortalQuestion, PortalQuestionParse } from "@/lib/grants/portal-questions";

export const SHARED_PORTAL_LIBRARY_VERSION = 1 as const;
export const SHARED_PORTAL_PROMPT_LIMIT = 60;
export const SHARED_PORTAL_CRITERION_LIMIT = 40;
export const SHARED_PORTAL_SOURCE_LIMIT = 20;

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/iu;
const URL = /\b(?:https?:\/\/|www\.)\S+/iu;
const SSN_OR_EIN = /\b\d{3}-\d{2}-\d{4}\b|\b\d{2}-\d{7}\b/u;
const PHONE = /(?:^|[^\d])(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}(?:[^\d]|$)/u;
const LONG_ID = /\b\d{8,}\b/u;
const ACCOUNT_TEXT =
  /\b(?:welcome back|signed in as|your account|account settings|account number|application (?:id|number|reference)|confirmation (?:id|number|code)|reference (?:id|number)|draft application|my applications|sign out|log out|password|one-time code|verification code)\b/iu;

const sharedPromptSchema = z
  .object({
    question: z.string().trim().min(1).max(2000),
    evidenceQuote: z.string().trim().min(5).max(1000),
    maxWords: z.number().int().positive().optional(),
    maxCharacters: z.number().int().positive().optional(),
    maxPages: z.number().int().positive().optional(),
    userProvided: z.literal(true).optional(),
  })
  .transform((item): PortalQuestion => ({
    question: item.question,
    evidenceQuote: item.evidenceQuote,
    ...(item.maxWords ? { maxWords: item.maxWords } : {}),
    ...(item.maxCharacters ? { maxCharacters: item.maxCharacters } : {}),
    ...(item.maxPages ? { maxPages: item.maxPages } : {}),
    userProvided: true,
  }));

const sharedCriterionSchema = z
  .object({
    criterion: z.string().trim().min(1).max(500),
    evidenceQuote: z.string().trim().min(5).max(1000),
    weightPercent: z.number().min(0).max(100).optional(),
    userProvided: z.literal(true).optional(),
  })
  .transform((item): PortalCriterion => ({
    criterion: item.criterion,
    evidenceQuote: item.evidenceQuote,
    ...(item.weightPercent !== undefined ? { weightPercent: item.weightPercent } : {}),
    userProvided: true,
  }));

const sharedSourceSchema = z.object({
  hostLabel: z.string().trim().min(1).max(120),
  readAt: z.string().trim().min(1).max(40),
});

const sharedPortalLibrarySchema = z.object({
  version: z.literal(SHARED_PORTAL_LIBRARY_VERSION),
  grantId: z.string().trim().min(1).max(200),
  grantTitle: z.string().trim().min(1).max(500),
  updatedAt: z.string().trim().min(1).max(40),
  sources: z.array(sharedSourceSchema).max(SHARED_PORTAL_SOURCE_LIMIT),
  prompts: z.array(sharedPromptSchema).max(SHARED_PORTAL_PROMPT_LIMIT),
  criteria: z.array(sharedCriterionSchema).max(SHARED_PORTAL_CRITERION_LIMIT),
});

export type SharedPortalLibrary = {
  version: typeof SHARED_PORTAL_LIBRARY_VERSION;
  grantId: string;
  grantTitle: string;
  updatedAt: string;
  sources: Array<{ hostLabel: string; readAt: string }>;
  prompts: PortalQuestion[];
  criteria: PortalCriterion[];
};

function normalizeKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/gu, "").slice(0, 240);
}

function clean(value: string): string {
  return value.replace(/\s+/gu, " ").trim();
}

function privateTermList(privateTerms: readonly string[] | undefined): string[] {
  const terms = new Set<string>();
  const add = (value: string) => {
    const term = value.trim().toLowerCase();
    if (term.length >= 4) terms.add(term);
  };
  for (const raw of privateTerms ?? []) {
    const value = raw.trim();
    if (!value) continue;
    add(value);
    const at = value.indexOf("@");
    if (at > 0) {
      add(value.slice(0, at));
      add(value.slice(at + 1));
    }
  }
  return [...terms];
}

/** True when text carries account data, a personal identifier or a login term. */
export function sharedPortalTextIsPrivate(
  value: string,
  privateTerms: readonly string[] = [],
): boolean {
  const text = clean(value);
  if (!text) return true;
  if (
    EMAIL.test(text) ||
    URL.test(text) ||
    SSN_OR_EIN.test(text) ||
    PHONE.test(text) ||
    LONG_ID.test(text) ||
    ACCOUNT_TEXT.test(text)
  ) {
    return true;
  }
  const lower = text.toLowerCase();
  const commonMailDomains = new Set([
    "gmail.com",
    "yahoo.com",
    "hotmail.com",
    "outlook.com",
    "icloud.com",
    "proton.me",
    "protonmail.com",
    "aol.com",
  ]);
  return privateTermList(privateTerms).some(
    (term) => !commonMailDomains.has(term) && lower.includes(term),
  );
}

function sanitizePrompt(
  prompt: PortalQuestion,
  privateTerms: readonly string[],
): PortalQuestion | null {
  const question = clean(prompt.question);
  const evidenceQuote = clean(prompt.evidenceQuote);
  if (question.length < 8 || question.length > 2000) return null;
  if (evidenceQuote.length < 5 || evidenceQuote.length > 1000) return null;
  if (
    sharedPortalTextIsPrivate(question, privateTerms) ||
    sharedPortalTextIsPrivate(evidenceQuote, privateTerms)
  ) {
    return null;
  }
  return {
    question,
    evidenceQuote,
    ...(prompt.maxWords ? { maxWords: prompt.maxWords } : {}),
    ...(prompt.maxCharacters ? { maxCharacters: prompt.maxCharacters } : {}),
    ...(prompt.maxPages ? { maxPages: prompt.maxPages } : {}),
    userProvided: true,
  };
}

function sanitizeCriterion(
  criterion: PortalCriterion,
  privateTerms: readonly string[],
): PortalCriterion | null {
  const name = clean(criterion.criterion);
  const evidenceQuote = clean(criterion.evidenceQuote);
  if (name.length < 3 || name.length > 500) return null;
  if (evidenceQuote.length < 5 || evidenceQuote.length > 1000) return null;
  if (
    sharedPortalTextIsPrivate(name, privateTerms) ||
    sharedPortalTextIsPrivate(evidenceQuote, privateTerms)
  ) {
    return null;
  }
  return {
    criterion: name,
    evidenceQuote,
    ...(criterion.weightPercent !== undefined ? { weightPercent: criterion.weightPercent } : {}),
    userProvided: true,
  };
}

/**
 * Pick only safe written-answer fields and scoring items from one portal page.
 * The full page text is not used for prompts, so an account header, an answer
 * already typed in the form, or a dashboard note cannot become shared data.
 */
export function sharedPortalItemsFromSnapshot(
  snapshot: PageSnapshot,
  privateTerms: readonly string[] = [],
): PortalQuestionParse {
  const prompts: PortalQuestion[] = [];
  const criteria: PortalCriterion[] = [];
  const seenPrompts = new Set<string>();
  const seenCriteria = new Set<string>();
  for (const prompt of pageSnapshotFieldQuestions(snapshot)) {
    const safe = sanitizePrompt(prompt, privateTerms);
    if (!safe) continue;
    const key = normalizeKey(safe.question);
    if (!key || seenPrompts.has(key) || prompts.length >= SHARED_PORTAL_PROMPT_LIMIT) continue;
    seenPrompts.add(key);
    prompts.push(safe);
  }
  for (const criterion of pageSnapshotQuestions(snapshot).criteria) {
    const safe = sanitizeCriterion(criterion, privateTerms);
    if (!safe) continue;
    const key = normalizeKey(safe.criterion);
    if (!key || seenCriteria.has(key) || criteria.length >= SHARED_PORTAL_CRITERION_LIMIT) continue;
    seenCriteria.add(key);
    criteria.push(safe);
  }
  return { prompts, criteria };
}

/** Build one shared library record from a portal snapshot. Null when nothing is safe to share. */
export function buildSharedPortalLibrary(input: {
  grantId: string;
  grantTitle: string;
  snapshot: PageSnapshot;
  privateTerms?: readonly string[];
  readAt?: string;
}): SharedPortalLibrary | null {
  const grantId = input.grantId.trim();
  const grantTitle = clean(input.grantTitle).slice(0, 500);
  if (!grantId || !grantTitle) return null;
  const parsed = sharedPortalItemsFromSnapshot(input.snapshot, input.privateTerms);
  if (!parsed.prompts.length && !parsed.criteria.length) return null;
  const readAt = input.readAt ?? new Date().toISOString();
  return {
    version: SHARED_PORTAL_LIBRARY_VERSION,
    grantId,
    grantTitle,
    updatedAt: readAt,
    sources: [{ hostLabel: portalHost(input.snapshot.url) || "portal", readAt }],
    prompts: parsed.prompts,
    criteria: parsed.criteria,
  };
}

/** Read one shared library file. Bad or unexpected rows are dropped, never trusted. */
export function parseSharedPortalLibrary(raw: string): SharedPortalLibrary | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = sharedPortalLibrarySchema.safeParse(data);
  if (!parsed.success) return null;
  const value = parsed.data;
  const prompts: PortalQuestion[] = [];
  const criteria: PortalCriterion[] = [];
  const seenPrompts = new Set<string>();
  const seenCriteria = new Set<string>();
  for (const prompt of value.prompts) {
    const safe = sanitizePrompt(prompt, []);
    const key = safe ? normalizeKey(safe.question) : "";
    if (!safe || !key || seenPrompts.has(key)) continue;
    seenPrompts.add(key);
    prompts.push(safe);
    if (prompts.length >= SHARED_PORTAL_PROMPT_LIMIT) break;
  }
  for (const criterion of value.criteria) {
    const safe = sanitizeCriterion(criterion, []);
    const key = safe ? normalizeKey(safe.criterion) : "";
    if (!safe || !key || seenCriteria.has(key)) continue;
    seenCriteria.add(key);
    criteria.push(safe);
    if (criteria.length >= SHARED_PORTAL_CRITERION_LIMIT) break;
  }
  if (!prompts.length && !criteria.length) return null;
  const sources: SharedPortalLibrary["sources"] = [];
  const seenSources = new Set<string>();
  for (const source of value.sources) {
    const key = `${source.hostLabel}|${source.readAt}`;
    if (seenSources.has(key)) continue;
    seenSources.add(key);
    sources.push(source);
    if (sources.length >= SHARED_PORTAL_SOURCE_LIMIT) break;
  }
  return {
    version: SHARED_PORTAL_LIBRARY_VERSION,
    grantId: value.grantId,
    grantTitle: value.grantTitle,
    updatedAt: value.updatedAt,
    sources,
    prompts,
    criteria,
  };
}

/** Add new items and sources to a shared library without duplicates. */
export function mergeSharedPortalLibrary(
  existing: SharedPortalLibrary | null,
  addition: SharedPortalLibrary,
): SharedPortalLibrary {
  const prompts = [...(existing?.prompts ?? [])];
  const criteria = [...(existing?.criteria ?? [])];
  const promptKeys = new Set(prompts.map((item) => normalizeKey(item.question)));
  const criterionKeys = new Set(criteria.map((item) => normalizeKey(item.criterion)));
  for (const prompt of addition.prompts) {
    const key = normalizeKey(prompt.question);
    if (!key || promptKeys.has(key) || prompts.length >= SHARED_PORTAL_PROMPT_LIMIT) continue;
    promptKeys.add(key);
    prompts.push(prompt);
  }
  for (const criterion of addition.criteria) {
    const key = normalizeKey(criterion.criterion);
    if (!key || criterionKeys.has(key) || criteria.length >= SHARED_PORTAL_CRITERION_LIMIT) continue;
    criterionKeys.add(key);
    criteria.push(criterion);
  }
  const sources: SharedPortalLibrary["sources"] = [];
  const sourceKeys = new Set<string>();
  for (const source of [...(existing?.sources ?? []), ...addition.sources]) {
    const key = `${source.hostLabel}|${source.readAt}`;
    if (sourceKeys.has(key)) continue;
    sourceKeys.add(key);
    sources.push(source);
    if (sources.length >= SHARED_PORTAL_SOURCE_LIMIT) break;
  }
  return {
    version: SHARED_PORTAL_LIBRARY_VERSION,
    grantId: addition.grantId,
    grantTitle: addition.grantTitle || existing?.grantTitle || "Grant",
    updatedAt: addition.updatedAt,
    sources,
    prompts,
    criteria,
  };
}

/** One plain note that names the shared library and keeps the items unverified. */
export function sharedPortalSourceNote(library: SharedPortalLibrary): string {
  const hosts = [...new Set(library.sources.map((source) => source.hostLabel).filter(Boolean))]
    .slice(0, 3)
    .join(", ");
  const where = hosts ? ` for ${hosts}` : "";
  return `Shared from AutoGrant's portal library${where}. AutoGrant's owner read these items in the funder portal. They were not checked against a public notice; confirm the wording and limits in the portal before you submit.`;
}

/** True when a saved checklist already says its portal items came from the shared library. */
export function hasSharedPortalSourceNote(notes: readonly string[] | undefined): boolean {
  return Boolean(notes?.some((note) => /shared from autogrant's portal library/iu.test(note)));
}
