/**
 * The strict admission gate for state grant crawls.
 *
 * A candidate may enter the live table only when the funder's own page (or the
 * state's own data field) says a business may apply. A row with no quoted
 * eligibility is held aside, never filled with a default. The gate also needs a
 * stated place and, for actionable rows, an open or rolling window.
 *
 * Held rows are written to .github/grant-admission-hold.json with a plain
 * reason. Nothing in this file guesses or uses a model.
 */
import fs from "node:fs";
import path from "node:path";
import { isRepayableGrant } from "../supabase/functions/_shared/repayable-policy.mjs";

export const HOLD_PATH = path.resolve(process.cwd(), ".github/grant-admission-hold.json");
export const MAX_HELD = 300;

const BUSINESS_TERM =
  /\b(?:for[-\s]?profit|small\s+business(?:es)?|business(?:es)?|compan(?:y|ies)|firms?|corporations?|farmers?|producers?|manufacturers?|retailers?|employers?|entrepreneurs?|contractors?|establishments?|start-?ups?)\b/iu;

/** Phrases that use a business word but do not name who may apply. */
const NOT_AN_APPLICANT_PHRASE =
  /\b(?:small\s+business\s+(?:development\s+centers?|administration|assistance|support|services?|loans?|resources?)|business\s+(?:plans?|support|development|assistance|resources?|advisors?|services?|training|models?|loans?|finance|financing|consulting|consultants?|incubators?|accelerators?|licen[cs]es?|permits?|tax(?:es)?|expenses?|income|revenue|records?|accounts?|customers?|banking|credit|insurance|w-?9)|employer\s+identification\s+numbers?|(?:local\s+)?economic\s+development\s+(?:corporations?|organizations?|entities?|offices?|districts?)|community\s+development\s+(?:corporations?|organizations?)|development\s+corporations?)\b/giu;

/** A page title that names a school, student or clinical program, not a business grant. */
const EXCLUDED_APPLICANT_TITLE =
  /\b(?:teachers?|educators?|students?|schools?|k-?12|school\s+districts?|medical\s+residency|residency\s+program|loan\s+repayment|pharmacy\s+benefits|externships?|mentoring|classroom|curriculum|hospitals?|health\s+systems?)\b/iu;

/** Strong wording that the money is not for a for-profit business. */
const EXCLUSION_PATTERNS = [
  /\bnon[-\s]?profits?(?:\s+(?:organizations?|entities|groups?))?\s+only\b/iu,
  /\bonly\s+(?:for\s+)?non[-\s]?profits?(?:\s+(?:organizations?|entities|groups?))?\b/iu,
  /\bonly\s+501\s*\(\s*c\s*\)\s*\(\s*3\s*\)/iu,
  /\b501\s*\(\s*c\s*\)\s*\(\s*3\s*\)\s+(?:organizations?|entities)\s+only\b/iu,
  /\bnot[-\s]+for[-\s]?profit\b(?!\s*(?:,|or)\b)/iu,
  /\bfor[-\s]?profit\b[^.;]{0,60}\b(?:are\s+not\s+eligible|not\s+eligible|ineligible|do\s+not\s+qualify|cannot\s+apply)\b/iu,
  /\b(?:city|county|municipality|local\s+government)\s+(?:must|shall)\s+be\s+the\s+applicant\b/iu,
  /\b(?:must|shall)\s+be\s+(?:a|an)\s+(?:city|county|municipality|town|township|village|local\s+government|public\s+agency|state\s+agency|school\s+district|non[-\s]?profit)\b/iu,
  /\b(?:must|shall)\s+be\s+(?:a|an)\s+501\s*\(\s*c\s*\)\s*\(\s*3\s*\)/iu,
  /\b(?:students?|teachers?|educators?|individual\s+artists?|individuals?)\s+only\b/iu,
  /\bonly\s+(?:for\s+)?(?:students?|teachers?|educators?|individuals?|residents?|homeowners?)\b/iu,
];

