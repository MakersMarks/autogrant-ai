import { CUSTOM_DOC_SLOTS, coreDocSlots, inferVaultSlotKey } from "@/lib/grants";
import { getIndustryDocumentRequirements } from "@/lib/compliance/industry-documents";
import type { DocumentFact } from "@/lib/document-facts";

export type VaultCategoryTag = "legal_tax" | "license_permit" | "vendor_quote" | "financial";

export type IntakeSlot = {
  key: string;
  name: string;
  categoryTag: VaultCategoryTag | null;
  purpose: string;
};

export type IntakeAnalysis = {
  relevant: boolean;
  /** True when the file itself could not be read, rather than being off-topic. */
  unreadable?: boolean;
  confidence: number;
  documentType: string;
  slotKey: string;
  destinationLabel: string;
  categoryTag: VaultCategoryTag | null;
  purpose: string;
  summary: string;
  rejectionReason?: string;
  charactersRead: number;
  textTruncated: boolean;
  method: "ai" | "rules";
  note?: string;
  /** Facts the document itself prints, read from its text only. */
  facts?: DocumentFact[];
};

export type IntakeProfile = {
  entityType: string;
  lifecycleStage: string;
  industry: string;
  projectName?: string;
  fundingGoal?: string;
  fundingPurpose?: string;
};

export type IntakeClassificationInput = {
  text: string;
  fileName: string;
  description: string;
  profile: IntakeProfile;
  preferredSlotKey?: string;
};

const SLOT_PURPOSES: Record<string, string> = {
  ein: "Proves the entity's federal employer identification number for registrations and applications.",
  tax_returns: "Supports financial capacity, tax standing, and eligibility checks.",
  tax_document: "Supports tax standing or a funder's tax-document request.",
  good_standing: "Shows the entity is active and in good standing with its state.",
  photo_id: "Verifies the founder or authorized representative's identity.",
  business_plan:
    "Explains the business model, market, team, and milestones in a funder-ready narrative.",
  pitch_deck: "Provides a concise visual overview of the venture for reviewers and partners.",
  market_research: "Documents customer discovery, demand, and market assumptions.",
  entity_proof: "Proves legal formation, ownership, or tax-exempt status.",
  financial_statement: "Shows revenue, expenses, assets, and financial capacity.",
  founder_resume: "Documents founder experience, qualifications, and capacity to deliver.",
  support_letter: "Shows partner, customer, or community commitment to the project.",
  milestone_metric: "Evidences traction, pilot results, letters of intent, or milestones.",
  sam_registration_record:
    "Documents federal registration identifiers used in federal applications.",
  w9: "Provides the taxpayer identification information a funder may request.",
  vendor_quote: "Supports a budget line with a cost estimate or committed price.",
  business_license: "Shows the business holds its city or state business license.",
  lease_agreement: "Documents the proposed or current business location and occupancy terms.",
  insurance_certificate: "Shows liability coverage required by a landlord, funder, or food permit.",
  menu_product_list: "Shows the product lineup, pricing, and planned revenue drivers.",
  budget: "Breaks down startup costs and the use of requested funds.",
  financial_projections: "Shows forecast revenue, expenses, and break-even assumptions.",
  personal_financial_statement:
    "Documents the founder's personal finances and household income for HUD or lender review.",
  ownership_certification: "Documents women- or minority-owned business certification.",
  license_permit: "Shows the business holds a required license or permit.",
  health_permit: "Shows the food business holds its required health permit.",
  servsafe: "Shows food-safety certification for the team.",
  commissary_agreement: "Documents a commissary or kitchen agreement for food operations.",
  mineral_license: "Shows the host country's mineral exploration or extraction license.",
  msha_plan: "Documents the required mine safety plan (U.S. sites).",
  mine_safety_plan:
    "Documents the mine safety and health plan for the country where the site operates.",
  environmental_clearance: "Documents the host country's environmental permit or ESIA.",
  social_license: "Documents community consent, land access, or benefit-sharing agreements.",
  technical_report:
    "Documents the resource, reserve, and project economics in an independent technical report.",
  offtake_agreement: "Shows a buyer commitment, offtake term sheet, or letter of intent.",
  export_license: "Shows the permit required to export or transit minerals.",
  federal_award_letter: "Proves a federal SBIR/STTR Phase I or Phase II award.",
  determination_letter: "Proves 501(c)(3) tax-exempt status.",
  board_roster: "Identifies the nonprofit's governing board.",
  portfolio: "Shows the creative work and past delivery capacity.",
  client_testimonials: "Documents client satisfaction and market validation.",
  grant_guidelines: "Reference material for a specific funding opportunity's requirements.",
  other: "Supporting business or grant evidence that does not fit a preset category.",
};

