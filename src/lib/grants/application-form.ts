/**
 * Read the public application form of a grant.
 *
 * Many funders host the real application form on their own page or on a public
 * form service (Google Forms, Jotform, Wufoo, Zoho). The questions on that form
 * are the exact questions a founder must answer, so AutoGrant reads them from
 * the page markup instead of guessing them from the grant summary.
 *
 * Some portals hide the form behind an account or build it with JavaScript.
 * When AutoGrant can see that wall, it says so and names the portal. It never
 * invents questions for a form it could not open.
 *
 * This module is pure, so the rules run in tests and in the server reader.
 */

export type ApplicationFormGate = "public_form" | "login_required" | "js_only" | "no_form";

export type ApplicationFormQuestion = {
  /** The exact label the applicant reads on the form. */
  question: string;
  /** A written-answer prompt (textarea or a question that asks the applicant to write). */
  narrative: boolean;
  required: boolean;
};

export type ApplicationFormReading = {
  url: string;
  gate: ApplicationFormGate;
  /** Plain name of the portal that holds the form, when the host is known. */
  portal: string;
  questions: ApplicationFormQuestion[];
  /** Narrative questions only, in form order. These feed drafting and the interview. */
  prompts: string[];
};

/** The exact line prefix the grant extractor reads as one form question. */
export const FORM_QUESTION_PREFIX = "Form question:";
export const APPLICATION_FORM_HEADING = "Application form questions (copied from the form):";

const PORTAL_NAMES: ReadonlyArray<{ pattern: RegExp; name: string }> = [
  { pattern: /(?:^|\.)shophand\.com$/iu, name: "Shophand" },
  { pattern: /(?:^|\.)grantinterface\.com$/iu, name: "GrantInterface" },
  { pattern: /(?:^|\.)fluxx\.io$/iu, name: "Fluxx" },
  { pattern: /(?:^|\.)webportalapp\.com$/iu, name: "WebPortalApp" },
  { pattern: /(?:^|\.)amplifund\.com$/iu, name: "Amplifund (Euna Grants)" },
  { pattern: /(?:^|\.)younoodle\.com$/iu, name: "YouNoodle" },
  { pattern: /(?:^|\.)submittable\.com$/iu, name: "Submittable" },
  { pattern: /(?:^|\.)ifundwomen\.com$/iu, name: "IFundWomen" },
  { pattern: /(?:^|\.)smapply\.io$/iu, name: "SMApply" },
  { pattern: /(?:^|\.)foundant\.com$/iu, name: "Foundant" },
  { pattern: /(?:^|\.)catalyzerapp\.com$/iu, name: "Catalyzer" },
  { pattern: /(?:^|\.)accessgov\.com$/iu, name: "AccessGov" },
  { pattern: /(?:^|\.)alchemer\.com$/iu, name: "Alchemer" },
  { pattern: /(?:^|\.)seamlessdocs\.com$/iu, name: "SeamlessDocs" },
  { pattern: /(?:^|\.)civicplus\.com$/iu, name: "CivicPlus" },
  { pattern: /(?:^|\.)hub\.nashville\.gov$/iu, name: "hubNashville" },
  { pattern: /(?:^|\.)njeda\.com$/iu, name: "NJEDA" },
  { pattern: /(?:^|\.)business\.ca\.gov$/iu, name: "California STEP portal" },
];

/** Hosts that always open on a sign-in screen before showing any application. */
const ALWAYS_LOGIN_HOSTS: ReadonlyArray<RegExp> = [
  /^boost\.shophand\.com$/iu,
  /^tnarts\.fluxx\.io$/iu,
  /^accounts\.younoodle\.com$/iu,
];

function portalFor(url: string): string {
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^www\./u, "");
  } catch {
    return "";
  }
  const known = PORTAL_NAMES.find((item) => item.pattern.test(host));
  return known?.name ?? host;
}

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/giu, " ")
    .replace(/&amp;/giu, "&")
    .replace(/&lt;/giu, "<")
    .replace(/&gt;/giu, ">")
    .replace(/&quot;/giu, '"')
    .replace(/&#(?:39|x27|8217);/giu, "'")
    .replace(/&#(?:8211|8212);/giu, "-")
    .replace(/&#(\d+);/gu, (_match, code: string) =>
      String.fromCodePoint(Number.parseInt(code, 10)),
    );
}

function cleanText(value: string): string {
  return decodeEntities(value.replace(/<[^>]+>/gu, " "))
    .replace(/\s+/gu, " ")
    .trim();
}

function visibleText(html: string): string {
  return cleanText(
    html
      .replace(/<!--[\s\S]*?-->/gu, " ")
      .replace(/<(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?<\/\1>/giu, " "),
  );
}

function attributes(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const match of raw.matchAll(
    /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gu,
  )) {
    const key = (match[1] ?? "").toLowerCase();
    if (!key) continue;
    out[key] = match[2] ?? match[3] ?? match[4] ?? "";
  }
  return out;
}

function isLoginUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (ALWAYS_LOGIN_HOSTS.some((pattern) => pattern.test(host))) return true;
    return /\/(?:login|log-?in|signin|sign-?in|logon|user_sessions|oauth2?|authorize|auth)(?:[/.?]|$)/iu.test(
      parsed.pathname,
    );
  } catch {
    return false;
  }
}