const NEGATIVE_ELIGIBILITY =
  /\b(?:are|is|will\s+be|would\s+be)\s+not\s+eligible\b|\bnot\s+eligible\b|\bineligible\b|\bdo(?:es)?\s+not\s+qualify\b|\bcannot\s+apply\b|\bmay\s+not\s+apply\b|\bnot\s+able\s+to\s+apply\b|\b(?:rarely|seldom|unlikely\s+to)\s+qualify\b|\bgenerally\s+not\s+(?:eligible|qualified)\b/iu;

const ELIGIBILITY_HEADER =
  /^(?:\d+[.)]\s*)?(?:eligible\s+(?:applicants?|organizations?|entities|businesses?)|who\s+(?:may|can)\s+apply|who\s+is\s+eligible|applicant\s+eligibility|eligibility(?:\s+(?:requirements?|criteria|information)|\s*(?:&|and)\s+funding)?)\b/iu;

/** Wording that proves the page, not the reader, says the round is shut. */
const CLOSED_PAGE_WORDING =
  /\b(?:applications?\s+(?:are|is)\s+(?:currently\s+|now\s+)?closed|applications?\s+closed|no\s+longer\s+accepting(?:\s+applications)?|not\s+(?:currently\s+)?accepting\s+applications|(?:grants?|funding|program)\s+(?:is\s+|are\s+)?closed\s+at\s+this\s+time|next\s+(?:application\s+)?cycle\s+(?:opens|will\s+open)\s+soon|application\s+(?:cycle|period|window)\s+(?:is\s+|has\s+)?closed|applications?\s+for\s+[^.!?\n]{0,40}\s+have\s+closed|program\s+(?:is\s+|has\s+)?closed|funding\s+(?:is\s+|has\s+been\s+)?(?:exhausted|closed))\b/iu;

/** The one hold reason that a real business program may keep as a directory lead. */
export const NO_WINDOW_REASON = "no open or rolling window is stated";

/** True wording that the page says applications are closed, or null. */
export function closedReasonFromText(text) {
  const match = CLOSED_PAGE_WORDING.exec(clean(text));
  return match ? clean(match[0]).slice(0, 80) : null;
}

const NAVIGATION_NOISE =
  /\b(?:skip\s+to|sign\s+in|log\s+in|toggle\s+navigation|privacy\s+policy|cookie\s+policy|submenu|main\s+menu)\b/iu;

function clean(value) {
  return String(value ?? "")
    .replace(/\s+/gu, " ")
    .trim();
}

/** The first strong wording that excludes a for-profit business, or null. */
export function businessExclusion(text) {
  const body = clean(text);
  for (const pattern of EXCLUSION_PATTERNS) {
    const match = pattern.exec(body);
    if (match) return clean(match[0]).slice(0, 80);
  }
  return null;
}

