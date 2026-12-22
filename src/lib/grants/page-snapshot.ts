/**
 * Read a copy of a page the applicant opened in their own signed-in browser.
 *
 * Some funder portals hide the application form behind a login or a paywall,
 * so a server fetch sees only the sign-in screen. The applicant can instead
 * click the AutoGrant browser reader on the page they already opened. The
 * reader copies the visible page text and its written-answer fields, never
 * cookies, passwords or hidden fields. AutoGrant reads the copy the same way
 * it reads pasted portal questions: the items stay marked `userProvided` and
 * the dossier stays partial until the applicant confirms them in the portal.
 */

import { isProfileOrChoiceField } from "@/lib/grants/application-form";
import {
  portalQuestionsFromText,
  type PortalQuestion,
  type PortalQuestionParse,
} from "@/lib/grants/portal-questions";
import { findLimitsInText } from "@/lib/grants/section-requirements";

export const PAGE_SNAPSHOT_MARKER = "AUTOGRANT-PAGE-SNAPSHOT-V1";
export const MAX_SNAPSHOT_CHARS = 80_000;

const MAX_TEXT = 30_000;
const MAX_FIELDS = 120;
const MAX_LABEL = 500;
const MAX_HELP = 300;

export type SnapshotField = {
  label: string;
  help: string;
  required: boolean;
  maxLength?: number;
  /** "short" marks a single-line input; only narrative labels become prompts. */
  kind?: "long" | "short";
};

export type PageSnapshot = {
  url: string;
  title: string;
  text: string;
  fields: SnapshotField[];
};

const PROFILE_LABEL =
  /^(?:name|full name|first name|last name|legal name|business name|company name|organization name|e-?mail|phone|telephone|mobile|website|url|address|city|state|zip|postal code|country|ein|tax id|password|username|signature|date|title|role|position|linkedin|instagram|twitter|facebook)\b/iu;

const UI_CONTROL_LABEL =
  /^(?:search|search the site|search this site|search grants?|filter(?: by)?|subscribe|newsletter|ask a question|type here|write here)\b/iu;

const SHORT_NARRATIVE_LABEL =
  /^(?:please\s+)?(?:describe|explain|tell|share|provide|list|outline|summari[sz]e|detail|how|what|why|who|when|where|which)\b|\?$/iu;

function clean(value: unknown, limit: number): string {
  return typeof value === "string" ? value.replace(/\r\n?/gu, "\n").trim().slice(0, limit) : "";
}

function normalizeKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "")
    .slice(0, 240);
}

/** True when pasted text is a page copy from the AutoGrant browser reader. */
export function isPageSnapshot(raw: string): boolean {
  return raw.trim().startsWith(PAGE_SNAPSHOT_MARKER);
}

/**
 * Parse one reader copy. Returns null for anything that is not a valid reader
 * copy with an http(s) address and some page content. Never throws.
 */
export function parsePageSnapshot(raw: string): PageSnapshot | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith(PAGE_SNAPSHOT_MARKER)) return null;
  let data: unknown;
  try {
    data = JSON.parse(trimmed.slice(PAGE_SNAPSHOT_MARKER.length).trim());
  } catch {
    return null;
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const record = data as Record<string, unknown>;
  const rawUrl = clean(record["url"], 2_000);
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const text = clean(record["text"], MAX_TEXT);
  const rawFields = Array.isArray(record["fields"]) ? record["fields"] : [];
  const fields: SnapshotField[] = [];
  for (const item of rawFields) {
    if (fields.length >= MAX_FIELDS) break;
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const field = item as Record<string, unknown>;
    const label = clean(field["label"], MAX_LABEL).replace(/[ \t]+/gu, " ");
    if (label.length < 3) continue;
    const length = Number(field["maxLength"]);
    const maxLength =
      Number.isFinite(length) && length > 0 && length <= 100_000 ? Math.floor(length) : undefined;
    const kind =
      field["kind"] === "short" ? "short" : field["kind"] === "long" ? "long" : undefined;
    fields.push({
      label,
      help: clean(field["help"], MAX_HELP).replace(/[ \t]+/gu, " "),
      required: field["required"] === true,
      ...(maxLength ? { maxLength } : {}),
      ...(kind ? { kind } : {}),
    });
  }
  if (!text.trim() && fields.length === 0) return null;
  return {
    url: url.toString(),
    title: clean(record["title"], 300),
    text,
    fields,
  };
}

