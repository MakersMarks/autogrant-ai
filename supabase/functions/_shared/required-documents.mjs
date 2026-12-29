/**
 * Required documents read from a funder page.
 *
 * Deterministic and model-free. It reads only what the funder's own page names:
 * an explicit required-documents list first, then named forms, then plain
 * sentences that ask the applicant to submit or upload a named document.
 * Optional, negated and question wording is ignored. Nothing is guessed, and
 * a page that names no document returns an empty list.
 */

const MAX_DOCUMENTS = 12;
const MAX_LABEL = 120;

/** Headings and lead-in lines that introduce a list of documents to provide. */
const SECTION_HEADING = new RegExp(
  [
    String.raw`\b(?:required|supporting|application|submission|upload|needed|necessary)\s+(?:documents?|documentation|materials?|files?|attachments?|checklist|requirements?)\b`,
    String.raw`\b(?:documents?|materials?|files?)\s+(?:you(?:['’]ll|\s+will)?\s+(?:need|submit|provide)|required|needed|to\s+(?:submit|upload|provide|include))\b`,
    String.raw`\bwhat\s+(?:to|you(?:['’]ll|\s+will)?)\s+(?:submit|upload|include|provide|need)\b`,
    String.raw`\bapplication\s+(?:(?:and|&)\s+)?checklist\b`,
    String.raw`\bchecklist\s+of\s+(?:required\s+)?(?:documents?|materials?)\b`,
    String.raw`\b(?:include|submit|provide|attach|upload|send)\s+(?:the\s+following|all\s+of\s+the\s+following|these(?:\s+items)?)\b`,
    String.raw`\b(?:application|packet|submission)\s+(?:packet\s+|form\s+)?(?:must\s+|should\s+|needs?\s+to\s+)?(?:include|includes|consist\s+of)\b`,
    String.raw`\b(?:applicants?|grantees?|you)\s+(?:will|must|should|need\s+to)\s+(?:submit|provide|include|attach|upload|send|present)\b[^:]{0,40}:`,
  ].join("|"),
  "iu",
);

