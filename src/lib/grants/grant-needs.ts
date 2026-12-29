import type { GrantRequirementBOM } from "@/lib/ai/rfp-parser";
import { SAM_REGISTRATION_UI_VISIBLE } from "./sam-registration";

export type GrantNeedsOptions = { includeSam?: boolean };

const SAM_INFO_KEYS = new Set(["uei"]);
const SAM_DOCUMENT_KEYS = new Set([
  "sam_registration_record",
  "sam_gov_registration",
  "uei_number",
]);

function showsSam(options: GrantNeedsOptions): boolean {
  return options.includeSam ?? SAM_REGISTRATION_UI_VISIBLE;
}

/**
 * What each grant needs from the founder, read only from that grant's own
 * checked words.
 *
 * The listing, the notice AutoGrant read, and the saved record each state
 * different things. One program asks for an EIN; another does not mention it.
 * One asks for a business plan and a tax return; another asks for a W-9 and a
 * vendor quote. This module keeps those facts apart:
 *
 * - EIN: does this program's own text require an EIN, rule it out, or stay
 *   silent? Silence is `not_stated`, never "no EIN needed".
 * - Info: the base facts the program names, such as a SAM.gov UEI, a minimum
 *   time in business, or a cap on employees.
 * - Documents: files the founder must upload, kept apart from the documents
 *   AutoGrant writes (the notice's draftable documents).
 *
 * Nothing here guesses. Every item points back to the sentence or field that
 * stated it, and an item with no evidence is never added.
 */

export type EinStatus = "required" | "not_required" | "not_stated";

export type EinNeed = {
  status: EinStatus;
  /** The sentence that decided the answer, or null when the record is silent. */
  evidence: string | null;
};

export type InfoNeed = {
  key: string;
  label: string;
  detail: string;
  evidence: string | null;
};

export type DocumentNeed = {
  key: string;
  name: string;
  /** "write" documents are drafted in the studio; "upload" files come from the founder. */
  kind: "write" | "upload";
  source: "notice" | "record" | "standard";
  mandatory: boolean;
  evidence: string | null;
  /** Vault slot keys or category tags that count as having this upload file. */
  vaultTags?: readonly string[];
};

export type GrantNeeds = {
  ein: EinNeed;
  info: InfoNeed[];
  documents: DocumentNeed[];
};

export type GrantNeedsRecord = {
  title?: string | null | undefined;
  summaryText?: string | null | undefined;
  eligibilityLine?: string | null | undefined;
  eligibilityReason?: string | null | undefined;
  prerequisites?: readonly string[] | null | undefined;
  /** Vault slot keys the record already names, such as "w9" or "business_plan". */
  requiredDocuments?: readonly string[] | null | undefined;
  minMonthsInBusiness?: number | null | undefined;
  maxEmployees?: number | null | undefined;
  minEmployees?: number | null | undefined;
  costSharingRequired?: boolean | null | undefined;
  demographicSetAsides?: readonly string[] | null | undefined;
  directoryOnly?: boolean | null | undefined;
  geographicScope?:
    | {
        level?: string | null | undefined;
        allowedStates?: readonly string[] | null | undefined;
        allowedCities?: readonly string[] | null | undefined;
        allowedCounties?: readonly string[] | null | undefined;
      }
    | null
    | undefined;
  screen?:
    | {
        federal?: boolean | undefined;
        requiresUei?: boolean | undefined;
        requiresEin?: boolean | undefined;
      }
    | null
    | undefined;
};

export type GrantNeedsNotice = {
  /** Draftable documents found in the notice, as the studio lists them. */
  requiredDocuments?: readonly {
    type: string;
    label: string;
    noticeTitle?: string | undefined;
    assumed?: boolean | undefined;
  }[];
  bom?:
    | Pick<
        GrantRequirementBOM,
        "userRequiredEvidence" | "administrativeRequirements" | "guidelinesUrl"
      >
    | null
    | undefined;
};

