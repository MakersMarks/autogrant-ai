/**
 * Deterministic extraction of administrative requirements from a grant notice.
 *
 * This runs over the *entire* document text and does not depend on an AI model,
 * so deadlines, page limits, fonts, file formats, required attachments,
 * registrations, and cost-share rules are found even on page 180 of a NOFO.
 * Every result carries the exact sentence it came from as evidence.
 */

export type AdminRequirementCategory =
  | "deadline"
  | "format"
  | "length"
  | "attachment"
  | "eligibility"
  | "budget"
  | "registration"
  | "submission"
  | "narrative"
  | "other";

export type AdminRequirement = {
  id: string;
  category: AdminRequirementCategory;
  label: string;
  requirement: string;
  evidenceQuote: string;
  offset: number;
  sourceUrl?: string;
};

type Rule = {
  id: string;
  category: AdminRequirementCategory;
  pattern: RegExp;
  label?: (match: RegExpExecArray) => string;
};

const CATEGORY_ORDER: AdminRequirementCategory[] = [
  "deadline",
  "eligibility",
  "length",
  "format",
  "attachment",
  "budget",
  "registration",
  "narrative",
  "submission",
  "other",
];

const RULES: Rule[] = [
  {
    id: "page-limit",
    category: "length",
    pattern:
      /\b(?:no more than|maximum(?: of)?|up to|limited to|not to exceed|(?:do|does|must|should|may) not exceed|not exceed(?:ing)?|cannot exceed|may not exceed)\s+(\d{1,3})\s+(?:pages?|pp\.?)\b/giu,
    label: (match) => `Page limit: ${match[1]} pages`,
  },
  {
    id: "page-limit-range",
    category: "length",
    pattern:
      /\b(?:limited to|no more than|maximum(?: of)?|up to|not to exceed|between)\s*(\d{1,3})\s*(?:-|–|—|to)\s*(\d{1,3})\s*(?:pages?|pp\.?)\b/giu,
    // The upper bound is the hard cap; keep the full range in the label.
    label: (match) => `Page limit: ${match[2]} pages (range ${match[1]}-${match[2]})`,
  },
  {
    id: "page-limit-suffix",
    category: "length",
    pattern:
      /\b(\d{1,3})[-\s]page(?:s)?\s+(?:limit|maximum|max|proposal|narrative|application|response|summary)\b/giu,
    label: (match) => `Page limit: ${match[1]} pages`,
  },
  {
    id: "page-limit-label",
    category: "length",
    pattern: /\bpages?\s*(?:limit|maximum|max)\s*(?:of|is|:)?\s*(\d{1,3})\b/giu,
    label: (match) => `Page limit: ${match[1]} pages`,
  },
  {
    id: "page-limit-words",
    category: "length",
    pattern:
      /\b((?:one|two|three|four|five|six|seven|eight|nine|ten|half|one-half|1\/2)(?:[ -]and-a-half)?[ -]page(?:s)?)\b[^.\n]{0,25}?\b(?:limit|maximum|max|guide)\b/giu,
    label: (match) => `Page limit: ${match[1] ?? "stated"}`,
  },
  {
    id: "page-limit-value",
    category: "length",
    pattern: /\bpage limits?\b[^.\n]{0,40}?\b(?:are|is|of)\s*(\d{1,3})\b/giu,
    label: (match) => `Page limit: ${match[1]} pages`,
  },
  {
    id: "page-limit-paren",
    category: "length",
    pattern: /\(\s*(\d{1,3})\s*pages?\s*\)/giu,
    label: (match) => `Page limit: ${match[1]} pages`,
  },
  {
    id: "page-limit-colon",
    category: "length",
    pattern: /:\s*(\d{1,3})\s*pages?\b/giu,
    label: (match) => `Page limit: ${match[1]} pages`,
  },
  {
    id: "word-limit",
    category: "length",
    pattern:
      /\b(\d{1,2}(?:,\d{3})?|\d{3,6})[-\s]?words?\b[^.\n]{0,40}?\b(?:limit|maximum|max|or fewer|or less|not to exceed)\b/giu,
    label: (match) => `Word limit: ${match[1]} words`,
  },
  {
    id: "word-limit-prefix",
    category: "length",
    pattern:
      /\b(?:maximum|max|limit(?:ed)?(?: to)?|no more than|up to|not to exceed|(?:do|does|must|should|may) not exceed)\s*(?:of\s*)?(\d{1,2}(?:,\d{3})?|\d{3,6})\s*words?\b/giu,
    label: (match) => `Word limit: ${match[1]} words`,
  },
  {
    id: "character-limit",
    category: "length",
    pattern:
      /\b(\d{1,3}(?:,\d{3})*|\d{2,6})\s*characters?\b[^.\n]{0,30}?\b(?:limit|maximum|max|or fewer|or less)\b/giu,
    label: (match) => `Character limit: ${match[1]} characters`,
  },
  {
    id: "font-family",
    category: "format",
    // A font name needs font context ("font: Arial", "Times New Roman font").
    // Otherwise a place name such as "Republic of Georgia" looks like a rule.
    pattern:
      /\b(?:font(?: family)?|typeface|type face|set in|written in|use|using)\b[^.\n]{0,35}?\b(Times New Roman|Arial|Calibri|Georgia|Garamond|Helvetica|Cambria|Book Antiqua|Verdana)\b|\b(Times New Roman|Arial|Calibri|Georgia|Garamond|Helvetica|Cambria|Book Antiqua|Verdana)\b[^.\n]{0,25}?\b(?:font|typeface|type face)\b/giu,
    label: (match) => `Required font: ${match[1] ?? match[2]}`,
  },
  {
    id: "font-size",
    category: "format",
    pattern: /\b(?:font size|type size|point size|font of)\s*(?:of\s*)?(\d{1,2})\b/giu,
    label: (match) => `Font size: ${match[1]} point`,
  },
  {
    id: "font-size-point",
    category: "format",
    pattern: /\b(\d{1,2})[-\s]?(?:pt|point)\s+(?:font|typeface|type)\b/giu,
    label: (match) => `Font size: ${match[1]} point`,
  },
  {
    id: "margins",
    category: "format",
    pattern:
      /\bmargins?\b(?:[^.\n]|\.\d){0,40}?\b(one|1(?:\.0)?|1½|0\.5|half)[-\s]?(?:inch|in\.|“|")/giu,
    label: () => "Margin requirement",
  },
  {
    // "1-inch margins" puts the measurement first, which is the more common
    // phrasing than "margins must be 1 inch". A metric note such as
    // "1-inch (2.54 cm) margin" contains a decimal point, so allow one inside
    // the measurement rather than treating it as a sentence break.
    id: "margins-value-first",
    category: "format",
    pattern:
      /\b(?:1(?:\.0)?|one|0\.5|half)[-\s]?(?:inch|in\.)[-\s]?(?:margins?|on all sides)\b|\b(?:1(?:\.0)?|one|0\.5|half)[-\s]?inch\b(?:[^.\n]|\.\d){0,25}\bmargins?\b/giu,
    label: () => "Margin requirement",
  },
  {
    id: "spacing",
    category: "format",
    pattern: /\b(single|double|1\.5|one-and-a-half)[-\s]spaced\b/giu,
    label: (match) => `Line spacing: ${match[1]}`,
  },
  {
    id: "file-format",
    category: "format",
    pattern:
      /\b(?:submit|upload|attach|save|provide|format(?:ted)?|file (?:type|format))\b[^.\n]{0,80}?\b(PDF|DOCX?|XLSX?|Excel|Word|CSV|TXT|JPEG|JPG|PNG)\b/giu,
    label: (match) => `File format: ${(match[1] ?? "").toUpperCase()}`,
  },
  {
    id: "file-format-name",
    category: "format",
    pattern: /\b(PDF|DOCX?|XLSX?)\s+(?:format|file)s?\b/giu,
    label: (match) => `File format: ${(match[1] ?? "").toUpperCase()}`,
  },
  {
    id: "file-size",
    category: "format",
    pattern: /\b(\d{1,3})\s*(?:MB|megabytes?)\b[^.\n]{0,40}?\b(?:file|upload|size|limit)\b/giu,
    label: (match) => `File size limit: ${match[1]} MB`,
  },
  {
    id: "file-naming",
    category: "format",
    pattern:
      /\b(?:file naming|naming convention|name (?:your|the|each) files?|file names?|label (?:your|the) files?)\b/giu,
    label: () => "File naming rule",
  },
  {
    id: "required-attachment",
    category: "attachment",
    pattern:
      /\b(W-?9|SAM\.gov registration|Unique Entity ID|UEI|DUNS|EIN|501\(c\)\(3\) determination letter|IRS determination letter|determination letter|business license|state registration|certificate of good standing|articles of incorporation|bylaws|board of directors list|financial statements?|audited financials?|tax returns?|bank statements?|letters? of (?:support|commitment|recommendation)|memorandum of understanding|resumes?|CVs?|biosketches?|organizational chart|logic model|budget (?:narrative|justification)|indirect cost rate agreement|certificate of insurance|lease agreement|business permits?|transcripts?|photo ID|proof of (?:address|ownership|business registration)|business plans?|pitch decks?|executive summar(?:y|ies)|profit and loss statements?|balance sheets?|cash flow statements?|income statements?|articles of organization|articles of formation|certificate of formation|operating agreement|shareholder agreement|resale certificate|sales tax (?:permit|license)|business registration|credit reports?)\b/giu,
    label: (match) => `Required document: ${match[1]}`,
  },
  {
    id: "required-attachment-financial",
    category: "attachment",
    pattern:
      /\b(?:vendor|supplier|contractor)\s+(?:quotes?|estimates?|bids?)\b|\bACH\s+(?:payment\s+)?(?:form|authorization|details|information)\b|\bproof of (?:address|ownership)\b/giu,
    label: (match) => `Required document: ${match[0]}`,
  },
  {
    id: "matching-funds",
    category: "budget",
    pattern:
      /\b(?:cost[-\s]?shar(?:e|ing)|matching (?:funds?|contributions?|requirement)|match(?:ing)? requirement|in[-\s]kind(?: contribution)?)\b/giu,
    label: () => "Cost share / matching funds",
  },
  {
    id: "match-percent",
    category: "budget",
    pattern: /\b(\d{1,3})\s*(?:%|percent)\s*(?:cash\s+)?match\b/giu,
    label: (match) => `Match requirement: ${match[1]}%`,
  },
  {
    id: "indirect-costs",
    category: "budget",
    pattern:
      /\b(?:indirect (?:costs?|rate|charges?|cost recovery)|de minimis rate|10\s*% de minimis)\b/giu,
    label: () => "Indirect cost rule",
  },
  {
    id: "budget-form",
    category: "budget",
    pattern:
      /\b(?:SF-?424A?|budget (?:narrative|justification|detail|worksheet|form)|line[-\s]item budget|allowable costs?|unallowable costs?)\b/giu,
    label: (match) => `Budget requirement: ${match[0]}`,
  },
  {
    id: "unallowable-costs",
    category: "budget",
    // A sentence that says what the money may not buy. This is a cost rule,
    // not a general scope sentence, so the subject must be the money itself.
    pattern:
      /\b(?:unallowable|ineligible|prohibited|disallowed|non[- ]?allowable)\s+(?:costs?|expenses?|uses?|items?|purchases?|activities)\b|\b(?:funds?|money|grant|award|proceeds)\b[^.\n]{0,60}?\b(?:may not|cannot|can not|will not|must not|shall not)\s+(?:be\s+)?(?:used|spent|expended|applied|budgeted|pay|pay for|cover)\b/giu,
    label: () => "Unallowable costs",
  },
  {
    id: "deadline",
    category: "deadline",
    pattern:
      /\b(?:(?:applications?|proposals?|submissions?)\s+(?:are\s+)?due|deadline|due date|closing date(?: for applications)?|must be (?:submitted|received)|(?:submitted|received) by|no later than|closes?)\b[^.\n]{0,140}?\b(?:January|February|March|April|May|June|July|August|September|October|November|December|\d{1,2}\/\d{1,2}\/\d{2,4}|\d{4}-\d{2}-\d{2})\b/giu,
    label: () => "Submission deadline",
  },
  {
    id: "deadline-date-first",
    category: "deadline",
    pattern:
      /\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+\d{4}\b[^.\n]{0,90}?\b(?:deadline|due date|no later than)\b/giu,
    label: () => "Submission deadline",
  },
  {
    id: "completion-window",
    category: "deadline",
    pattern:
      /\b(?:complete|submit|apply|register|attend)\b[^.\n]{0,120}?\bbetween\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+\d{4}\s*(?:-|–|to|and)\s*(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+\d{4}\b/giu,
    label: () => "Completion deadline",
  },
  {
    id: "registration",
    category: "registration",
    pattern:
      /\b(?:SAM\.gov|System for Award Management|Grants\.gov|Login\.gov|Unique Entity (?:ID|Identifier)|UEI|DUNS|ID\.me|JustGrants)\b/giu,
    label: (match) => `Registration: ${match[0]}`,
  },
  {
    id: "submission-method",
    category: "submission",
    pattern:
      /\b(?:submit(?:ted)? (?:online|through|via|electronically|by email)|online (?:application|portal|system)|application portal|hard copy|postmarked|email(?:ed)? (?:your|the) (?:application|proposal))\b/giu,
    label: () => "Submission method",
  },
  {
    id: "signature",
    category: "submission",
    pattern:
      /\b(?:signature|signed (?:by|copy)|notarized|certif(?:y|ied|ication)|attest(?:ation)?|authorized representative)\b/giu,
    label: () => "Signature / certification",
  },
  {
    id: "eligibility",
    category: "eligibility",
    pattern:
      /\b(?:eligible applicants?|eligibility (?:requirements?|criteria)|must be (?:a|an) (?:nonprofit|for-profit|small business|501\(c\)\(3\)|organization|entity|resident)|only (?:nonprofits?|501\(c\)\(3\)|small businesses?|organizations?))\b/giu,
    label: () => "Eligibility rule",
  },
  {
    id: "narrative-section",
    category: "narrative",
    pattern:
      /\b(?:project narrative|statement of need|work plan|logic model|sustainability plan|organizational capacity|evaluation plan|dissemination plan|commercialization plan)\b/giu,
    label: (match) => `Narrative section: ${match[0]}`,
  },
];

function globalPattern(pattern: RegExp) {
  const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
  return new RegExp(pattern.source, flags);
}

function isSpace(char: string | undefined) {
  return char === undefined || /\s/u.test(char);
}

function sentenceAround(text: string, index: number, length: number) {
  const windowStart = Math.max(0, index - 450);
  const windowEnd = Math.min(text.length, index + length + 450);
  const before = text.slice(windowStart, index);
  const after = text.slice(index + length, windowEnd);
  const previousBreak = Math.max(
    before.lastIndexOf(". "),
    before.lastIndexOf("\n"),
    before.lastIndexOf("; "),
  );
  let start = windowStart + (previousBreak >= 0 ? previousBreak + 1 : 0);
  const breaks = [after.indexOf(". "), after.indexOf("\n"), after.indexOf("; ")].filter(
    (position) => position >= 0,
  );
  const relativeEnd = breaks.length ? Math.min(...breaks) + 1 : after.length;
  let end = index + length + relativeEnd;
  while (start < index && isSpace(text[start])) start += 1;
  while (end > index + length && isSpace(text[end - 1])) end -= 1;
  if (end - start > 900) {
    start = Math.max(start, index - 300);
    end = Math.min(end, index + length + 300);
  }
  return { start, end, quote: text.slice(start, end).trim() };
}

function normalizeKey(value: string) {
  return value.normalize("NFKC").replace(/\s+/gu, " ").trim().toLowerCase();
}

function categoryLabel(category: AdminRequirementCategory) {
  return category.replaceAll("_", " ");
}

/**
 * Name the thing a limit applies to. "… and must not exceed 3 pages" is only
 * useful when the checklist also says *which* document it governs, so the
 * subject is taken from the words before the limit in the same sentence.
 */
function subjectForLimit(quote: string, matched: string) {
  const at = quote.lastIndexOf(matched);
  const raw = (at > 0 ? quote.slice(0, at) : "").replace(/\s+/gu, " ").trim();
  // Page-limit tables name files ("CCC Milestone Plan1.pdf"), which is the
  // clearest statement of the subject. Strip the numbering and extension.
  const fileName = /([A-Za-z][A-Za-z0-9 &/'-]{3,60}?)\s*\d*\.pdf/iu.exec(raw);
  if (fileName?.[1]) return fileName[1].trim().slice(0, 90);
  const before = raw;
  const sentenceStart = Math.max(before.lastIndexOf(". "), before.lastIndexOf("; ")) + 1;
  let head = before.slice(sentenceStart).trim();
  head = head
    // A bullet before the subject ("- The narrative is limited to ...") is
    // list markup, not part of the document name.
    .replace(/^\s*[-*•]\s*/u, "")
    .replace(/^(?:and|or|but|the|a|an|each|all|this|that|these|those|your|its)\s+/iu, "")
    .split(/\b(?:must|shall|should|will|may|can|is|are|needs? to)\b/iu)[0]!
    .replace(/[\s,;:.-]+$/u, "")
    .trim();
  // A filename list is not a document name: drop the parenthetical and keep
  // only a clean noun phrase, otherwise report the limit without a subject.
  head = head
    .split(/["“]/u)[0]!
    .replace(/[\s,;:.(–-]+$/u, "")
    .trim();
  if (head.length < 3 || head.split(" ").length > 12 || /[()]/u.test(head)) return "";
  // "Limit 750 words" names no subject; the surrounding heading supplies it.
  if (/^(?:limit|limits|maximum|max|minimum|min|up to|no more than|total|word count)$/iu.test(head))
    return "";
  return head.slice(0, 90);
}

/**
 * Scan every character of a grant document for administrative requirements.
 * Results are deduplicated, grouped by category, and capped for display.
 */
export function extractAdministrativeRequirementsReport(
  text: string,
  options: { sourceUrl?: string; maxPerCategory?: number; maxTotal?: number } = {},
): { items: AdminRequirement[]; capped: boolean } {
  if (!text.trim()) return { items: [], capped: false };
  const maxPerCategory = options.maxPerCategory ?? 25;
  const maxTotal = options.maxTotal ?? 180;
  const perCategory = new Map<AdminRequirementCategory, number>();
  const seen = new Set<string>();
  const found: AdminRequirement[] = [];
  let capped = false;

  for (const rule of RULES) {
    if (found.length >= maxTotal) {
      capped = true;
      break;
    }
    for (const match of text.matchAll(globalPattern(rule.pattern))) {
      if (found.length >= maxTotal) {
        capped = true;
        break;
      }
      const offset = match.index ?? 0;
      const { quote } = sentenceAround(text, offset, match[0].length);
      if (quote.length < 12) continue;
      // "Budget Justification: 3 pages" in a limits table states a length rule,
      // not an attachment to collect. Only a row that is nothing but the label
      // and the limit is skipped, so a real sentence that both names an
      // attachment and states its limit still records the attachment.
      if (
        rule.category === "attachment" &&
        /^[^.:\n]{3,90}:\s*\d{1,3}\s*(?:pages?|words?|characters?)\s*$/iu.test(quote.trim())
      ) {
        continue;
      }
      const baseLabel = rule.label?.(match) ?? categoryLabel(rule.category);
      const subject =
        rule.category === "length" || rule.id === "file-size"
          ? subjectForLimit(quote, match[0])
          : "";
      const label = subject ? `${baseLabel} — ${subject}` : baseLabel;
      // Two different rules can sit in one sentence ("… 11-point font, and
      // 1-inch margins"). Keying on the quote alone silently dropped the second
      // one, so the label is part of the identity and identical labels still
      // collapse.
      const key = `${rule.category}:${normalizeKey(label)}:${normalizeKey(quote).slice(0, 320)}`;
      if (seen.has(key)) continue;
      const used = perCategory.get(rule.category) ?? 0;
      if (used >= maxPerCategory) {
        capped = true;
        continue;
      }
      seen.add(key);
      perCategory.set(rule.category, used + 1);
      found.push({
        id: `${rule.id}-${found.length + 1}`,
        category: rule.category,
        label: label.slice(0, 200),
        requirement: quote.slice(0, 600),
        evidenceQuote: quote.slice(0, 900),
        offset,
        ...(options.sourceUrl ? { sourceUrl: options.sourceUrl } : {}),
      });
    }
  }

  return {
    items: found.sort(
      (a, b) =>
        CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) ||
        a.offset - b.offset,
    ),
    capped,
  };
}

export function extractAdministrativeRequirements(
  text: string,
  options: { sourceUrl?: string; maxPerCategory?: number; maxTotal?: number } = {},
): AdminRequirement[] {
  return extractAdministrativeRequirementsReport(text, options).items;
}

export type LimitStatement = {
  subject: string;
  value: number;
  unit: "pages" | "words" | "characters";
  offset: number;
  quote: string;
};

/**
 * Every stated length limit paired with the document or section it governs.
 * One parser serves both the administrative checklist and the per-section
 * limits the drafting step must obey, so the two can never disagree.
 */
export function extractLimitStatements(text: string): LimitStatement[] {
  const statements: LimitStatement[] = [];
  const seen = new Set<string>();
  for (const rule of RULES) {
    if (rule.category !== "length") continue;
    for (const match of text.matchAll(globalPattern(rule.pattern))) {
      const offset = match.index ?? 0;
      const { quote } = sentenceAround(text, offset, match[0].length);
      const label = rule.label?.(match) ?? "";
      const value = parseCountFromLabel(label);
      const unit = unitFromLabel(label);
      if (!value || !unit) continue;
      const subject = subjectForLimit(quote, match[0]);
      const key = `${subject.toLowerCase()}|${value}|${unit}`;
      if (seen.has(key)) continue;
      seen.add(key);
      statements.push({ subject, value, unit, offset, quote: quote.slice(0, 600) });
    }
  }
  return statements;
}

function parseCountFromLabel(label: string) {
  const match = /(\d[\d,]*)/u.exec(label);
  const value = match ? Number.parseInt(match[1]!.replaceAll(",", ""), 10) : Number.NaN;
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

function unitFromLabel(label: string): LimitStatement["unit"] | undefined {
  if (/\bpages?\b/iu.test(label)) return "pages";
  if (/\bwords?\b/iu.test(label)) return "words";
  if (/\bcharacters?\b/iu.test(label)) return "characters";
  return undefined;
}
