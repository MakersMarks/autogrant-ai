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
  { pattern: /(?:^|\.)tally\.so$/iu, name: "Tally" },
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
  /^(?:search|search products|search our site|search the site|subscribe|newsletter|sign ?in|log ?in|password|forgot password|first name|last name|full name|applicant name|contact name|email|email address|applicant email|contact email|phone|phone number|contact phone number|applicant phone|street address|address|property address|city|state|state \/ province|postal \/ zip code|zip code|country|name of business|organization name|business name|card number|expiration date|security code|cvv|captcha|do not fill.*|#+|title|website|instagram handle.*|ig handle.*|select your business industry.*|primary client contact.*)$/iu;

/**
 * Profile, contact and choice fields are stored facts or form options, not
 * essay questions. Tally, Google Forms and HTML forms all use this same list,
 * and the notice merger uses it too, so a question picked up from page text is
 * never turned into a drafting section.
 */
const PROFILE_OR_CHOICE_FIELD: readonly RegExp[] = [
  /^(?:what(?:'s| is) your (?:full |first |last )?name|your (?:full |first |last )?name|full name|first name|last name|applicant name|contact name)\b/iu,
  /^(?:email|e-mail)(?: address)?\b/iu,
  /^(?:phone|mobile|telephone)(?: number)?\b/iu,
  /^(?:ig|instagram)\s*(?:handle|username)\b/iu,
  /^(?:select|choose)\s+(?:your|the)\s+(?:business\s+)?(?:industry|sector|state|country|category|role)\b/iu,
  /^(?:what\s+(?:year|month|date)|when)\b.*\b(?:establish(?:ed)?|founded|started|began|begun|begin|beginning|open(?:ed)?|launched|incorporated)\b/iu,
  /^what\s+(?:city|town|state|county|zip(?:\s*code)?|postal\s*code)\b/iu,
  /^what\s+(?:is|was|are)\s+your\s+(?:current\s+)?(?:monthly|annual|yearly|average)?\s*(?:revenue|income|sales|profit|employees|number of employees)\b/iu,
  /^what\s+(?:is|was)\s+your\s+(?:age(?:\s+range)?|gender(?:\s+identification)?|race|ethnicity)\b/iu,
  /^what\s+(?:race|gender|ethnicity)\b/iu,
  /^where\s+(?:do|are)\s+you\s+(?:currently\s+)?(?:live|reside|located|based)\b/iu,
  /^which\s+of\s+the\s+(?:below|following)\s+(?:best\s+)?describes\s+you\b/iu,
  /^how\s+did\s+you\s+hear\s+(?:about|of)\b/iu,
  /^what\s+is\s+your\s+preferred\s+(?:language|pronouns|name|contact)\b/iu,
  /^which\s+(?:digital\s+|accounting\s+|bookkeeping\s+)?(?:accounting\s+|bookkeeping\s+)?system\b/iu,
  /^(?:do|does)\s+you\s+(?:currently\s+)?(?:have|own|operate)\b/iu,
  /^(?:is|are)\s+your\s+(?:business|company|organization)\b/iu,
  /^(?:business|company|organization|organisation|applicant|owner|founder|contact|primary|work|office|mobile|legal|registered|mailing)\s+(?:name|e-?mail(?: address)?|phone(?: number)?|telephone(?: number)?|mobile(?: number)?|fax(?: number)?|website(?: url)?|url|address|city|state|zip(?: code)?|postal code|country|ein(?: number)?|tax id)\b/iu,
  /^(?:year|date)\s+(?:founded|established|started|incorporated|opened)\b/iu,
  /^ein(?: number)?\b/iu,
  /^how\s+(?:many|much)\s+(?:employees|full[- ]time employees|part[- ]time employees|people|staff|revenue|sales|income)\b/iu,
];

export function isProfileOrChoiceField(value: string): boolean {
  const label = cleanText(value)
    .replace(/^(?:\*|required)\s*/iu, "")
    .replace(/\s*(?:\*|required)$/iu, "")
    .trim();
  if (!label) return false;
  if (SKIP_LABEL.test(label)) return true;
  return PROFILE_OR_CHOICE_FIELD.some((pattern) => pattern.test(label));
}

const NARRATIVE_START =
  /^(?:please\s+)?(?:describe|explain|tell|provide|list|outline|discuss|detail|share|summari[sz]e|identify|how|what|why|who|when|where|which|in what way)\b/iu;

const NARRATIVE_SIGNAL = /\b(?:describe|explain|tell us|share|outline|summari[sz]e|estimate)\b/iu;

function isNarrativeLabel(text: string): boolean {
  if (isProfileOrChoiceField(text)) return false;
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
    // A choice field is never an essay question, even when its label starts
    // with "What" or "Which". Profile fields are stored facts, not prompts.
    if (["radio", "checkbox", "select"].includes(control.type)) continue;
    if (isProfileOrChoiceField(text)) continue;
    const narrative = control.tag === "textarea" || isNarrativeLabel(text);
    if (!narrative) continue;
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
    const narrative =
      !isProfileOrChoiceField(title) && (type === 1 || (type === 0 && isNarrativeLabel(title)));
    questions.push({ question: title, narrative, required: false });
  }
  return questions.length ? questions : null;
}

function recordOf(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

const TALLY_STYLE_KEYS = new Set([
  "tag",
  "color",
  "font-weight",
  "font-style",
  "font-family",
  "text-decoration",
  "class",
  "href",
  "target",
  "rel",
]);

/** Tally stores question text in nested style runs; keep only the text. */
function tallySchemaText(value: unknown): string {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return "";
  if (value.length >= 1 && typeof value[0] === "string" && TALLY_STYLE_KEYS.has(value[0]))
    return "";
  return value.map(tallySchemaText).filter(Boolean).join(" ");
}

/** Find the form's blocks array inside Tally's Next.js load data. */
function findTallyBlocks(value: unknown, depth = 0): unknown[] | null {
  if (!value || typeof value !== "object" || depth > 6) return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findTallyBlocks(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  const record = value as Record<string, unknown>;
  const blocks = record["blocks"];
  if (Array.isArray(blocks) && blocks.some((item) => recordOf(item)?.["type"] === "TITLE"))
    return blocks as unknown[];
  for (const child of Object.values(record)) {
    const found = findTallyBlocks(child, depth + 1);
    if (found) return found;
  }
  return null;
}

/**
 * Read written-answer questions from a public Tally form. Only a TEXTAREA
 * directly after a question title counts as an essay prompt. Short text,
 * email, phone, choice, checkbox and dropdown blocks stay out.
 */
function extractTallyFormQuestions(html: string, url: string): ApplicationFormQuestion[] | null {
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (!/(?:^|\.)tally\.so$/iu.test(host)) return null;
  const script = /<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/iu.exec(html);
  if (!script) return null;
  let data: unknown;
  try {
    data = JSON.parse(script[1] ?? "");
  } catch {
    return null;
  }
  const blocks = findTallyBlocks(data);
  if (!blocks) return null;
  const questions: ApplicationFormQuestion[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < blocks.length; index += 1) {
    const block = recordOf(blocks[index]);
    const next = recordOf(blocks[index + 1]);
    if (!block || !next) continue;
    if (block["type"] !== "TITLE" || block["groupType"] !== "QUESTION") continue;
    if (next["type"] !== "TEXTAREA") continue;
    const payload = recordOf(block["payload"]);
    if (!payload) continue;
    const schema = payload["safeHTMLSchema"];
    let title = cleanText(tallySchemaText(schema));
    if (!title && typeof payload["title"] === "string") title = cleanText(payload["title"]);
    title = trimLabel(title);
    if (title.length < 3 || title.length > 500) continue;
    if (SKIP_LABEL.test(title) || isProfileOrChoiceField(title)) continue;
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const nextPayload = recordOf(next["payload"]);
    questions.push({
      question: title,
      narrative: true,
      required: nextPayload?.["isRequired"] === true,
    });
  }
  return questions;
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
  const tally = extractTallyFormQuestions(html, url);
  if (tally) {
    return {
      url,
      gate: "public_form",
      portal,
      questions: tally,
      prompts: tally.filter((item) => item.narrative).map((item) => item.question),
    };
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
/**
 * Find public Tally forms embedded in a funder page. Tally embeds arrive as an
 * iframe with data-tally-src, sometimes behind a query string; the form id is
 * enough to fetch the public form directly.
 */
export function discoverEmbeddedFormLinks(
  html: string,
  baseUrl: string,
  limit = 8,
): Array<{ url: string; label: string }> {
  const links: Array<{ url: string; label: string }> = [];
  const seen = new Set<string>();
  let baseKey = "";
  try {
    const base = new URL(baseUrl);
    base.hash = "";
    baseKey = base.toString();
  } catch {
    return links;
  }
  const add = (raw: string) => {
    if (links.length >= limit) return;
    try {
      const resolved = new URL(decodeEntities(raw.trim()), baseUrl);
      if (!/(?:^|\.)tally\.so$/iu.test(resolved.hostname)) return;
      if (!/^\/(?:embed|r)\/[A-Za-z0-9]+/u.test(resolved.pathname)) return;
      resolved.search = "";
      resolved.hash = "";
      const url = resolved.toString();
      if (seen.has(url) || url === baseKey) return;
      seen.add(url);
      links.push({ url, label: "Application form (Tally)" });
    } catch {
      // Ignore malformed embed addresses.
    }
  };
  for (const match of html.matchAll(/(?:data-tally-src|src)=["']([^"']+)["']/giu)) {
    add(match[1] ?? "");
  }
  for (const match of html.matchAll(/https?:\/\/tally\.so\/(?:embed|r)\/[A-Za-z0-9]+/giu)) {
    add(match[0]);
  }
  return links;
}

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