function isLoginWall(html: string, url: string, text: string): boolean {
  if (isLoginUrl(url)) return true;
  const hasPassword = /<input\b[^>]*type\s*=\s*["']?password/iu.test(html);
  if (!hasPassword) return false;
  return /\b(?:log ?in|sign ?in|forgot (?:your )?password|create (?:an? |your )?account|welcome back)\b/iu.test(
    text,
  );
}

const SKIP_LABEL =
  /^(?:search|search products|search our site|search the site|subscribe|newsletter|sign ?in|log ?in|password|forgot password|first name|last name|full name|applicant name|contact name|email|email address|applicant email|contact email|phone|phone number|contact phone number|applicant phone|street address|address|property address|city|state|state \/ province|postal \/ zip code|zip code|country|name of business|organization name|business name|card number|expiration date|security code|cvv|captcha|do not fill.*|#+|title|website|instagram handle.*)$/iu;

const NARRATIVE_START =
  /^(?:please\s+)?(?:describe|explain|tell|provide|list|outline|discuss|detail|share|summari[sz]e|identify|how|what|why|who|when|where|which|in what way)\b/iu;

const NARRATIVE_SIGNAL = /\b(?:describe|explain|tell us|share|outline|summari[sz]e|estimate)\b/iu;

function isNarrativeLabel(text: string): boolean {
  if (NARRATIVE_START.test(text)) return true;
  if (/\?$/u.test(text)) return true;
  return text.length >= 40 && NARRATIVE_SIGNAL.test(text);
}

function trimLabel(value: string): string {
  return cleanText(value)
    .replace(/^(?:\*|required)\s*/iu, "")
    .replace(/\s*(?:\*|required)$/iu, "")
    .trim();
}

type HtmlControl = { tag: string; type: string; required: boolean };

function collectControls(html: string): Map<string, HtmlControl> {
  const controls = new Map<string, HtmlControl>();
  for (const match of html.matchAll(/<(textarea|input|select)\b([^>]*)>/giu)) {
    const tag = (match[1] ?? "").toLowerCase();
    const attrs = attributes(match[2] ?? "");
    const id = attrs["id"];
    if (!id) continue;
    const type = tag === "input" ? (attrs["type"] ?? "text").toLowerCase() : tag;
    if (["hidden", "submit", "button", "reset", "image"].includes(type)) continue;
    controls.set(id, {
      tag,
      type,
      required: /required/iu.test(match[2] ?? "") || attrs["aria-required"] === "true",
    });
  }
  return controls;
}

function extractHtmlQuestions(html: string): ApplicationFormQuestion[] {
  const controls = collectControls(html);
  if (controls.size === 0) return [];
  const questions: ApplicationFormQuestion[] = [];
  const seen = new Set<string>();
  for (const match of html.matchAll(/<label\b([^>]*)>([\s\S]*?)<\/label>/giu)) {
    const attrs = attributes(match[1] ?? "");
    const inner = match[2] ?? "";
    const text = trimLabel(inner);
    if (text.length < 3 || text.length > 500) continue;
    if (SKIP_LABEL.test(text)) continue;
    let control = attrs["for"] ? controls.get(attrs["for"]) : undefined;
    if (!control) {
      const nested = /<(textarea|input|select)\b([^>]*)>/iu.exec(inner);
      if (nested) {
        const tag = (nested[1] ?? "").toLowerCase();
        const nestedAttrs = attributes(nested[2] ?? "");
        const type = tag === "input" ? (nestedAttrs["type"] ?? "text").toLowerCase() : tag;
        if (["hidden", "submit", "button", "reset", "image"].includes(type)) continue;
        control = { tag, type, required: /required/iu.test(nested[2] ?? "") };
      }
    }
    // A label with no control is often a heading, not a field.
    if (!control) continue;
    const isChoice = ["radio", "checkbox", "select"].includes(control.type);
    const narrative = control.tag === "textarea" || (!isChoice && isNarrativeLabel(text));
    if (isChoice && !isNarrativeLabel(text)) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const required =
      control.required || /\*\s*$/u.test(cleanText(inner)) || /\brequired\s*$/iu.test(text);
    questions.push({ question: text, narrative, required });
  }
  return questions;
}

function jsonArrayAt(text: string, start: number): string | null {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === "[") depth += 1;
    if (char === "]") {
      depth -= 1;
      if (depth === 0) return text.slice(start, index + 1);
    }
  }
  return null;
}