/** True when one sentence really says a business may apply for this money. */
function sentenceSupportsBusiness(sentence) {
  const body = clean(sentence);
  if (body.length < 12 || body.length > 400) return false;
  if (NAVIGATION_NOISE.test(body)) return false;
  if (NEGATIVE_ELIGIBILITY.test(body)) return false;
  if (businessExclusion(body)) return false;
  const applicantText = body.replace(NOT_AN_APPLICANT_PHRASE, " ");
  // A façade or storefront grant for commercial properties serves businesses
  // even when the sentence says "commercial" instead of "business".
  const commercialProperty =
    /\bcommercial\b/iu.test(body) &&
    /\b(?:propert(?:y|ies)|storefronts?|buildings?|mixed[- ]use)\b/iu.test(body) &&
    /\b(?:grants?|funds?|funding|assist\w*|improvements?|renovat\w*|matching)\b/iu.test(body);
  if (!BUSINESS_TERM.test(applicantText) && !commercialProperty) return false;
  if (
    /\b(?:eligible\s+applicants?|who\s+(?:may|can)\s+apply|applicant\s+types?|eligibility\s*:)\b/iu.test(
      body,
    )
  ) {
    return true;
  }
  if (
    /\b(?:may|can|could)\s+apply\b|\b(?:will\s+be\s+able|are\s+able|have\s+the\s+opportunity|are\s+invited|are\s+encouraged|are\s+welcome)\s+to\s+apply\b|\bare\s+(?:eligible|welcome|encouraged|invited)\b|\bis\s+eligible\b|\bqualif(?:y|ies)\b/iu.test(
      body,
    )
  ) {
    return true;
  }
  if (/\b(?:open|available|limited|offered)\s+(?:to|for)\b/iu.test(body)) return true;
  // "Applicants must be a Tennessee entity (i.e. ... business, farmer ...)"
  if (
    /\b(?:applicants?|business(?:es)?|start-?ups?|entrepreneurs?|companies|entities|organizations?|farmers?|producers?)\s+(?:must|shall|need\s+to)\s*:?\s*(?:be|have)\b/iu.test(
      body,
    )
  ) {
    return true;
  }
  // "Cost-share grants for Iowa farmers...", "grants to help downtown businesses grow."
  if (
    /\b(?:grants?|funding|funds?|financing|awards?)\b[^.;]{0,80}\b(?:for|to)\s+(?:help\s+|support\s+|assist\s+)?[^.;]{0,32}\b(?:for[-\s]?profit|small\s+business(?:es)?|business(?:es)?|business\s+owners?|start-?ups?|farmers?|producers?|manufacturers?|retailers?|companies)\b/iu.test(
      body,
    )
  ) {
    return true;
  }
  // "Grants are designed for creative entrepreneurs with a for-profit business."
  if (
    /\b(?:designed|intended)\s+(?:for|to\s+(?:support|help|assist))\b[^.;]{0,70}\b(?:for[-\s]?profit|small\s+business(?:es)?|business(?:es)?|business\s+owners?|entrepreneurs?|start-?ups?)\b/iu.test(
      body,
    )
  ) {
    return true;
  }
  // "The program provides matching funds to help business owners...", "grants
  // help downtown businesses grow", "established to support small businesses".
  // A grant/fund/program noun must come first so "how an incentive may help
  // your business" in navigation never counts as eligibility.
  if (
    /\b(?:grants?|funds?|funding|financing|programs?|awards?)\b[^.;]{0,70}\bto\s+(?:help|support|assist|encourage)\b[^.;]{0,48}\b(?:small\s+)?business(?:es)?(?:\s+owners?)?\b/iu.test(
      body,
    )
  ) {
    return true;
  }
  if (commercialProperty) return true;
  // "A facade improvement grant for for-profit businesses in the city."
  return /\bfor\s+(?:eligible\s+|all\s+)?(?:for[-\s]?profit|small\s+business(?:es)?)\b/iu.test(
    body,
  );
}

/** True when this stored quote proves a business may apply for the money. */
export function quoteSupportsBusiness(quote) {
  const body = clean(quote);
  if (!body) return false;
  if (sentenceSupportsBusiness(body)) return true;
  return body
    .split(/(?<=[.!?])\s+/u)
    .some((sentence) => sentenceSupportsBusiness(sentence));
}