const SLOT_CATEGORIES: Record<string, VaultCategoryTag> = {
  ein: "legal_tax",
  tax_returns: "legal_tax",
  tax_document: "legal_tax",
  good_standing: "legal_tax",
  photo_id: "legal_tax",
  entity_proof: "legal_tax",
  sam_registration_record: "legal_tax",
  w9: "legal_tax",
  determination_letter: "legal_tax",
  board_roster: "legal_tax",
  financial_statement: "financial",
  budget: "financial",
  financial_projections: "financial",
  personal_financial_statement: "financial",
  business_license: "license_permit",
  lease_agreement: "legal_tax",
  insurance_certificate: "legal_tax",
  ownership_certification: "legal_tax",
  menu_product_list: "vendor_quote",
  vendor_quote: "vendor_quote",
  license_permit: "license_permit",
  health_permit: "license_permit",
  servsafe: "license_permit",
  mineral_license: "license_permit",
  msha_plan: "license_permit",
  mine_safety_plan: "license_permit",
  environmental_clearance: "legal_tax",
  social_license: "legal_tax",
  technical_report: "financial",
  offtake_agreement: "financial",
  export_license: "license_permit",
  federal_award_letter: "legal_tax",
  commissary_agreement: "vendor_quote",
  portfolio: "vendor_quote",
  client_testimonials: "vendor_quote",
};

export function intakeSlotCatalog(profile: IntakeProfile): IntakeSlot[] {
  const byKey = new Map<string, IntakeSlot>();
  const add = (key: string, name: string) => {
    if (!key || byKey.has(key)) return;
    const categoryTag = SLOT_CATEGORIES[key] ?? null;
    byKey.set(key, {
      key,
      name,
      categoryTag,
      purpose: SLOT_PURPOSES[key] ?? "Reusable evidence for grant applications and compliance.",
    });
  };

  for (const slot of coreDocSlots(profile.entityType, profile.lifecycleStage))
    add(slot.key, slot.name);
  for (const slot of CUSTOM_DOC_SLOTS) add(slot.key, slot.name);
  for (const requirement of getIndustryDocumentRequirements(profile.industry, profile.entityType)) {
    add(requirement.key, requirement.name);
  }
  add("other", "Other business or grant document");
  return [...byKey.values()];
}

export function findIntakeSlot(catalog: readonly IntakeSlot[], key: string): IntakeSlot {
  return catalog.find((slot) => slot.key === key) ?? catalog[catalog.length - 1]!;
}

export function slugifySlotKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80);
}

/** A provider may return a label instead of a key. Map it back to the catalog. */
export function normalizeIntakeSlotKey(
  value: unknown,
  catalog: readonly IntakeSlot[],
  fallback?: string,
): string {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return fallback && catalog.some((slot) => slot.key === fallback) ? fallback : "other";
  const exact = catalog.find((slot) => slot.key.toLowerCase() === raw.toLowerCase());
  if (exact) return exact.key;
  const slug = slugifySlotKey(raw);
  const slugged = catalog.find((slot) => slot.key === slug);
  if (slugged) return slugged.key;
  const byName = catalog.find((slot) => slugifySlotKey(slot.name) === slug);
  if (byName) return byName.key;
  return fallback && catalog.some((slot) => slot.key === fallback) ? fallback : "other";
}