const EIN_NOT_REQUIRED: readonly RegExp[] = [
  /\b(?:no|not\s+need(?:ed)?(?:\s+to\s+have)?|without|do(?:es)?\s+not\s+(?:need|require)|don'?t\s+(?:need|require)|not\s+required\s+to\s+have)\s+(?:an?\s+|your\s+)?(?:valid\s+)?(?:EIN|Employer Identification Number)\b/iu,
  /\b(?:EIN|Employer Identification Number)\b[^.\n]{0,45}?\b(?:is\s+not|isn'?t|are\s+not|not)\s+(?:required|needed|mandatory)\b/iu,
  /\b(?:EIN|Employer Identification Number)\b[^.\n]{0,30}?\b(?:optional|not required|not needed)\b/iu,
];

const EIN_REQUIRED: readonly RegExp[] = [
  /\b(?:EIN|Employer Identification Number)\b[^.\n]{0,60}?\b(?:required|needed|mandatory|must|shall)\b/iu,
  /\b(?:require[sd]?|must\s+(?:have|provide|include|submit|show|give|enter)|needs?\s+(?:to\s+have\s+)?|have\s+to\s+have\s+|with|provide|enter|submit|include|give|list|register\s+with)\s+(?:a\s+|an\s+|your\s+)?(?:valid\s+|active\s+)?(?:EIN|Employer Identification Number)\b/iu,
  // A grant's own rules or summary that names an EIN expects the applicant to
  // have one unless the sentence rules it out.
  /\b(?:EIN|Employer Identification Number)\b/iu,
];

function trimEvidence(sentence: string): string {
  const clean = sentence.replace(/\s+/gu, " ").trim();
  return clean.length > 240 ? `${clean.slice(0, 237)}…` : clean;
}

function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/gu, " ")
    .trim()
    .split(/(?<=[.!?])\s+(?=[A-Z0-9“"'(])/u)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

/** Every sentence of the grant's own words, with where it came from. */
function recordSentences(record: GrantNeedsRecord): string[] {
  const out: string[] = [];
  for (const line of record.prerequisites ?? []) {
    const clean = String(line ?? "").trim();
    if (clean) out.push(clean);
  }
  for (const text of [record.summaryText, record.eligibilityLine, record.eligibilityReason]) {
    if (!text?.trim()) continue;
    out.push(...splitSentences(text));
  }
  return out;
}

function firstMatch(
  sentences: readonly string[],
  patterns: readonly RegExp[],
): { sentence: string; pattern: RegExp } | null {
  for (const sentence of sentences) {
    for (const pattern of patterns) {
      if (pattern.test(sentence)) return { sentence, pattern };
    }
  }
  return null;
}

const OPERATING_NOT_REQUIRED =
  /\b(?:(?:does|do|will)\s+not\s+(?:need|have|require)\s+(?:to\s+)?(?:be\s+)?operat(?:e|ing)|(?:is|are)\s+not\s+required\s+to\s+(?:be\s+)?operat(?:e|ing)|no\s+need\s+to\s+(?:be\s+)?operat(?:e|ing))\b/iu;

const OPERATING_REQUIRED: readonly RegExp[] = [
  /\b(?:already|actively|currently)\s+operating\b/iu,
  /\boperating\s+(?:u\.?s\.?\s+)?(?:for[- ]profit\s+)?business(?:es)?\s+(?:with|that|which|and|for|in)\b/iu,
  /\b(?:business|company|applicant|organization)\s+(?:must|shall|should|needs?\s+to)\s+be\s+(?:already\s+|actively\s+|currently\s+)?operating\b/iu,
  /\b(?:must|shall|should|needs?\s+to)\s+be\s+(?:an?\s+)?(?:already\s+|actively\s+|currently\s+)?operating\s+(?:business|company)\b/iu,
  /\bopen\s+and\s+operating\b/iu,
];

/**
 * True only when the program's own checked words say the Applicant must
 * already be operating. The rule comes from the record, never from a grant ID,
 * so every program with the same published rule gets the same gate.
 */
export function recordRequiresOperatingBusiness(
  record: Pick<
    GrantNeedsRecord,
    "summaryText" | "eligibilityLine" | "eligibilityReason" | "prerequisites"
  >,
): boolean {
  for (const sentence of recordSentences(record)) {
    if (OPERATING_NOT_REQUIRED.test(sentence)) continue;
    if (OPERATING_REQUIRED.some((pattern) => pattern.test(sentence))) return true;
  }
  return false;
}

/** Does this grant's own checked text ask for an EIN? */
export function einNeed(record: GrantNeedsRecord): EinNeed {
  const sentences = recordSentences(record);
  const negated = firstMatch(sentences, EIN_NOT_REQUIRED);
  if (negated) return { status: "not_required", evidence: trimEvidence(negated.sentence) };
  if (record.screen?.requiresEin === true) {
    return { status: "required", evidence: null };
  }
  const required = firstMatch(sentences, EIN_REQUIRED);
  if (required) return { status: "required", evidence: trimEvidence(required.sentence) };
  return { status: "not_stated", evidence: null };
}

/** Short words for the EIN answer, used on cards and in the studio. */
export function einLabel(status: EinStatus): string {
  if (status === "required") return "EIN required";
  if (status === "not_required") return "No EIN needed";
  return "EIN not stated";
}

/** One plain line that explains the EIN answer without guessing. */
export function einExplanation(need: EinNeed): string {
  if (need.status === "required") {
    return "This grant asks for an EIN. You can get one from the IRS at no cost.";
  }
  if (need.status === "not_required") {
    return "This grant does not ask for an EIN.";
  }
  return "The listing does not say if you need an EIN. Check the funder's page.";
}

const STATE_NAMES: Record<string, string> = {
  AL: "Alabama",
  AK: "Alaska",
  AZ: "Arizona",
  AR: "Arkansas",
  CA: "California",
  CO: "Colorado",
  CT: "Connecticut",
  DE: "Delaware",
  FL: "Florida",
  GA: "Georgia",
  HI: "Hawaii",
  ID: "Idaho",
  IL: "Illinois",
  IN: "Indiana",
  IA: "Iowa",
  KS: "Kansas",
  KY: "Kentucky",
  LA: "Louisiana",
  ME: "Maine",
  MD: "Maryland",
  MA: "Massachusetts",
  MI: "Michigan",
  MN: "Minnesota",
  MS: "Mississippi",
  MO: "Missouri",
  MT: "Montana",
  NE: "Nebraska",
  NV: "Nevada",
  NH: "New Hampshire",
  NJ: "New Jersey",
  NM: "New Mexico",
  NY: "New York",
  NC: "North Carolina",
  ND: "North Dakota",
  OH: "Ohio",
  OK: "Oklahoma",
  OR: "Oregon",
  PA: "Pennsylvania",
  RI: "Rhode Island",
  SC: "South Carolina",
  SD: "South Dakota",
  TN: "Tennessee",
  TX: "Texas",
  UT: "Utah",
  VT: "Vermont",
  VA: "Virginia",
  WA: "Washington",
  WV: "West Virginia",
  WI: "Wisconsin",
  WY: "Wyoming",
  DC: "District of Columbia",
};

function stateList(codes: readonly string[] | null | undefined): string {
  const clean = (codes ?? []).filter((code) => code && code.toUpperCase() !== "ALL");
  return [...new Set(clean.map((code) => STATE_NAMES[code.toUpperCase()] ?? code))].join(", ");
}

const OWNER_WORDS: Record<string, string> = {
  women_owned: "women-owned businesses",
  woman_owned: "women-owned businesses",
  veteran_owned: "veteran-owned businesses",
  veteran: "veteran-owned businesses",
  minority_owned: "minority-owned businesses",
  african_diaspora: "Black-owned businesses",
  black_owned: "Black-owned businesses",
  hispanic_owned: "Hispanic or Latino founders",
  asian_owned: "Asian American founders",
  pacific_islander_owned: "Pacific Islander founders",
  indigenous_owned: "Native American or Indigenous founders",
  mena_owned: "Middle Eastern or North African founders",
  lgbtq: "LGBTQ+ founders",
  lgbtq_owned: "LGBTQ+ founders",
  rural: "rural businesses",
  rural_business: "rural businesses",
  immigrant_owned: "immigrant or refugee founders",
  refugee_owned: "immigrant or refugee founders",
  military_spouse_owned: "military spouses",
  disability_owned: "founders with a disability",
  hubzone_or_low_income: "low-income or HUBZone founders",
  justice_impacted: "justice-impacted founders",
  student: "students",
  student_founder: "students",
  youth: "young founders",
};

const INFO_RULES: ReadonlyArray<{
  key: string;
  label: string;
  detail: string;
  pattern: RegExp;
}> = [
  {
    key: "uei",
    label: "SAM.gov registration (UEI)",
    detail: "The grant asks for an active SAM.gov registration and Unique Entity ID (UEI).",
    pattern: /\b(?:SAM\.gov|UEI|Unique Entity (?:ID|Identifier))\b/iu,
  },
  {
    key: "years",
    label: "How long you have been in business",
    detail: "The grant sets a minimum time your business must have been open.",
    pattern:
      /\b(?:in business|operating|operated|open|formed|founded)\b[^.\n]{0,50}\b(?:at least|for|minimum|more than|over)\b[^.\n]{0,25}\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b[^.\n]{0,15}\b(?:years?|months?)\b/iu,
  },
  {
    key: "employees",
    label: "How many people you employ",
    detail: "The grant sets a limit on the number of employees.",
    pattern:
      /\b(?:(?:five|ten|twenty|fifty|\d+)\s+(?:or\s+(?:fewer|less)|full-time)?\s*(?:employees|staff|workers|people)|(?:fewer|less|more)\s+than\s+[a-z\d-]+\s+(?:employees|staff|workers))\b/iu,
  },
  {
    key: "revenue",
    label: "Your revenue or sales",
    detail: "The grant sets a limit on your yearly revenue or sales.",
    pattern:
      /\b(?:(?:annual|yearly|gross)\s+(?:revenue|sales|receipts|income)|(?:revenue|sales|receipts)\b[^.\n]{0,35}\b(?:no more than|under|below|less than|up to|not exceed))\b/iu,
  },
  {
    key: "registration",
    label: "State business registration",
    detail: "The grant asks for a business registered in its state.",
    pattern:
      /\b(?:registered\s+(?:for-profit\s+)?business|registered\s+with\s+the\s+state|state registration|articles of incorporation|business license|registered\s+in\s+[A-Z][a-z]+)\b/iu,
  },
  {
    key: "match",
    label: "Matching money",
    detail: "The grant may ask you to put in some of your own money.",
    pattern: /\b(?:matching (?:funds?|money)|cost[- ]?shar(?:e|ing)|match requirement)\b/iu,
  },
];

/** Base facts the grant names, with the sentence that names each one. */
export function infoNeeds(record: GrantNeedsRecord, options: GrantNeedsOptions = {}): InfoNeed[] {
  const showSam = showsSam(options);
  const sentences = recordSentences(record);
  const needs: InfoNeed[] = [];
  const seen = new Set<string>();
  const add = (need: InfoNeed) => {
    if (seen.has(need.key)) return;
    seen.add(need.key);
    needs.push(need);
  };

  for (const rule of INFO_RULES) {
    if (!showSam && SAM_INFO_KEYS.has(rule.key)) continue;
    const found = firstMatch(sentences, [rule.pattern]);
    if (found) {
      add({
        key: rule.key,
        label: rule.label,
        detail: rule.detail,
        evidence: trimEvidence(found.sentence),
      });
    }
  }

  if (showSam && (record.screen?.federal || record.screen?.requiresUei) && !seen.has("uei")) {
    add({
      key: "uei",
      label: "SAM.gov registration (UEI)",
      detail: "Federal grants need an active SAM.gov registration and Unique Entity ID (UEI).",
      evidence: null,
    });
  }

  const months = record.minMonthsInBusiness;
  if (typeof months === "number" && months > 0 && !seen.has("years")) {
    add({
      key: "years",
      label: "How long you have been in business",
      detail: `The grant asks for at least ${months} months in business.`,
      evidence: null,
    });
  }

  const max = record.maxEmployees;
  const min = record.minEmployees;
  if (typeof max === "number" && max > 0 && !seen.has("employees")) {
    add({
      key: "employees",
      label: "How many people you employ",
      detail: `The grant is for businesses with ${max} employees or fewer.`,
      evidence: null,
    });
  } else if (typeof min === "number" && min > 0 && !seen.has("employees")) {
    add({
      key: "employees",
      label: "How many people you employ",
      detail: `The grant asks for at least ${min} employees.`,
      evidence: null,
    });
  }

  if (record.costSharingRequired === true && !seen.has("match")) {
    add({
      key: "match",
      label: "Matching money",
      detail: "The grant asks you to put in some of your own money.",
      evidence: null,
    });
  }

  const scope = record.geographicScope;
  const states = stateList(scope?.allowedStates);
  const cities = (scope?.allowedCities ?? []).filter(Boolean).join(", ");
  const counties = (scope?.allowedCounties ?? []).filter(Boolean).join(", ");
  const places = [cities, counties, states].filter(Boolean).join("; ");
  if (places) {
    add({
      key: "location",
      label: "Where your business is located",
      detail: `The grant is limited to: ${places}.`,
      evidence: null,
    });
  }

  const owners = [
    ...new Set(
      (record.demographicSetAsides ?? [])
        .map((tag) => OWNER_WORDS[tag.toLowerCase()])
        .filter((word): word is string => Boolean(word)),
    ),
  ];
  if (owners.length && !seen.has("owner")) {
    add({
      key: "owner",
      label: "Owner group",
      detail: `The grant is limited to: ${owners.join(", ")}.`,
      evidence: null,
    });
  }

  return needs;
}

const DOC_KEY_NAMES: Record<string, string> = {
  ein: "EIN letter",
  ein_letter: "EIN letter",
  w9: "W-9 form",
  business_plan: "Business plan",
  tax_returns: "Business tax return",
  financial_statement: "Financial statement (profit and loss or balance sheet)",
  personal_financial_statement: "Personal financial statement",
  financial_projections: "Financial projections",
  vendor_quote: "Vendor or equipment quote",
  lease_agreement: "Signed lease",
  business_license: "Business license",
  good_standing: "Certificate of good standing",
  entity_proof: "Business formation record",
  determination_letter: "IRS 501(c)(3) letter",
  photo_id: "Photo ID",
  insurance_certificate: "Certificate of insurance",
  sam_registration_record: "SAM.gov registration record",
  pitch_deck: "Pitch deck or pitch video",
  founder_resume: "Resume or founder bio",
  support_letter: "Letter of support",
  milestone_metric: "Proof of traction, pilot, or sales",
  budget: "Budget or use of funds",
  menu_product_list: "Menu or price list",
  ownership_certification: "Ownership certification",
  portfolio: "Portfolio of past work",
  client_testimonials: "Customer testimonials",
  health_permit: "Health permit",
  servsafe: "Food safety certificate",
  commissary_agreement: "Shared kitchen agreement",
  federal_award_letter: "Federal award letter",
  technical_report: "Technical report",
  offtake_agreement: "Sales or offtake agreement",
  social_license: "Community or land agreement",
  mine_safety_plan: "Mine safety plan",
  export_license: "Export permit",
};

const DOC_TEXT_RULES: ReadonlyArray<{ key: string; pattern: RegExp }> = [
  {
    key: "ein_letter",
    pattern:
      /\b(?:EIN (?:confirmation )?letter|CP ?575|Employer Identification Number (?:confirmation )?letter)\b/iu,
  },
  { key: "w9", pattern: /\bW-?9\s*(?:form)?\b/iu },
  { key: "business_plan", pattern: /\bbusiness plan\b/iu },
  {
    key: "tax_returns",
    pattern: /\b(?:business )?tax returns?\b|\bform (?:1120|1040)\b/iu,
  },
  {
    key: "financial_statement",
    pattern:
      /\b(?:audited )?financial statements?\b|\bprofit and loss\b|\bbalance sheet\b|\bbank statements?\b/iu,
  },
  {
    key: "personal_financial_statement",
    pattern: /\bpersonal financial statement\b|\bincome verification\b/iu,
  },
  { key: "financial_projections", pattern: /\b(?:financial projections?|pro forma)\b/iu },
  {
    key: "vendor_quote",
    pattern:
      /\b(?:vendor|supplier|contractor|equipment)\s+(?:quotes?|estimates?|bids?)\b|\b(?:quotes?|estimates?|bids?|cost estimates?)\s+from\s+(?:vendors?|suppliers?|contractors?)\b|\b(?:cost estimates?|construction bids?|contractor bids?)\b/iu,
  },
  { key: "lease_agreement", pattern: /\b(?:lease(?: agreement)?|rental agreement|tenant agreement)\b/iu },
  {
    key: "business_license",
    pattern: /\b(?:business license|city license|state registration|registered business)\b/iu,
  },
  {
    key: "good_standing",
    pattern: /\b(?:certificate|letter) of good standing\b|\barticles of incorporation\b/iu,
  },
  {
    key: "determination_letter",
    pattern: /\b(?:501\(c\)\(3\) determination letter|IRS determination letter)\b/iu,
  },
  { key: "photo_id", pattern: /\b(?:photo ID|government ID|driver'?s? license|passport)\b/iu },
  {
    key: "insurance_certificate",
    pattern: /\b(?:certificate of insurance|proof of insurance|general liability)\b/iu,
  },
  { key: "pitch_deck", pattern: /\bpitch deck\b|\bpitch video\b|\bvideo\b/iu },
  { key: "founder_resume", pattern: /\b(?:resume|resumé|biography|biosketch)\b/iu },
  {
    key: "support_letter",
    pattern:
      /\bletters? of (?:support|commitment|recommendation)\b|\bmemorandum of understanding\b/iu,
  },
  {
    key: "milestone_metric",
    pattern: /\b(?:letter of intent|pilot results?|proof of sales|traction)\b/iu,
  },
  {
    key: "budget",
    pattern: /\b(?:budget (?:narrative|justification|worksheet)|line[- ]item budget)\b/iu,
  },
  {
    key: "menu_product_list",
    pattern: /\b(?:menu|product list|price list)\b/iu,
  },
  {
    key: "ownership_certification",
    pattern: /\b(?:women[- ]owned|minority[- ]owned|MWBE|ownership certification)\b/iu,
  },
  { key: "health_permit", pattern: /\b(?:health permit|food permit|retail food)\b/iu },
  { key: "servsafe", pattern: /\b(?:servsafe|food handler)\b/iu },
  {
    key: "commissary_agreement",
    pattern: /\b(?:commissary|shared kitchen)\b/iu,
  },
];

function plainDocName(key: string): string {
  const known = DOC_KEY_NAMES[key];
  if (known) return known;
  return key
    .split(/[\s_-]+/u)
    .filter(Boolean)
    .join(" ")
    .replace(/^\w/u, (letter) => letter.toUpperCase());
}

function docKeyForText(name: string): string {
  const clean = name.trim().toLowerCase();
  const direct = Object.keys(DOC_KEY_NAMES).find((key) => key === clean);
  if (direct) return direct;
  for (const rule of DOC_TEXT_RULES) {
    if (rule.pattern.test(name)) return rule.key;
  }
  return clean.replace(/[^a-z0-9]+/gu, "_").replace(/^_+|_+$/gu, "") || "document";
}

/**
 * Plain name for one saved document slot key, or the funder's own label.
 * Page-written labels keep their words; slot keys such as "w9" and
 * "business_plan" become a readable name.
 */
export function grantDocumentLabel(value: string): string {
  const clean = String(value ?? "").trim();
  if (!clean) return "";
  const slotKey = /^[a-z0-9]+(?:_[a-z0-9]+)*$/u.test(clean);
  if (!slotKey) return clean;
  return DOC_KEY_NAMES[docKeyForText(clean)] ?? plainDocName(clean);
}

/** Stable match key for a document name, used to match Vault files to a need. */
export function grantDocumentKey(name: string): string {
  return docKeyForText(String(name ?? "").trim());
}

const DOCUMENT_WORD_STOP = new Set([
  "the",
  "a",
  "an",
  "your",
  "of",
  "required",
  "form",
  "signed",
  "current",
  "completed",
  "complete",
  "detailed",
  "itemized",
  "written",
  "supporting",
]);

/**
 * Words that name one document, whichever extra words a label adds:
 * "Copy of your W-9" and "W-9 form" both become ["w9"].
 */
export function grantDocumentWords(name: string): string[] {
  return [
    ...new Set(
      String(name ?? "")
        .replace(/\([^)]*\)/gu, " ")
        .toLowerCase()
        .replace(/\bw\s*-?\s*9\b/gu, "w9")
        .replace(/\b(?:copy|copies)\s+of\b/gu, " ")
        .replace(/\breturns\b/gu, "return")
        .split(/[^a-z0-9]+/u)
        .filter(Boolean)
        .filter((word) => !DOCUMENT_WORD_STOP.has(word))
        .map((word) => (word.length > 3 ? word.replace(/s$/u, "") : word)),
    ),
  ].sort();
}

/** True when two labels name the same file. */
export function sameGrantDocument(left: string, right: string): boolean {
  const a = grantDocumentWords(left);
  const b = grantDocumentWords(right);
  return a.length > 0 && a.length === b.length && a.every((word, index) => word === b[index]);
}

/** One key for de-duplicating uploads that use different words for one file. */
export function grantDocumentUploadKey(name: string): string {
  return grantDocumentWords(name).join(" ");
}

function vaultTagsFor(key: string, ...extra: Array<string | null | undefined>): readonly string[] {
  return [...new Set([key, ...extra.filter((value): value is string => Boolean(value))])];
}

/** The grant's own words and notice, split into write and upload documents. */
export function documentNeeds(
  record: GrantNeedsRecord,
  notice?: GrantNeedsNotice | null,
  options: GrantNeedsOptions = {},
): DocumentNeed[] {
  const showSam = showsSam(options);
  const out: DocumentNeed[] = [];
  const seen = new Set<string>();
  const add = (need: DocumentNeed) => {
    if (!showSam && SAM_DOCUMENT_KEYS.has(need.key)) return;
    const id = `${need.kind}:${need.key}`;
    if (seen.has(id)) return;
    seen.add(id);
    out.push(need);
  };

  // Documents AutoGrant writes come only from the notice read or the usual
  // fallback document for the program type.
  for (const document of notice?.requiredDocuments ?? []) {
    const assumed = document.assumed === true;
    add({
      key: `write:${document.type}`,
      name: document.noticeTitle || document.label,
      kind: "write",
      source: assumed ? "standard" : "notice",
      mandatory: true,
      evidence: null,
    });
  }

  // Files the notice asks the founder to provide.
  for (const item of notice?.bom?.userRequiredEvidence ?? []) {
    const key = docKeyForText(item.name);
    add({
      key,
      name: DOC_KEY_NAMES[key] ?? item.name,
      kind: "upload",
      source: "notice",
      mandatory: item.isMandatory,
      evidence: item.evidenceQuote ?? null,
      vaultTags: vaultTagsFor(key, item.autoMatchVaultTag, item.evidenceId),
    });
  }
  for (const item of notice?.bom?.administrativeRequirements ?? []) {
    if (item.category !== "attachment") continue;
    const raw = item.label.replace(/^required document:\s*/iu, "").trim();
    if (!raw) continue;
    const key = docKeyForText(raw);
    add({
      key,
      name: DOC_KEY_NAMES[key] ?? plainDocName(raw),
      kind: "upload",
      source: "notice",
      mandatory: true,
      evidence: item.evidenceQuote ?? null,
      vaultTags: vaultTagsFor(key),
    });
  }

  // Files the saved record names by slot key.
  for (const raw of record.requiredDocuments ?? []) {
    const key = docKeyForText(String(raw));
    add({
      key,
      name: DOC_KEY_NAMES[key] ?? plainDocName(String(raw)),
      kind: "upload",
      source: "record",
      mandatory: true,
      evidence: null,
      vaultTags: vaultTagsFor(key),
    });
  }

  // Files the grant's own sentences ask for. A sentence can name more than one.
  for (const sentence of recordSentences(record)) {
    for (const rule of DOC_TEXT_RULES) {
      if (!rule.pattern.test(sentence)) continue;
      // "with an EIN" asks for the number, not the letter. Only an EIN letter
      // rule adds a file.
      add({
        key: rule.key,
        name: DOC_KEY_NAMES[rule.key] ?? plainDocName(rule.key),
        kind: "upload",
        source: "record",
        mandatory: true,
        evidence: trimEvidence(sentence),
        vaultTags: vaultTagsFor(rule.key),
      });
    }
  }

  return out;
}

/** Everything a founder needs for one grant, from its own checked record. */
export function grantNeeds(
  record: GrantNeedsRecord,
  notice?: GrantNeedsNotice | null,
  options: GrantNeedsOptions = {},
): GrantNeeds {
  return {
    ein: einNeed(record),
    info: infoNeeds(record, options),
    documents: documentNeeds(record, notice, options),
  };
}