/** Google Forms keeps every public question title in its load data object. */
function extractGoogleFormQuestions(html: string): ApplicationFormQuestion[] | null {
  const marker = html.indexOf("FB_PUBLIC_LOAD_DATA_");
  if (marker < 0) return null;
  const start = html.indexOf("[", marker);
  if (start < 0) return null;
  const raw = jsonArrayAt(html, start);
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(data)) return null;
  const form = data[1];
  if (!Array.isArray(form)) return null;
  const items = Array.isArray(form[1]) ? form[1] : form[2];
  if (!Array.isArray(items)) return null;
  const questions: ApplicationFormQuestion[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (!Array.isArray(item)) continue;
    const title = typeof item[1] === "string" ? trimLabel(item[1]) : "";
    if (!title || title.length > 500) continue;
    const type = typeof item[3] === "number" ? item[3] : -1;
    // 8 is a section header, 11/12 are image/video blocks, 14 is a page break.
    if ([8, 11, 12, 14].includes(type)) continue;
    if (SKIP_LABEL.test(title)) continue;
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    // Type 1 is a paragraph answer. A short text (0) can also ask for a
    // sentence; multiple choice, checkbox, dropdown and scale answers cannot.
    const narrative = type === 1 || (type === 0 && isNarrativeLabel(title));
    questions.push({ question: title, narrative, required: false });
  }
  return questions.length ? questions : null;
}

function looksLikeJavaScriptOnly(text: string, questions: ApplicationFormQuestion[]): boolean {
  if (questions.length > 0) return false;
  if (text.length > 1_200) return false;
  return /\b(?:please enable javascript|javascript is required|requires? javascript|enable javascript|loading)\b/iu.test(
    text,
  );
}

/** Read one fetched application page. Never invents a question. */
export function extractApplicationForm(html: string, url: string): ApplicationFormReading {
  const portal = portalFor(url);
  const text = visibleText(html);
  if (isLoginWall(html, url, text)) {
    return { url, gate: "login_required", portal, questions: [], prompts: [] };
  }
  const google = extractGoogleFormQuestions(html);
  if (google) {
    return {
      url,
      gate: "public_form",
      portal,
      questions: google,
      prompts: google.filter((item) => item.narrative).map((item) => item.question),
    };
  }
  const questions = extractHtmlQuestions(html);
  if (questions.length > 0) {
    return {
      url,
      gate: "public_form",
      portal,
      questions,
      prompts: questions.filter((item) => item.narrative).map((item) => item.question),
    };
  }
  if (looksLikeJavaScriptOnly(text, questions)) {
    return { url, gate: "js_only", portal, questions: [], prompts: [] };
  }
  return { url, gate: "no_form", portal, questions: [], prompts: [] };
}

/**
 * Lines the notice extractor reads as exact questions. The label prefix says
 * where the wording came from, so it is not treated as prose to summarize.
 */
export function applicationFormText(reading: ApplicationFormReading): string {
  if (reading.prompts.length === 0) return "";
  return [
    `${APPLICATION_FORM_HEADING} ${reading.url}`,
    ...reading.prompts.map((question) => `${FORM_QUESTION_PREFIX} ${question}`),
  ].join("\n");
}

/** One plain sentence for a form AutoGrant could not open. */
export function applicationFormNote(reading: ApplicationFormReading): string | null {
  if (reading.gate === "login_required") {
    const portal = reading.portal ? ` on ${reading.portal}` : "";
    return `The application form at ${reading.url} needs an account${portal}. AutoGrant could not read its exact questions. Open the portal to see them.`;
  }
  if (reading.gate === "js_only") {
    return `The application page at ${reading.url} loads its form with JavaScript, so AutoGrant could not read its exact questions. Open the portal to see them.`;
  }
  return null;
}