const BUSINESS_TERMS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\bgrant(?:s|ee|or)?\b/iu, label: "grant" },
  { pattern: /\bfund(?:ing|er|ed|raise|raising)?\b/iu, label: "funding" },
  { pattern: /\bapplicant|application|proposal|narrative\b/iu, label: "application" },
  { pattern: /\bnonprofit|501\s*\(c\)|charity|charitable\b/iu, label: "nonprofit" },
  { pattern: /\bbusiness|company|enterprise|venture|startup\b/iu, label: "business" },
  { pattern: /\bllc|incorporated|corporation|partnership|sole proprietor\b/iu, label: "entity" },
  {
    pattern: /\bein\b|employer identification|taxpayer identification|\bw-?9\b/iu,
    label: "tax id",
  },
  { pattern: /\btax(?:es|ation)?\b|form 1120|form 1040|tax return\b/iu, label: "tax" },
  { pattern: /\brevenue|profit|loss|balance sheet|cash flow|financial\b/iu, label: "financial" },
  {
    pattern: /\bbank statement|invoice|receipt|quote|estimate|bid\b/iu,
    label: "financial evidence",
  },
  {
    pattern:
      /\b(?:price|pricing|unit cost|cost estimate|lease|rent|tenant|landlord|rental agreement|articles of organization|secretary of state|registered agent|operating agreement|good standing|active status|utility bill|service address)\b/iu,
    label: "business record",
  },
  { pattern: /\bcontract|agreement|mou|memorandum of understanding\b/iu, label: "agreement" },
  {
    pattern: /\blicen[cs]e|permit|registration|certificate|certification\b/iu,
    label: "compliance",
  },
  { pattern: /\binsurance|payroll|employee|contractor|vendor\b/iu, label: "operations" },
  { pattern: /\bcustomer|client|market|product|service|project\b/iu, label: "business operations" },
  { pattern: /\bbudget|cost share|match(?:ing)? funds|expense|milestone\b/iu, label: "budget" },
  {
    pattern: /\bsam\.gov|\buei\b|\bcage\b|grants\.gov|login\.gov\b/iu,
    label: "federal registration",
  },
  {
    pattern: /\bboard of directors|founder|resume|curriculum vitae|\bcv\b|biosketch\b/iu,
    label: "team",
  },
  {
    pattern: /\bletter of support|commitment letter|partner|support(?:s|ed|ing)?\b/iu,
    label: "support",
  },
  {
    pattern: /\bcompliance|eligibility|award|funder|solicitation\b/iu,
    label: "funder requirements",
  },
  {
    pattern: /\b(?:selected to receive|notice of award|grant award|funding award|award letter)\b/iu,
    label: "award notice",
  },
];

const UNRELATED_TERMS: Array<{ pattern: RegExp; label: string }> = [
  {
    pattern: /\brecipe|ingredients?|preheat|bake|tablespoons?|teaspoons?|servings?\b/iu,
    label: "a recipe",
  },
  {
    pattern: /\bnovel|fiction|fanfic|fanfiction|short story|poem|poetry|lyrics?\b/iu,
    label: "fiction or creative writing",
  },
  { pattern: /\bchapter\s+(?:one|two|three|\d+)\b/iu, label: "a book chapter" },
  {
    pattern: /\btravel itinerary|vacation|holiday|hotel booking|boarding pass|flight\b/iu,
    label: "travel material",
  },
  {
    pattern: /\bmovie|film review|video game|game review|streaming series\b/iu,
    label: "entertainment",
  },
  { pattern: /\bhomework|syllabus|exam|quiz|worksheet|lesson plan\b/iu, label: "schoolwork" },
  { pattern: /\bastrology|horoscope|zodiac|tarot\b/iu, label: "astrology" },
  {
    pattern: /\bdating profile|social media post|meme|celebrity gossip\b/iu,
    label: "personal social content",
  },
];