/** Wording that makes a document optional, conditional in a way that is not an ask, or negated. */
const OPTIONAL_OR_NEGATED =
  /\b(?:optional|not required|not mandatory|not needed|not necessary|no need|do not (?:need|have) to|don['’]t (?:need|have) to|if you have|if available|if (?:applicable|needed|required)|may need|might need|could need|can be required|may (?:also )?(?:submit|include|upload)|(?:does|do|will|would)\s+not\s+(?:need|require|have)\b|(?:is|are)\s+not\s+(?:required|needed|necessary|mandatory)|no\s+(?:\w+\s+){0,3}(?:is|are)\s+(?:required|needed|necessary))\b/iu;

/** A sentence that must be submitted or uploaded, not only described. */
const REQUIRED_CONTEXT =
  /\b(?:requires?|required|submit(?:ted|ting)?|upload(?:ed|ing)?|attach(?:ed|ing)?|include(?:d|s)?|provide(?:d|s)?|prepare|send|bring|have ready|you(?:['’]ll|\s+will)\s+need|checklist|application\s+(?:must|should|needs?)|apply(?:ing)?\s+(?:requires?|needs?)|must\s+(?:submit|provide|include|attach|upload|send)|will\s+(?:submit|provide|include|attach|upload|send))\b/iu;

/** A requirement stated after the document name: "a copy of the lease is required". */
const REQUIRED_CONTEXT_AFTER =
  /\b(?:is|are|will be|shall be|must be)\s+(?:due|required|needed|necessary|mandatory|submitted|uploaded|attached|included|provided)\b|\b(?:must|shall|should)\s+be\s+(?:submitted|uploaded|attached|included|provided)\b/iu;

/** The funder sends these documents to the applicant; they are not an applicant upload. */
const FUNDER_PROVIDES =
  /\b(?:you|applicants?|grantees?|awardees?)\s+(?:will|shall)\s+receive\b|\b(?:will|shall)\s+be\s+(?:sent|provided|mailed)\s+to\s+you\b|\bwe\s+will\s+(?:send|provide|email)\b/iu;

/** Headings about eligible or ineligible uses list spending rules, not documents. */
const NOT_DOC_HEADING =
  /\b(?:ineligible|not\s+eligible|unallowable|non-?allowable|non-?eligible|prohibited|eligible|allowable)\s+(?:uses?|expenses?|costs?|activities|items?|purposes?)\b|\buses?\s+of\s+(?:grant\s+)?funds?\b|\b(?:ineligible|unallowable|prohibited)\b/iu;

/** A certification sentence: promises made after approval, not an upload request. */
const CERTIFICATION_STATEMENT = /\bI\s+(?:understand|agree|certify|acknowledge|confirm)\b/iu;

/** A timing or delivery rule about a document, not a request for another file. */
const SUBMISSION_RULE =
  /\b(?:must|shall|should|needs? to|are to|is to)\s+be\s+(?:submitted|sent|emailed|delivered|filed|returned|received|postmarked)\s+(?:to|within|no later than|via|through|at)\b/iu;

/** Paperwork for after the grant is spent: not an upload for the application. */
const POST_AWARD =
  /\b(?:for|before|after|to receive|to get|upon receiving|before receiving)\s+(?:a\s+|the\s+|their\s+|your\s+)?(?:reimbursement|funds|payment)\b|\breimbursement\s+(?:will|is|are)\s+(?:be\s+)?(?:issued|paid|processed|made|sent)\b|\bafter\s+(?:the\s+)?(?:project|work|activity|purchase)\s+(?:is\s+)?(?:complete|completed|finished|done)\b|\b(?:awardees?|recipients?)\s+(?:will|must|shall|are\s+required\s+to)\b[^.]{0,60}\b(?:provide|submit|send|complete)\b/iu;

const DOC_QUESTION = /^(?:do|does|is|are|can|should|could|would|will|what|when|where|which|who|why|how)\b/iu;

const BULLET_PREFIX = /^(?:[-*•–—▪◦·]|\d{1,2}[.)]|[a-z][.)])\s+/iu;

/** "Attachment A: Self-Representation ..." lines name a file in the packet. */
const ATTACHMENT_LINE = /^(?:attachment|exhibit|appendix|schedule)\s+[A-Z0-9]{1,4}\s*[:.–\-—]\s*(.+)$/iu;

/** Named government forms such as "SBA Form 413" or "Form W-9". */
const NAMED_FORM_LINE = /^(?:SBA\s+|IRS\s+)?Form\s+(?:W-?9|\d{2,5}|[A-Z]{1,3}-?\d+)\b[^.!?]{0,80}$/iu;

/** Words that name a file a founder can provide. */
const DOC_OBJECT_WORD =
  /\b(?:w-?9|id|identification|licen[cs]es?|permits?|receipts?|registrations?|certificates?|letters?|statements?|returns?|financials?|plans?|decks?|budget|insurance|quotes?|estimates?|bids?|invoices?|contracts?|agreements?|approvals?|resumes?|cvs?|transcripts?|checks?|ownership|documentation|proof|pictures?|photographs?|photos?|filings?|articles|bylaws|ein|uei|duns|entity|resale|tax|payroll|wages|leases?|mou|references?|recommendations?|bank|credit|balance|schematics?|drawings?|renderings?|deeds?|waivers?|liens?|inspections?|forms?|authorizations?|budget\s+worksheet)\b/iu;

/** A list item that names nothing specific enough to collect. */
const GENERIC_LABEL =
  /^(?:(?:all|any|the|your|appropriate|other|additional|relevant|necessary|supporting|required|completed|complete|signed|current|copy\s+of|proof\s+of)\s+)*(?:documentation|documents?|materials?|files?|information|paperwork|attachments?|application|application\s+(?:form|packet)|forms?|checklist|items?|evidence)$/iu;

/** Words that start a sentence or rule, never a document name. */
const REJECT_START =
  /^(?:to|for|if|you|your|this|these|those|all|any|submit|applicants?|businesses?|companies|startups?|eligible|please|note|must|should|will|we|our|contact|click|download|apply|applications?|only|new|existing|for-profit|nonprofits?|individuals|organizations?|entities|get|view|read|see|learn|visit|call|email|questions?|how|what|where|when|why|who)\b/iu;

/** Identifiers that are not a file to upload. */
const NOT_A_FILE_LABEL = /^(?:ein|uei|duns|unique entity id|sam\.?gov(?:\s+registration)?)$/iu;

/** Document names a page can ask the founder to submit in plain prose. */
const PROSE_DOCUMENT_PATTERNS = [
  /\b(?:W-?9|SAM\.gov registration|Unique Entity ID|UEI|DUNS|EIN|501\(c\)\(3\) determination letter|IRS determination letter|determination letter|business license|state registration|certificate of good standing|letter of good standing|certificate of occupancy|articles of incorporation|articles of organization|articles of formation|certificate of formation|bylaws|board of directors list|financial statements?|audited financials?|tax returns?|bank statements?|letters? of (?:support|commitment|recommendation)|memorandum of understanding|resumes?|CVs?|biosketches?|organizational chart|logic model|budget (?:narrative|justification|worksheet)|indirect cost rate agreement|certificate of insurance|lease agreement|business permits?|transcripts?|photo ID|personal financial statement|business plans?|pitch decks?|executive summar(?:y|ies)|profit and loss statements?|P&L statements?|balance sheets?|cash flow statements?|income statements?|operating agreement|shareholder agreement|resale certificate|sales tax (?:permit|license|reports?)|business registration|credit reports?|purchase (?:and sale )?agreement|property deeds?|pictures?|photographs?|photos?|copies of receipts?|receipts?|cancell?ed checks?|lien waivers?|release of lien|lien|inspections?|written approval from (?:the )?(?:property |building )?owner|itemized invoices?|invoices?)\b/giu,
  /\b(?:copy of (?:the |your |a )?|signed |current |the |your |a )lease(?: agreement)?\b/giu,
  /\b(?:vendor|supplier|contractor|equipment)\s+(?:quotes?|estimates?|bids?)\b/giu,
  /\b(?:(?:two|three|2|3)\s+)?(?:written|detailed|itemized)\s+(?:cost\s+|construction\s+)?(?:estimates?|quotes?|bids?)\b/giu,
  /\b(?:estimates?|quotes?|bids?)\s+from\s+(?:vendors?|suppliers?|contractors?)\b/giu,
  /\b(?:expense|cost|project|construction)\s+(?:quotes?|estimates?|bids?)\b/giu,
  /\bproof of (?:a\s+)?(?:address|ownership(?:\/lease)?|business registration|good standing|payment|purchase|funds?)(?:\s+with\s+the\s+[^.,;\n]{1,40})?\b/giu,
  /\bACH\s+(?:payment\s+)?(?:form|authorization|details|information)\b/giu,
  /\bSBA\s+form\s+\d{2,5}(?:\s+[A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+){0,4})?/giu,
];

function decodeEntities(value) {
  return String(value ?? "")
    .replace(/&#x([0-9a-f]{2,5});/giu, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&#(\d{2,5});/gu, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&nbsp;/giu, " ")
    .replace(/&amp;/giu, "&")
    .replace(/&quot;/giu, '"')
    .replace(/&apos;|&#0?39;/giu, "'")
    .replace(/&[lr]squo;/giu, "'")
    .replace(/&[lr]dquo;/giu, '"')
    .replace(/&ndash;/giu, "-")
    .replace(/&mdash;/giu, "-")
    .replace(/&lt;/giu, "<")
    .replace(/&gt;/giu, ">");
}

function cleanText(value) {
  return decodeEntities(value)
    .replace(/\s+/gu, " ")
    .trim();
}

/** Same file, whichever extra words a label adds: "Signed W-9" equals "Copy of your W-9". */
function documentKey(label) {
  const words = cleanText(label)
    .replace(/\([^)]*\)/gu, " ")
    .toLowerCase()
    .replace(/\bw\s*-?\s*9\b/gu, "w9")
    .replace(/\b(?:copy|copies)\s+of\b/gu, " ")
    .replace(/\breturns\b/gu, "return")
    .split(/[^a-z0-9]+/u)
    .filter(Boolean)
    .filter(
      (word) =>
        ![
          "the",
          "a",
          "an",
          "your",
          "our",
          "of",
          "form",
          "signed",
          "current",
          "completed",
          "complete",
          "detailed",
          "itemized",
          "written",
          "required",
          "supporting",
        ].includes(word),
    )
    .map((word) => (word.length > 3 ? word.replace(/s$/u, "") : word));
  return [...new Set(words)].sort().join(" ");
}

/** Clean one label while keeping the funder's own wording. */
function cleanLabel(raw) {
  let label = cleanText(raw)
    .replace(BULLET_PREFIX, "")
    .replace(
      /^(?:required\s+documents?|required\s+documentation|required\s+document|documents?|attachment)\s*:\s*/iu,
      "",
    )
    .replace(/^[\u201c\u201d"']+|[\u201c\u201d"']+$/gu, "")
    .replace(/[.;:,]+$/u, "")
    .replace(/^(?:a|an|the)\s+/iu, "")
    .trim();
  // A very long trailing parenthetical is a note, not part of the file name.
  if (label.length > 110) label = label.replace(/\s*\([^)]*\)\s*$/u, "").trim();
  if (label.length > MAX_LABEL) {
    label = label
      .slice(0, MAX_LABEL)
      .replace(/\s+\S*$/u, "")
      .trim();
  }
  if (label.length >= 2 && /^[a-z]/u.test(label)) {
    label = label.charAt(0).toUpperCase() + label.slice(1);
  }
  if (/^w9$/iu.test(label)) label = "W-9";
  return label;
}

function isHeadingLike(line) {
  if (line.length > 160) return false;
  if (/\?$/u.test(line)) return false;
  const matches = [...line.matchAll(new RegExp(SECTION_HEADING.source, "giu"))];
  for (const match of matches) {
    // A heading can follow a rule sentence on the same line; check its own clause.
    const lead = line.slice(0, (match.index ?? 0) + match[0].length);
    const clauseStart = Math.max(
      lead.lastIndexOf(". "),
      lead.lastIndexOf("; "),
      lead.lastIndexOf("! "),
      lead.lastIndexOf("? "),
    );
    const clause = clauseStart >= 0 ? lead.slice(clauseStart + 1) : lead;
    if (looksLikeRule(clause) || NOT_DOC_HEADING.test(clause)) continue;
    if (/:$/u.test(line)) return true;
    if (/[.!]$/u.test(line)) {
      if (/:[^?]*[.,;]/u.test(line)) return true;
      continue;
    }
    if ((match.index ?? 0) <= 24 && line.split(/\s+/u).filter(Boolean).length <= 10) return true;
  }
  return false;
}

function isOptionalOrNegated(text) {
  return OPTIONAL_OR_NEGATED.test(text);
}

/** True when a line reads like a whole sentence, not a list item. */
function looksLikeSentence(stripped, { allowEndPeriod = false } = {}) {
  if (stripped.length > 140) return true;
  if (/[.!?]\s+[A-Z0-9(]/u.test(stripped)) return true;
  if (!allowEndPeriod && /[.!?]$/u.test(stripped)) return true;
  return stripped.split(/\s+/u).filter(Boolean).length > 16;
}

/** True when a bullet line is a rule about the program, not a document request. */
function looksLikeRule(stripped) {
  return /\b(?:is|are|was|were|must|should|will|shall|can|may)\s+(?:be\s+|only\s+)?(?:required|eligible|available|accepted|considered|processed|reimbursed|paid|due|submitted|awarded)\b/iu.test(
    stripped,
  );
}

/** Pull documents from an explicit heading and the lines below it. */
function readListedDocuments(lines, push) {
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    if (!isHeadingLike(line)) continue;
    const colonAt = line.indexOf(":");
    const head = colonAt > 0 ? line.slice(0, colonAt) : "";
    const inline = colonAt > 0 ? cleanText(line.slice(colonAt + 1)) : "";
    if (
      head &&
      inline &&
      SECTION_HEADING.test(head) &&
      !/\?$/u.test(line) &&
      !looksLikeRule(inline) &&
      !FUNDER_PROVIDES.test(inline) &&
      !CERTIFICATION_STATEMENT.test(inline) &&
      !SUBMISSION_RULE.test(inline) &&
      !POST_AWARD.test(inline)
    ) {
      const parts = inline
        .split(/;\s*|,\s*(?:and\s+)?|\s+and\s+|\s+(?=\d{1,2}[.)]\s)/iu)
        .map(cleanLabel)
        .filter(Boolean);
      if (parts.length >= 1) {
        for (const part of parts) push(part, { explicit: true });
      }
    }
    let count = 0;
    for (let next = index + 1; next < lines.length && next <= index + 40; next += 1) {
      const raw = lines[next] ?? "";
      if (!raw) {
        if (count > 0) break;
        continue;
      }
      if (next > index + 1 && isHeadingLike(raw)) break;
      if (count > 0 && raw.length > 140) break;
      const bullet = BULLET_PREFIX.test(raw);
      const stripped = raw.replace(BULLET_PREFIX, "");
      const attachment = ATTACHMENT_LINE.test(stripped);
      const namedForm = NAMED_FORM_LINE.test(stripped);
      const documentWord =
        attachment ||
        namedForm ||
        DOC_OBJECT_WORD.test(stripped) ||
        /^(?:sections?|parts?)\s+\d/iu.test(stripped);
      const allowedStart = bullet || /^[A-Z0-9\u201c(]/u.test(stripped);
      const itemLike =
        documentWord &&
        stripped.length >= 2 &&
        !looksLikeSentence(stripped, { allowEndPeriod: true }) &&
        !REJECT_START.test(stripped) &&
        !looksLikeRule(stripped) &&
        !POST_AWARD.test(stripped) &&
        (bullet ||
          attachment ||
          namedForm ||
          (allowedStart && !/^[.!?,;]$/u.test(stripped) && (!/:$/u.test(stripped) || stripped.length <= 80)));
      if (!itemLike) {
        if (count > 0) break;
        if (next - index > 4) break;
        continue;
      }
      const label = cleanLabel(raw);
      if (label) push(label, { explicit: true });
      count += 1;
    }
  }
}

/** Named forms such as "SBA Form 413 Personal Financial Statement" on their own line. */
function readNamedFormLines(lines, push) {
  for (const raw of lines) {
    const line = cleanText(raw);
    if (line.length < 6 || line.length > MAX_LABEL) continue;
    if (!NAMED_FORM_LINE.test(line)) continue;
    if (looksLikeSentence(line)) continue;
    const label = cleanLabel(line);
    if (label) push(label, { explicit: true });
  }
}

/** The sentence around a match, as admin-requirements reads it. */
function sentenceAround(text, index, length) {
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
  while (start < index && /\s/u.test(text[start] ?? "")) start += 1;
  while (end > index + length && /\s/u.test(text[end - 1] ?? "")) end -= 1;
  if (end - start > 900) {
    start = Math.max(start, index - 300);
    end = Math.min(end, index + length + 300);
  }
  return text.slice(start, end).trim();
}

/** Pull named documents from sentences that ask the applicant to submit them. */
function readProseDocuments(text, push) {
  for (const pattern of PROSE_DOCUMENT_PATTERNS) {
    const global = new RegExp(
      pattern.source,
      pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`,
    );
    for (const match of text.matchAll(global)) {
      const quote = sentenceAround(text, match.index ?? 0, match[0].length);
      if (quote.length < 12) continue;
      if (/\?/u.test(quote) || DOC_QUESTION.test(quote) || /^Form question:/iu.test(quote)) continue;
      if (
        FUNDER_PROVIDES.test(quote) ||
        SUBMISSION_RULE.test(quote) ||
        CERTIFICATION_STATEMENT.test(quote) ||
        POST_AWARD.test(quote)
      )
        continue;
      const at = quote.indexOf(match[0]);
      const localWindow =
        at >= 0
          ? quote.slice(Math.max(0, at - 60), at + match[0].length + 40)
          : quote;
      if (isOptionalOrNegated(localWindow)) continue;
      const before = at > 0 ? REQUIRED_CONTEXT.test(quote.slice(0, at)) : false;
      const after =
        at >= 0 && !before
          ? REQUIRED_CONTEXT_AFTER.test(quote.slice(at + match[0].length))
          : false;
      if (!before && !after && !(at <= 0 && REQUIRED_CONTEXT.test(quote))) continue;
      if (/^[^.:\n]{3,90}:\s*\d{1,3}\s*(?:pages?|words?|characters?)\s*$/u.test(quote)) continue;
      const label = cleanLabel(match[1] ?? match[0]);
      if (label) push(label, { explicit: false });
    }
  }
}

/**
 * Read the required documents a funder page names.
 *
 * Returns a short list of labels in the funder's own words. Explicit lists
 * come first; near-duplicate labels merge; the list is capped at 12.
 */
export function extractRequiredDocuments(text, { max = MAX_DOCUMENTS } = {}) {
  const limit = Math.max(0, Math.min(MAX_DOCUMENTS, Number.isFinite(max) ? Math.floor(max) : MAX_DOCUMENTS));
  const source = String(text ?? "").replace(/\r/gu, "\n");
  const lines = source.split(/\n+/u).map(cleanText).filter(Boolean);
  const list = [];
  const keys = [];

  const push = (raw, { explicit }) => {
    if (list.length >= limit) return;
    const label = cleanLabel(raw);
    if (!label || label.length < 2 || label.length > MAX_LABEL) return;
    if (NOT_A_FILE_LABEL.test(label)) return;
    if (GENERIC_LABEL.test(label)) return;
    if (/\?/u.test(label) || DOC_QUESTION.test(label)) return;
    if (isOptionalOrNegated(label)) return;
    if (REJECT_START.test(label)) return;
    if (!explicit && !DOC_OBJECT_WORD.test(label) && !NAMED_FORM_LINE.test(label)) return;
    const key = documentKey(label);
    if (!key || keys.includes(key)) return;
    keys.push(key);
    list.push(label);
  };

  if (limit === 0 || !source.trim()) return [];
  readListedDocuments(lines, push);
  readNamedFormLines(lines, push);
  readProseDocuments(source, push);
  return list;
}