function fieldPrompt(field: SnapshotField): PortalQuestion | null {
  const label = field.label
    .replace(/^(?:\*|required)\s*/iu, "")
    .replace(/\s*(?:\*|required)$/iu, "")
    .replace(/\s+/gu, " ")
    .trim();
  if (label.length < 8 || label.length > MAX_LABEL) return null;
  if (isProfileOrChoiceField(label) || PROFILE_LABEL.test(label) || UI_CONTROL_LABEL.test(label)) {
    return null;
  }
  if (field.kind === "short" && !SHORT_NARRATIVE_LABEL.test(label)) return null;
  const quote = `${label}${field.help ? ` (${field.help})` : ""}`.slice(0, 980);
  const limits = field.help ? findLimitsInText(field.help) : {};
  const maxCharacters = limits.maxCharacters ?? field.maxLength;
  return {
    question: label,
    evidenceQuote: quote,
    ...(maxCharacters ? { maxCharacters } : {}),
    ...(limits.maxWords ? { maxWords: limits.maxWords } : {}),
    ...(limits.maxPages ? { maxPages: limits.maxPages } : {}),
    userProvided: true,
  };
}

const LIMIT_LINE = /^\d[\d,]*\s*(?:words?|characters?|chars?|pages?)(?:\s|$)/iu;

/** Written-answer field labels only, in form order. Never reads page text. */
export function pageSnapshotFieldQuestions(snapshot: PageSnapshot): PortalQuestion[] {
  const prompts: PortalQuestion[] = [];
  const seen = new Set<string>();
  for (const field of snapshot.fields) {
    const prompt = fieldPrompt(field);
    if (!prompt) continue;
    const key = normalizeKey(prompt.question);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    prompts.push(prompt);
  }
  return prompts;
}

/**
 * Read written-answer questions and scoring items from a reader copy. Textarea
 * labels come first, in form order, then any other prompts found in the page
 * text, one visible line at a time. A limit printed on the next line stays
 * with its question. Profile fields and page controls are left out.
 */
export function pageSnapshotQuestions(snapshot: PageSnapshot): PortalQuestionParse {
  const prompts: PortalQuestion[] = [];
  const criteria: PortalQuestionParse["criteria"] = [];
  const seenPrompts = new Set<string>();
  const seenCriteria = new Set<string>();
  const addPrompt = (prompt: PortalQuestion) => {
    const key = normalizeKey(prompt.question);
    if (!key || seenPrompts.has(key)) return;
    seenPrompts.add(key);
    prompts.push(prompt);
  };
  const addCriterion = (criterion: PortalQuestionParse["criteria"][number]) => {
    const key = normalizeKey(criterion.criterion);
    if (!key || seenCriteria.has(key)) return;
    seenCriteria.add(key);
    criteria.push(criterion);
  };
  for (const prompt of pageSnapshotFieldQuestions(snapshot)) addPrompt(prompt);
  const lines = snapshot.text
    .split("\n")
    .map((line) => line.replace(/[ \t]+/gu, " ").trim())
    .filter((line) => line.length >= 4 && line.length <= 2_000);
  for (const [index, line] of lines.entries()) {
    const next = lines[index + 1] ?? "";
    const withLimit = LIMIT_LINE.test(next) ? `${line} (${next})` : line;
    const parsed = portalQuestionsFromText(withLimit);
    for (const prompt of parsed.prompts) addPrompt(prompt);
    for (const criterion of parsed.criteria) addCriterion(criterion);
  }
  return { prompts, criteria };
}

/** True when the copy still shows a sign-in screen and no application field. */
export function snapshotLooksSignedOut(snapshot: PageSnapshot): boolean {
  if (snapshot.fields.length > 0) return false;
  let path = "";
  try {
    path = new URL(snapshot.url).pathname;
  } catch {
    return false;
  }
  if (
    /\/(?:login|log-?in|signin|sign-?in|logon|user_sessions|oauth2?|authorize|auth)(?:[/.?]|$)/iu.test(
      path,
    )
  ) {
    return true;
  }
  return /\b(?:sign ?in|log ?in|welcome back|forgot (?:your )?password|create (?:an? |your )?account)\b/iu.test(
    snapshot.text,
  );
}

/** One plain note that says where the items came from and that they are unchecked. */
export function snapshotSourceNote(snapshot: PageSnapshot): string {
  return `Read from the applicant's own signed-in browser at ${snapshot.url}. These items were not checked against a public notice; confirm the wording in the portal before you submit.`;
}