const IDENTITY_TERMS: Array<{ pattern: RegExp; label: string }> = [
  {
    pattern:
      /\b(?:driver'?s? licen[cs]e|driving licen[cs]e|state id|identification card|passport|photo id|government id|date of birth|expiration date|expires?)\b/iu,
    label: "identity",
  },
];

function countMatches(text: string, pattern: RegExp): number {
  const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
  return [...text.matchAll(new RegExp(pattern.source, flags))].length;
}

export type DocumentSignals = {
  bodyBusinessScore: number;
  bodyBusinessLabels: string[];
  bodyIdentityScore: number;
  bodyUnrelatedScore: number;
  unrelatedLabel?: string;
};

export function scoreDocumentSignals(
  text: string,
  _fileName?: string,
  _description?: string,
): DocumentSignals {
  // Only the document body counts as evidence. A business-sounding file name
  // or description is not proof: a misleading label must not make an unrelated
  // file eligible for the Vault.
  const body = text.slice(0, 250_000);
  let bodyBusinessScore = 0;
  const bodyBusinessLabels = new Set<string>();
  for (const term of BUSINESS_TERMS) {
    const bodyHits = countMatches(body, term.pattern);
    if (bodyHits > 0) {
      bodyBusinessScore += Math.min(bodyHits, 4);
      bodyBusinessLabels.add(term.label);
    }
  }
  let bodyIdentityScore = 0;
  for (const term of IDENTITY_TERMS) {
    const bodyHits = countMatches(body, term.pattern);
    if (bodyHits > 0) bodyIdentityScore += Math.min(bodyHits, 4);
  }
  let bodyUnrelatedScore = 0;
  let unrelatedLabel: string | undefined;
  for (const term of UNRELATED_TERMS) {
    const bodyHits = countMatches(body, term.pattern);
    if (bodyHits > 0) {
      bodyUnrelatedScore += Math.min(bodyHits, 4);
      unrelatedLabel ??= term.label;
    }
  }
  return {
    bodyBusinessScore,
    bodyBusinessLabels: [...bodyBusinessLabels],
    bodyIdentityScore,
    bodyUnrelatedScore,
    ...(unrelatedLabel ? { unrelatedLabel } : {}),
  };
}

/** The readable contents must show business, grant, compliance, or identity evidence. */
export function hasContentEvidence(signals: DocumentSignals): boolean {
  return signals.bodyBusinessScore > 0 || signals.bodyIdentityScore > 0;
}

/**
 * The server-side gate used both for review and again before a save. Keeping it
 * in one function means the write endpoint cannot drift from the review UI.
 */
export function intakeContentRejection(
  text: string,
  fileName: string,
  description: string,
): string | null {
  const signals = scoreDocumentSignals(text, fileName, description);
  return (
    hardUnrelatedRejection(text, fileName, description, signals) ??
    (!hasContentEvidence(signals)
      ? "The readable text doesn't contain enough business, grant, legal, financial, or identity context to verify this document. Upload the original document or a clearer copy."
      : null)
  );
}

/**
 * A hard veto for clearly unrelated documents, even when an AI provider would
 * otherwise accept them. This keeps a recipe or a novel from being saved just
 * because a model is feeling generous.
 */
export function hardUnrelatedRejection(
  text: string,
  fileName: string,
  description: string,
  existingSignals?: DocumentSignals,
): string | null {
  const signals = existingSignals ?? scoreDocumentSignals(text, fileName, description);
  // A stray generic word (voice "business" in a novel, "project" in
  // homework, or "business" on a vacation itinerary) must not defeat the
  // veto. A document that contains unrelated material has to show several
  // independent business signals to stay; otherwise it is not accepted.
  const strongBusinessEvidence =
    signals.bodyBusinessScore >= 3 && signals.bodyBusinessLabels.length >= 2;
  if (
    signals.bodyUnrelatedScore >= 1 &&
    !strongBusinessEvidence &&
    signals.bodyIdentityScore === 0
  ) {
    return `This doesn't look like business or grant material — it reads like ${signals.unrelatedLabel ?? "an unrelated document"}. Upload a business, financial, legal, compliance, or grant document instead.`;
  }
  return null;
}

// A generic filename such as "scan.pdf" or "Audit_Plan.txt" must not hide a
// clearly identifiable document. These content patterns are a local fallback
// for routing when the AI reviewer is unavailable.
const SLOT_TEXT_PATTERNS: Array<[string, RegExp]> = [
  ["ein", /\b(?:employer identification|\bein\b|cp\s*575)\b/iu],
  ["w9", /\bw-?9\b/iu],
  ["tax_returns", /\b(?:tax return|form 1120|form 1040)\b/iu],
  ["tax_document", /\b(?:tax transcript|irs notice|tax document)\b/iu],
  ["good_standing", /\b(?:good standing|certificate of existence|state registration)\b/iu],
  [
    "photo_id",
    /\b(?:driver'?s? licen[cs]e|driving licen[cs]e|passport|identification card|date of birth|photo id)\b/iu,
  ],
  [
    "business_plan",
    /\b(?:business plan|executive summary|market analysis|competitive analysis|milestones)\b/iu,
  ],
  ["pitch_deck", /\b(?:pitch deck|investor deck|problem statement|solution overview)\b/iu],
  [
    "financial_statement",
    /\b(?:profit and loss|balance sheet|cash flow|income statement|bank statement|account statement)\b/iu,
  ],
  ["founder_resume", /\b(?:resume|curriculum vitae|professional experience)\b/iu],
  ["board_roster", /\b(?:board of directors|board roster|governing board)\b/iu],
  ["support_letter", /\b(?:letter of support|commitment letter|support this project)\b/iu],
  [
    "entity_proof",
    /\b(?:articles of organization|articles of incorporation|operating agreement|secretary of state)\b/iu,
  ],
  [
    "grant_guidelines",
    /\b(?:eligible applicants|application requirements|scoring criteria|deadline)\b/iu,
  ],
  ["vendor_quote", /\b(?:quote|estimate|bid)\b/iu],
  ["license_permit", /\b(?:license|permit|certificate of insurance|insurance certificate)\b/iu],
  ["sam_registration_record", /\b(?:sam\.gov|unique entity id|\buei\b|\bcage\b)\b/iu],
  ["milestone_metric", /\b(?:letter of intent|pilot results|traction|milestones achieved)\b/iu],
  ["determination_letter", /\b(?:501\s*\(c\)\(3\)|determination letter)\b/iu],
];

function inferredSlotKey(
  fileName: string,
  preferredSlotKey: string | undefined,
  catalog: readonly IntakeSlot[],
  text: string,
): string {
  if (preferredSlotKey && catalog.some((slot) => slot.key === preferredSlotKey))
    return preferredSlotKey;
  const inferred = inferVaultSlotKey(fileName);
  if (inferred && catalog.some((slot) => slot.key === inferred)) return inferred;
  for (const [key, pattern] of SLOT_TEXT_PATTERNS) {
    if (catalog.some((slot) => slot.key === key) && pattern.test(text)) return key;
  }
  return "other";
}

function heuristicSummary(
  documentType: string,
  signals: ReturnType<typeof scoreDocumentSignals>,
): string {
  const evidence = signals.bodyBusinessLabels.slice(0, 4).join(", ");
  return evidence
    ? `The text contains ${evidence} details consistent with ${documentType}.`
    : `The document is being treated as ${documentType} based on your description and its readable text.`;
}

export function classifyIntakeWithRules(
  input: IntakeClassificationInput,
  charactersRead: number,
): IntakeAnalysis {
  const catalog = intakeSlotCatalog(input.profile);
  const signals = scoreDocumentSignals(input.text, input.fileName, input.description);
  const hardRejection = hardUnrelatedRejection(
    input.text,
    input.fileName,
    input.description,
    signals,
  );
  const slotKey = inferredSlotKey(input.fileName, input.preferredSlotKey, catalog, input.text);
  const slot = findIntakeSlot(catalog, slotKey);
  const documentType = slot.key === "other" ? "Business or grant document" : slot.name;

  if (hardRejection) {
    return {
      relevant: false,
      confidence: 0.86,
      documentType: "Unrelated document",
      slotKey,
      destinationLabel: slot.name,
      categoryTag: slot.categoryTag,
      purpose: slot.purpose,
      summary:
        "The document was read, but its contents do not match the business or grant work in this workspace.",
      rejectionReason: hardRejection,
      charactersRead,
      textTruncated: input.text.length > 250_000,
      method: "rules",
    };
  }

  const relevant = hasContentEvidence(signals);
  if (!relevant) {
    return {
      relevant: false,
      confidence: 0.42,
      documentType: "Unverified document",
      slotKey,
      destinationLabel: slot.name,
      categoryTag: slot.categoryTag,
      purpose: slot.purpose,
      summary:
        "The document was read, but the local rules could not find enough business or grant context to verify it.",
      rejectionReason:
        "This document doesn't clearly align with your business or grant work. The readable text does not contain enough business, grant, legal, financial, or identity context to verify it. Upload the original document or a clearer copy.",
      charactersRead,
      textTruncated: input.text.length > 250_000,
      method: "rules",
    };
  }

  return {
    relevant: true,
    confidence: input.preferredSlotKey ? 0.64 : 0.58,
    documentType,
    slotKey,
    destinationLabel: slot.name,
    categoryTag: slot.categoryTag,
    purpose: slot.purpose,
    summary: heuristicSummary(documentType, signals),
    charactersRead,
    textTruncated: input.text.length > 250_000,
    method: "rules",
    note: "Checked with local business/grant rules.",
  };
}

export function parseAiIntakeClassification(
  raw: string,
  input: IntakeClassificationInput,
  charactersRead: number,
  textTruncated: boolean,
): IntakeAnalysis | null {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/iu, "")
    .replace(/\s*```$/u, "")
    .trim();
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace <= firstBrace) return null;

  let value: unknown;
  try {
    value = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record["relevant"] !== "boolean") return null;

  const catalog = intakeSlotCatalog(input.profile);
  const fallbackSlot = inferredSlotKey(input.fileName, input.preferredSlotKey, catalog, input.text);
  const slotKey = normalizeIntakeSlotKey(record["slotKey"], catalog, fallbackSlot);
  const slot = findIntakeSlot(catalog, slotKey);
  const validCategory =
    record["categoryTag"] === "legal_tax" ||
    record["categoryTag"] === "license_permit" ||
    record["categoryTag"] === "vendor_quote" ||
    record["categoryTag"] === "financial"
      ? record["categoryTag"]
      : null;
  const rawConfidence =
    typeof record["confidence"] === "number" && Number.isFinite(record["confidence"])
      ? record["confidence"]
      : 0.55;
  const confidence = Math.min(1, Math.max(0, rawConfidence));
  const documentType =
    typeof record["documentType"] === "string" && record["documentType"].trim()
      ? record["documentType"].trim().slice(0, 160)
      : slot.name;
  const purpose =
    typeof record["purpose"] === "string" && record["purpose"].trim()
      ? record["purpose"].trim().slice(0, 500)
      : slot.purpose;
  const summary =
    typeof record["summary"] === "string" && record["summary"].trim()
      ? record["summary"].trim().slice(0, 1200)
      : `Read ${charactersRead.toLocaleString("en-US")} characters from the document.`;
  const rejectionReason =
    typeof record["rejectionReason"] === "string" && record["rejectionReason"].trim()
      ? record["rejectionReason"].trim().slice(0, 600)
      : "This document doesn't align with your business or grant work, so it was not saved.";

  if (!record["relevant"]) {
    return {
      relevant: false,
      confidence,
      documentType,
      slotKey,
      destinationLabel: slot.name,
      categoryTag: validCategory ?? slot.categoryTag,
      purpose,
      summary,
      rejectionReason,
      charactersRead,
      textTruncated,
      method: "ai",
    };
  }

  return {
    relevant: true,
    confidence,
    documentType,
    slotKey,
    destinationLabel: slot.name,
    categoryTag: validCategory ?? slot.categoryTag,
    purpose,
    summary,
    charactersRead,
    textTruncated,
    method: "ai",
  };
}

export function unreadableIntakeAnalysis(message: string, charactersRead = 0): IntakeAnalysis {
  return {
    relevant: false,
    unreadable: true,
    confidence: 1,
    documentType: "Unreadable document",
    slotKey: "other",
    destinationLabel: "Not saved",
    categoryTag: null,
    purpose: "The document could not be read.",
    summary: message,
    rejectionReason: message,
    charactersRead,
    textTruncated: false,
    method: "rules",
  };
}