function textLines(text) {
  return String(text ?? "")
    .replace(/\r/gu, "\n")
    .replace(/[\u2022\u00b7]/gu, "\n")
    .replace(/\*\*|__|`/gu, "")
    .split(/\n+/u)
    .map(clean)
    .filter((line) => line.length >= 8);
}

/** Split sentences without breaking on i.e., e.g., U.S. or St. */
function splitSentences(text) {
  const guarded = String(text ?? "").replace(
    /\b(i\.e|e\.g|etc|vs|U\.S|St|No)\.\s+/giu,
    (match) => `${match.slice(0, -1)}\u0001`,
  );
  return guarded
    .split(/(?<=[.!?])\s+/u)
    .map((part) => part.replace(/\u0001/gu, " ").trim())
    .filter(Boolean);
}

/**
 * The first sentence or eligibility section on the page that states a
 * for-profit business may apply. A heading such as "Eligible Applicants:"
 * borrows the next few short lines (a bullet list of applicant types).
 */
const STRONG_ELIGIBILITY =
  /\b(?:eligib\w*|may\s+apply|can\s+apply|able\s+to\s+apply|opportunity\s+to\s+apply|invited\s+to\s+apply|welcome[d]?\s+to\s+apply|encouraged\s+to\s+apply|must\s+be|shall\s+be|open\s+to|available\s+(?:to|for)|limited\s+(?:to|for)|offered\s+(?:to|for)|qualif(?:y|ies)|apply\s+now|how\s+to\s+apply|who\s+(?:may|can)\s+apply|applicants?)\b/iu;

export function eligibilityQuoteFromText(text) {
  const lines = textLines(text);
  let weak = null;
  const rememberWeak = (sentence) => {
    if (!weak && sentence.length <= 320) weak = sentence.slice(0, 300);
  };
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (NAVIGATION_NOISE.test(line)) continue;
    if (ELIGIBILITY_HEADER.test(line) || /\beligible\s+applicants?\s*:/iu.test(line)) {
      let combined = line;
      if (!sentenceSupportsBusiness(combined)) {
        const extra = [];
        for (let next = index + 1; next < lines.length && extra.length < 4; next += 1) {
          const candidate = lines[next];
          if (NAVIGATION_NOISE.test(candidate)) continue;
          if (
            candidate.length < 80 &&
            /^(?:application|deadline|award|funding|grant|contact|intent|program|overview|description|purpose|timeline|reporting|eligibility|eligible)\b/iu.test(
              candidate,
            )
          ) {
            break;
          }
          if (candidate.length > 240) break;
          extra.push(candidate);
        }
        if (extra.length > 0) combined = clean(`${line} ${extra.join(" ")}`);
      }
      for (const part of [combined, ...splitSentences(combined)]) {
        if (part.length <= 320 && sentenceSupportsBusiness(part)) return part.slice(0, 300);
      }
    }
    for (const sentence of splitSentences(line)) {
      if (!sentenceSupportsBusiness(sentence)) continue;
      if (STRONG_ELIGIBILITY.test(sentence)) return sentence.slice(0, 300);
      rememberWeak(sentence);
    }
  }
  // A sentence broken across two lines ("…properties citywide that are used for" /
  // "commercial, industrial, office or mixed-use purposes.") only reads as a
  // whole across the newline. Try the flattened text last so line headings and
  // bullets keep priority.
  const flat = splitSentences(String(text ?? "").replace(/\s+/gu, " "));
  for (const sentence of flat) {
    if (sentence.length > 340 || !sentenceSupportsBusiness(sentence)) continue;
    if (STRONG_ELIGIBILITY.test(sentence)) return sentence.slice(0, 300);
    rememberWeak(sentence);
  }
  return weak;
}

function statedPlaces(row) {
  const scope =
    row.geographic_scope && typeof row.geographic_scope === "object" ? row.geographic_scope : {};
  const places = [
    ...(Array.isArray(scope.allowedStates) ? scope.allowedStates : []),
    ...(Array.isArray(row.eligible_states) ? row.eligible_states : []),
    ...(Array.isArray(row.states) ? row.states : []),
  ]
    .map((place) => clean(place).toUpperCase())
    .filter(Boolean);
  return [...new Set(places)];
}

function closeDateOf(row) {
  const raw = row.close_date ?? row.deadline;
  const text = clean(raw);
  return /^\d{4}-\d{2}-\d{2}/u.test(text) ? text.slice(0, 10) : "";
}

/**
 * Decide whether one candidate row may be written as a grant.
 *
 * Returns { verdict: "admit" | "hold" | "reject", admitted, reasons }.
 *  - reject: the funder's own words or window rule it out (loan, past date,
 *    nonprofits or cities only, school/teacher program).
 *  - hold: the row lacks proof (no eligibility quote, no place, no window for an
 *    actionable row). It stays out of site_grants and is recorded in the hold file.
 */
export function gateGrantRow(row, { now = new Date() } = {}) {
  const reject = [];
  const hold = [];
  const title = clean(row?.title);
  const entityTypes = Array.isArray(row?.eligible_entity_types)
    ? row.eligible_entity_types.map(String)
    : [];
  const evidence =
    row?.geographic_scope && typeof row.geographic_scope === "object"
      ? row.geographic_scope.admission
      : null;
  const quote = clean(evidence?.eligibilityQuote);
  const today = now.toISOString().slice(0, 10);

  if (String(row?.status ?? "").toLowerCase() === "closed") {
    reject.push("listing is closed");
  }
  if (EXCLUDED_APPLICANT_TITLE.test(title)) {
    reject.push("program is for a school, students, teachers or a clinical residency, not a business");
  }
  if (
    isRepayableGrant({
      id: String(row?.id ?? ""),
      title,
      summaryText: String(row?.summary_text ?? ""),
    })
  ) {
    reject.push("reads as a loan, equity or repayable program");
  }
  if (!entityTypes.some((type) => type === "for_profit" || type === "small_business")) {
    reject.push("who may apply does not include a for-profit business");
  }
  const exclusion = businessExclusion(`${title}. ${quote}`);
  if (exclusion) {
    reject.push(`who may apply excludes a for-profit business: "${exclusion}"`);
  }
  if (!quote) {
    hold.push("who may apply is not quoted from the funder page");
  } else if (!quoteSupportsBusiness(quote)) {
    hold.push("the eligibility quote does not show a business may apply");
  }
  if (statedPlaces(row).length === 0) {
    hold.push("where the program applies is not stated");
  }
  if (row?.directory_only !== true) {
    const rolling = row?.is_rolling === true;
    const close = closeDateOf(row);
    if (!rolling) {
      if (!close) hold.push(NO_WINDOW_REASON);
      else if (close < today) reject.push("the closing date has passed");
    }
  }

  if (reject.length > 0) {
    return {
      verdict: "reject",
      admitted: false,
      reasons: [...new Set([...reject, ...hold])],
    };
  }
  if (hold.length > 0) {
    return { verdict: "hold", admitted: false, reasons: [...new Set(hold)] };
  }
  return { verdict: "admit", admitted: true, reasons: [] };
}

const APPLICANT_SECTION_HEADER =
  /^(?:who\s+(?:may|can)\s+apply|who\s+is\s+eligible|eligible\s+(?:applicants?|organizations?|entities|businesses?)|applicant\s+eligibility|eligibility(?:\s+(?:requirements?|criteria|information))?)\b/iu;
const NEXT_SECTION_HEADER =
  /^(?:how\s+to\s+apply|application\s+(?:process|deadline|requirements?)|deadlines?\b|award\s+|funding\b|grant\s+(?:amounts?|sizes?|terms)|contact|overview|description|purpose|timeline|reporting|ineligible|not\s+eligible|eligible\s+(?:projects?|activities|uses?|expenses?)|use\s+of\s+funds|terms\s+and\s+conditions|evaluation|review\s+(?:process|criteria))\b/iu;
const NONBUSINESS_APPLICANT =
  /\b(?:non[-\s]?profits?|501\s*\(\s*c\s*\)\s*\(\s*3\s*\)|not[-\s]for[-\s]?profit|governmental|government\s+(?:agencies|entities|units|organizations)|local\s+governments?|cities|counties|municipalities|public\s+agenc(?:y|ies)|school\s+districts?|schools?|colleges?|universities|institutions?\s+of\s+higher\s+(?:education|learning)|students?|teachers?|artists?|individuals?|hospitals?|health\s+systems?|trib(?:e|al)\b|housing\s+authorit(?:y|ies))\b/iu;

/** The page's own who-may-apply block, when its heading is found. */
export function eligibilitySectionText(text, limit = 900) {
  const lines = textLines(text);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!APPLICANT_SECTION_HEADER.test(line)) continue;
    let section = line;
    for (let next = index + 1; next < lines.length && section.length < limit; next += 1) {
      const candidate = lines[next];
      if (next > index + 1 && NEXT_SECTION_HEADER.test(candidate) && candidate.length < 90) break;
      if (APPLICANT_SECTION_HEADER.test(candidate) && next > index + 1) break;
      section = `${section} ${candidate}`;
    }
    return clean(section).slice(0, limit);
  }
  // A one-paragraph page can carry "Eligible applicants include..." mid-line.
  const flat = clean(text);
  const INLINE_HEADER =
    /\b(?:who\s+(?:may|can)\s+apply|who\s+is\s+eligible|eligible\s+(?:applicants?|organizations?|entities|businesses?)|applicant\s+eligibility|eligibility(?:\s+(?:requirements?|criteria|information))?)\b/iu;
  const inline = INLINE_HEADER.exec(flat);
  return inline ? flat.slice(inline.index, inline.index + limit) : "";
}

/**
 * When the eligibility block names only nonprofits, governments, schools,
 * artists or patients, a business cannot use this money. Returns the named
 * non-business applicant, or null when the block is absent or names a business.
 */
export function eligibilityExcludesBusiness(text) {
  const section = eligibilitySectionText(text);
  if (!section) return null;
  const cleaned = section.replace(NOT_AN_APPLICANT_PHRASE, " ");
  if (BUSINESS_TERM.test(cleaned)) return null;
  const match = NONBUSINESS_APPLICANT.exec(section);
  return match ? clean(match[0]).slice(0, 60) : null;
}

/**
 * Turn a hold whose only gap is the missing window into an honest directory
 * lead: the business eligibility and place are proven, the window is not. The
 * gate stays strict; this caller-level downgrade keeps the row visible as a
 * lead that cannot be started until the funder prints a window.
 */
export function directoryLeadFromHold(row, gate, { now = new Date(), reason = null } = {}) {
  if (!gate || gate.verdict !== "hold") return null;
  const remaining = gate.reasons.filter((item) => item !== NO_WINDOW_REASON);
  if (remaining.length > 0) return null;
  if (row?.directory_only === true) return null;
  const scope =
    row.geographic_scope && typeof row.geographic_scope === "object"
      ? row.geographic_scope
      : {};
  const admission =
    scope.admission && typeof scope.admission === "object" ? scope.admission : {};
  const day = now.toISOString().slice(0, 10);
  const leadReason =
    reason ??
    "no closing window was printed on the funder page; listed as a lead, not an open round";
  const summary = clean(row.summary_text);
  return {
    ...row,
    directory_only: true,
    status: "unknown",
    deadline:
      row.is_rolling === true
        ? "Rolling"
        : closeDateOf(row) || row.deadline || "Check Current Cycle",
    geographic_scope: {
      ...scope,
      admission: {
        ...admission,
        leadReason,
        leadCheckedAt: now.toISOString(),
      },
    },
    summary_text: `${summary} Listed as a lead only on ${day}: ${leadReason}.`,
  };
}

/**
 * Merge held candidates into the tracked hold state. An entry that stays held
 * for the same reason keeps its first heldAt, so a quiet run does not make a
 * daily commit. Admitted ids drop out of the list.
 */
export function mergeHeldState(
  previous,
  { held = [], admittedIds = [], now = new Date(), max = MAX_HELD } = {},
) {
  const at = now instanceof Date ? now.toISOString() : String(now);
  const byId = new Map();
  for (const entry of Array.isArray(previous?.held) ? previous.held : []) {
    if (entry?.id) byId.set(String(entry.id), entry);
  }
  for (const id of admittedIds) byId.delete(String(id));
  for (const entry of held) {
    if (!entry?.id) continue;
    const id = String(entry.id);
    const reasons = Array.isArray(entry.reasons)
      ? [...new Set(entry.reasons.map(clean).filter(Boolean))].slice(0, 4)
      : [];
    const before = byId.get(id);
    const sameReasons =
      before &&
      Array.isArray(before.reasons) &&
      before.reasons.length === reasons.length &&
      before.reasons.every((reason, index) => reason === reasons[index]);
    byId.set(id, {
      id,
      title: clean(entry.title).slice(0, 160),
      funder: clean(entry.funder).slice(0, 120),
      url: clean(entry.url).slice(0, 500),
      state: entry.state ? String(entry.state).toUpperCase() : null,
      source: entry.source ? String(entry.source) : null,
      reasons,
      heldAt: sameReasons ? (before.heldAt ?? at) : at,
    });
  }
  const list = [...byId.values()]
    .sort((left, right) => String(right.heldAt ?? "").localeCompare(String(left.heldAt ?? "")))
    .slice(0, max);
  return { version: 1, updatedAt: at, held: list };
}

/** Read, merge and write the hold file. Leaves the file untouched on a quiet run. */
export function writeHeldState(
  held,
  { filePath = HOLD_PATH, now = new Date(), admittedIds = [] } = {},
) {
  let previous = null;
  try {
    previous = JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    previous = null;
  }
  const next = mergeHeldState(previous, { held, admittedIds, now });
  const comparable = (state) => JSON.stringify(Array.isArray(state?.held) ? state.held : []);
  if (previous && comparable(previous) === comparable(next)) return previous;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  return next;
}
