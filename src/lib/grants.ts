import {
  deadlineInstantPassed,
  deadlineLocalDate,
  type DeadlineDetail,
} from "@/lib/grants/deadline-detail";
import type { FunderIdentity } from "@/lib/grants/funder-identity";

export const OFFICIAL_SECTORS = [
  { code: "BC", name: "BC - Business and Commerce" },
  { code: "ST", name: "ST - Science & Technology (SBIR/STTR)" },
  { code: "AG", name: "AG - Agriculture & Food Tech" },
  { code: "HL", name: "HL - Health & Medical Research" },
  { code: "CD", name: "CD - Community & Regional Development" },
] as const;

import type { ScreenProgram } from "@/lib/grants/eligibility-screen";

export type Grant = {
  id: string;
  title: string;
  funder: string;
  amount: string;
  /** The funder's published maximum award, so a budget can be fitted to it. */
  awardCeiling?: number | null;
  /** The funder's published smallest award, when the record states one. */
  awardFloor?: number | null;
  fit: string;
  tier: string;
  categoryCode: string;
  eligibilityReason: string;
  deadline: string;
  /** Exact time, time zone and repeat cycle read from the funder's deadline text. */
  deadlineDetail?: DeadlineDetail;
  /** Who is behind the grant and the kind of organization it is. */
  funderIdentity?: FunderIdentity;
  /** The funder's close date in `YYYY-MM-DD`, when the programme states one. */
  closeDate?: string;
  /** True when the funder requires the owner to put money in. */
  costSharingRequired?: boolean;
  summaryText?: string;
  prerequisites?: string[];
  /** Vault slot keys the funder's listing names, such as "w9" or "business_plan". */
  requiredDocuments?: string[];
  portalUrl?: string;
  guidelinesUrl?: string;
  officialUrl?: string;
  publicWinnerHistoryUrl?: string;
  /** The published rules this program carries, when the record states them. */
  screen?: ScreenProgram;
};

export type GrantPoolTier = "federal" | "state_territory" | "corporate_diversity" | "foundation";

export interface UnifiedGrant {
  id: string;
  grantTier?: "Federal" | "State" | "Local" | "Foundation";
  geographicRestriction?: "national" | "state" | "county" | "city" | "rural" | "hubzone";
  naicsCodes?: string[];
  setAsides?: Array<"WOSB" | "HUBZone" | "Veteran" | "Tribal" | "Rural" | string>;
  openDate?: string;
  closeDate?: string;
  /** Exact time, time zone and repeat cycle read from the funder's deadline text. */
  deadlineDetail?: DeadlineDetail;
  /** Funder identity, stated role and sponsor type. */
  funderIdentity?: FunderIdentity;
  fundingPool?: number;
  awardCount?: number;
  historicalApplicantCount?: number;
  prerequisites?: string[];
  /** Countries the funder restricts eligibility to, when the record states it. */
  countryScope?: "US" | "US_CA";
  /** Industries the program targets; empty or absent means industry-agnostic. */
  industryTags?: string[];
  /** The program pays only after a federal SBIR/STTR Phase I award. */
  requiresPriorFederalAward?: boolean;
  /** The program requires a working prototype. */
  requiresPrototype?: boolean;
  /** The program requires a designated district/zone AutoGrant cannot verify. */
  requiresDesignatedDistrict?: boolean;
  /** The program is a loan or another instrument that must be repaid. */
  requiresRepayment?: boolean;
  /** The program takes equity or ownership. */
  isDilutive?: boolean;
  /** Minimum employee count when the funder states one. */
  minEmployees?: number | null;
  /** Structured hard limits read from the funder's own words. */
  minAge?: number | null;
  maxAge?: number | null;
  maxAnnualRevenue?: number | null;
  maxYearsInBusiness?: number | null;
  eligibleIndustries?: string[];
  excludedIndustries?: string[];
  requiredLicenses?: string[];
  stageTags?: string[];
  demographicTags?: string[];
  /** All listed set-asides apply, not just one of them. */
  demographicMatch?: "all" | "any";
  requiredDocuments?: string[];
  requiresStrictDemographic?: boolean;
  status?: "open" | "closed" | "unknown" | string;
  officialApplicationUrl?: string;
  directoryOnly?: boolean;
  poolTier: GrantPoolTier;
  title: string;
  funderName: string;
  funderType: "government" | "corporate" | "private_foundation" | "nonprofit";
  awardFloor: number;
  awardCeiling: number;
  minMonthsInBusiness?: number | null;
  /** Inclusive employee cap the funder states, e.g. "five or fewer employees". */
  maxEmployees?: number | null;
  /** Program requires low/moderate-income (HUD) eligibility. */
  requiresLowIncome?: boolean;
  eligibleStates?: string[] | null;
  applicationTimeMinutes?: number | null;
  deadline: string;
  isRolling: boolean;
  costSharingRequired: boolean;
  costSharingPercentage?: number;

  eligibleEntityTypes: Array<
    "for_profit" | "nonprofit_501c3" | "fiscal_sponsor" | "church" | "individual"
  >;
  demographicSetAsides: Array<
    | "women_owned"
    | "minority_owned"
    | "veteran_owned"
    | "rural"
    | "african_diaspora"
    | "lgbtq"
    | "hispanic_owned"
    | "asian_owned"
    | "pacific_islander_owned"
    | "indigenous_owned"
    | "mena_owned"
    | "immigrant_owned"
    | "military_spouse_owned"
    | "disability_owned"
    | "hubzone_or_low_income"
    | "student_founder"
    /** Reentry and second-chance programs open to justice-impacted founders. */
    | "justice_impacted"
  >;
  geographicScope: {
    level: "national" | "state_specific" | "local_county" | "international";
    allowedStates?: string[];
    /** City-level restrictions for municipal programs (e.g., "Nashville"). */
    allowedCities?: string[];
    /** County/parish/borough restrictions for county programs. */
    allowedCounties?: string[];
  };

  applicationMethod: "online_portal" | "grants_gov_workspace" | "email_package" | "physical_mail";
  directApplyUrl: string;
  portalUrl?: string;
  isFreeToApply: boolean;
  /** The funder publishes a hardship waiver, so applying costs nothing on request. */
  feeWaivedOnRequest?: boolean;
  summaryText: string;
  /** The checked funder page the listing was read from. */
  sourceUrl?: string;
  sourceSolicitationUrl?: string;
  publicWinnerHistoryUrl?: string;
}

export function isUnifiedGrantOpen(
  grant: Pick<UnifiedGrant, "isRolling" | "closeDate" | "deadlineDetail"> & {
    status?: string | null;
    reviewReason?: string;
    openDate?: string | null;
  },
  now = new Date(),
): boolean {
  if (grant.reviewReason) return false;
  if (grant.status === "closed" || grant.status === "archived") return false;
  // A programme with a future open date is not money a founder can apply for
  // today. It returns by itself on the day the window opens.
  if (grant.openDate) {
    const open = new Date(grant.openDate);
    if (!Number.isNaN(open.getTime()) && open.getTime() > now.getTime()) return false;
  }
  // Rolling intake can still have a final program-year cutoff.
  if (grant.isRolling && !grant.closeDate) return true;
  // Curated records often have a descriptive deadline instead of a machine date.
  if (!grant.closeDate) return grant.status === "open";

  const closeDate = new Date(grant.closeDate);
  if (Number.isNaN(closeDate.getTime())) return false;
  const closeDay = closeDate.toISOString().slice(0, 10);
  const todayDay = deadlineLocalDate(grant.deadlineDetail, now) ?? now.toISOString().slice(0, 10);
  if (closeDay < todayDay) return false;
  if (closeDay === todayDay && deadlineInstantPassed(grant.closeDate, grant.deadlineDetail, now)) {
    return false;
  }
  return true;
}

/**
 * A strict calendar deadline in the past blocks a new draft. Text such as
 * "Rolling" or "Check current cycle" never becomes a closed date.
 */
export function grantDeadlinePassed(
  grant: Pick<Grant, "deadline">,
  today: Date = new Date(),
): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})/u.exec(grant.deadline.trim());
  if (!match) return false;
  const close = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0);
  if (Number.isNaN(close.getTime())) return false;
  const now = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12, 0, 0);
  return close.getTime() < now.getTime();
}

export const grantPoolBadge: Record<GrantPoolTier, string> = {
  federal: "Federal",
  state_territory: "State",
  corporate_diversity: "Corporate",
  foundation: "Foundation",
};

export function sectorName(code: string) {
  return OFFICIAL_SECTORS.find((s) => s.code === code)?.name ?? OFFICIAL_SECTORS[0].name;
}

export type DocSlot = { key: string; name: string; required: boolean };

export function coreDocSlots(entityType: string, lifecycleStage = ""): DocSlot[] {
  if (
    /idea|not registered|new startup|under 1 year|creator|pre-launch/i.test(
      `${entityType} ${lifecycleStage}`,
    )
  ) {
    return [
      { key: "ein", name: "EIN Confirmation Letter (CP 575)", required: false },
      { key: "business_plan", name: "Business Plan & Executive Summary", required: true },
      { key: "photo_id", name: "Founder Government Photo ID", required: true },
    ];
  }
  return [
    { key: "ein", name: "EIN Confirmation Letter (CP 575)", required: true },
    { key: "tax_returns", name: "Business Tax Returns (Form 1120 / 1040)", required: true },
    { key: "good_standing", name: "Certificate of Good Standing", required: true },
    { key: "photo_id", name: "Founder Government Photo ID", required: true },
  ];
}

export function inferVaultSlotKey(fileName: string): string | undefined {
  const name = fileName.toLowerCase().replace(/[_-]+/g, " ");
  if (/business plan|executive summary/.test(name)) return "business_plan";
  if (/photo.?id|passport|driver.?s? license|identity document/.test(name)) return "photo_id";
  if (/\bein\b|cp\s?575|employer identification/.test(name)) return "ein";
  if (/tax return|form 1120|form 1040/.test(name)) return "tax_returns";
  if (/formation|articles of organization|incorporation|501c3 letter|entity proof/.test(name))
    return "entity_proof";
  if (/personal financial|income verification|pay stub|benefit letter/.test(name))
    return "personal_financial_statement";
  if (/profit.?and.?loss|balance sheet|financial statement|bank statement/.test(name))
    return "financial_statement";
  if (/founder resume|founder bio|curriculum vitae|\bcv\b/.test(name)) return "founder_resume";
  if (/letter of support|support letter|partner commitment/.test(name)) return "support_letter";
  if (/milestone|pilot metric|traction|waitlist|letter of intent|\bloi\b/.test(name))
    return "milestone_metric";
  if (/good standing|certificate of status/.test(name)) return "good_standing";
  if (/sam.?gov|uei|cage code/.test(name)) return "sam_registration_record";
  if (/\bsbir\b|\bsttr\b|phase (?:i|ii|1|2).*(?:award|grant)|federal award letter/.test(name))
    return "federal_award_letter";
  if (/technical report|resource report|feasibility study|\bs-k 1300\b|\bni 43-101\b/.test(name))
    return "technical_report";
  if (/offtake|off-take|sales agreement|buyer letter|letter of intent.*buyer/.test(name))
    return "offtake_agreement";
  if (/social license|community agreement|land access|land-access|resettlement/.test(name))
    return "social_license";
  if (/mine safety|msha|safety and health plan/.test(name)) return "mine_safety_plan";
  if (/export (?:license|permit)|transit permit|mineral export/.test(name)) return "export_license";
  if (/pitch deck/.test(name)) return "pitch_deck";
  if (/market research|customer discovery/.test(name)) return "market_research";
  if (/health permit|food permit|retail food|\bdhec\b/.test(name)) return "health_permit";
  if (/servsafe|food handler/.test(name)) return "servsafe";
  if (/commissary|shared kitchen/.test(name)) return "commissary_agreement";
  if (/business license|city license/.test(name)) return "business_license";
  if (/lease|rental agreement|tenant agreement/.test(name)) return "lease_agreement";
  if (/insurance|liability|\bcoi\b/.test(name)) return "insurance_certificate";
  if (/menu|product list|price list/.test(name)) return "menu_product_list";
  if (/projection|forecast|pro forma/.test(name)) return "financial_projections";
  if (/women.?owned|minority.?owned|\bmwbe\b|ownership certification/.test(name))
    return "ownership_certification";
  if (/\bw.?9\b/.test(name)) return "w9";
  if (
    /vendor quote|vendor estimate|equipment quote|equipment estimate|build.?out|contractor/.test(
      name,
    )
  )
    return "vendor_quote";
  if (/budget/.test(name)) return "budget";
  return undefined;
}

export function resolveVaultSlotKey(storedSlotKey: string | null | undefined, fileName: string) {
  if (
    storedSlotKey &&
    !storedSlotKey.startsWith("custom-") &&
    !storedSlotKey.startsWith("chat-upload-")
  ) {
    // Multiple documents can share a Vault type now. The server appends a
    // short suffix so an upload never replaces an earlier one; readiness and
    // display still use the base type.
    return storedSlotKey.split("--")[0] || storedSlotKey;
  }
  return inferVaultSlotKey(fileName) ?? storedSlotKey ?? "";
}

export const CUSTOM_DOC_SLOTS: DocSlot[] = [
  { key: "business_plan", name: "Business Plan & Executive Summary", required: false },
  { key: "pitch_deck", name: "Pitch Deck / Executive Summary", required: false },
  { key: "market_research", name: "Customer Discovery & Market Research Data", required: false },
  { key: "entity_proof", name: "Entity Formation / Tax-Exempt Proof", required: false },
  { key: "tax_document", name: "Additional Tax Document", required: false },
  {
    key: "financial_statement",
    name: "Financial Statement / P&L / Balance Sheet",
    required: false,
  },
  { key: "founder_resume", name: "Founder Resume / Biography", required: false },
  { key: "support_letter", name: "Support Letter / Partner Commitment", required: false },
  { key: "milestone_metric", name: "Traction, LOI, Pilot, or Milestone Evidence", required: false },
  {
    key: "sam_registration_record",
    name: "SAM.gov Entity Registration / UEI / CAGE record (if required; not externally verified)",
    required: false,
  },
  { key: "w9", name: "W-9 (if requested by the funder; sensitive tax details)", required: false },
  { key: "vendor_quote", name: "Vendor / Equipment Quote or Estimate", required: false },
  { key: "business_license", name: "Business License / City Registration", required: false },
  {
    key: "lease_agreement",
    name: "Lease, Rental Agreement, or Location Letter of Intent",
    required: false,
  },
  {
    key: "insurance_certificate",
    name: "General / Product Liability Insurance Certificate",
    required: false,
  },
  { key: "menu_product_list", name: "Menu, Product List & Pricing", required: false },
  { key: "budget", name: "Startup Budget & Use of Funds", required: false },
  {
    key: "financial_projections",
    name: "3-Year Financial Projections / Pro Forma",
    required: false,
  },
  {
    key: "personal_financial_statement",
    name: "Personal Financial Statement / Income Verification",
    required: false,
  },
  {
    key: "ownership_certification",
    name: "Minority / Women-Owned Business Certification",
    required: false,
  },
  {
    key: "federal_award_letter",
    name: "Federal SBIR/STTR Award Letter (Phase I or II)",
    required: false,
  },
  {
    key: "technical_report",
    name: "Independent Technical Report (S-K 1300 / NI 43-101)",
    required: false,
  },
  {
    key: "offtake_agreement",
    name: "Offtake, Sales, or Buyer Letter of Intent",
    required: false,
  },
  {
    key: "social_license",
    name: "Community, Land-Access, or Social-License Agreement",
    required: false,
  },
  {
    key: "mine_safety_plan",
    name: "Mine Safety & Health Plan (MSHA for U.S. sites)",
    required: false,
  },
  {
    key: "export_license",
    name: "Mineral Export or Transit Permit",
    required: false,
  },
];

export const VAULT_USER_CATEGORIES = [
  "legal_tax",
  "license_permit",
  "vendor_quote",
  "financial",
] as const;
export const VAULT_GENERATED_CATEGORIES = ["generated", "grant_reference"] as const;
export const VAULT_CATEGORIES = [...VAULT_USER_CATEGORIES, ...VAULT_GENERATED_CATEGORIES] as const;
export type VaultCategoryTag = (typeof VAULT_CATEGORIES)[number];
export type VaultDocumentOrigin = "upload" | "generated" | "grant_reference";

export const VAULT_CATEGORY_LABELS: Record<VaultCategoryTag, string> = {
  legal_tax: "Legal / Tax",
  license_permit: "License / Permit",
  vendor_quote: "Vendor Quote",
  financial: "Financial",
  generated: "AutoGrant draft",
  grant_reference: "Grant reference",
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

export function isVaultCategory(value: unknown): value is VaultCategoryTag {
  return typeof value === "string" && (VAULT_CATEGORIES as readonly string[]).includes(value);
}

export function vaultCategoryLabel(value: unknown): string {
  return isVaultCategory(value) ? VAULT_CATEGORY_LABELS[value] : "No category";
}

/** The category follows the file type whenever the type has its own category. */
export function vaultCategoryForSlotKey(slotKey: string): VaultCategoryTag | null {
  const base = slotKey.split("--")[0] ?? "";
  return SLOT_CATEGORIES[base] ?? null;
}

const VAULT_UUID_SUFFIX = /-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const GRANT_REFERENCE_SLOT = /^grant-(?:requirements|notice-text|source)-/u;

/** True for files AutoGrant created or saved from a grant notice. */
export function isGeneratedVaultSlotKey(slotKey: string): boolean {
  if (slotKey.startsWith("custom-") || slotKey.startsWith("chat-upload-")) return false;
  if (GRANT_REFERENCE_SLOT.test(slotKey)) return true;
  return VAULT_UUID_SUFFIX.test(slotKey);
}

export function vaultDocumentOrigin(slotKey: string): VaultDocumentOrigin {
  if (GRANT_REFERENCE_SLOT.test(slotKey)) return "grant_reference";
  return isGeneratedVaultSlotKey(slotKey) ? "generated" : "upload";
}

export function vaultOriginLabel(origin: VaultDocumentOrigin): string {
  if (origin === "generated") return "AutoGrant file";
  if (origin === "grant_reference") return "Grant reference";
  return "My upload";
}

/** Find an already saved copy by name (ignoring case) and exact byte size. */
export function duplicateVaultDocument<T extends { name: string; size: number }>(
  documents: readonly T[],
  file: { name: string; size: number },
): T | undefined {
  const name = file.name.trim().toLowerCase();
  return documents.find((doc) => doc.name.trim().toLowerCase() === name && doc.size === file.size);
}

export function duplicateVaultMessage(fileName: string): string {
  return `"${fileName}" is already in your Vault. Delete the old copy first or rename this file.`;
}

function vaultGeneratedDefaultCategory(slotKey: string): VaultCategoryTag {
  if (GRANT_REFERENCE_SLOT.test(slotKey)) return "grant_reference";
  if (slotKey.startsWith("budget-item-") || slotKey.startsWith("budget-")) return "financial";
  return "generated";
}

/** Store and display one category per file that never conflicts with its type. */
export function resolveVaultCategory(
  slotKey: string,
  stored?: string | null,
): VaultCategoryTag | null {
  const fromType = vaultCategoryForSlotKey(slotKey);
  if (fromType) return fromType;
  if (vaultDocumentOrigin(slotKey) !== "upload") return vaultGeneratedDefaultCategory(slotKey);
  return isVaultCategory(stored) && (VAULT_USER_CATEGORIES as readonly string[]).includes(stored)
    ? stored
    : null;
}

const CORE_VAULT_SLOT_LABELS: Record<string, string> = {
  ein: "EIN Confirmation Letter (CP 575)",
  business_plan: "Business Plan & Executive Summary",
  photo_id: "Founder Government Photo ID",
  tax_returns: "Business Tax Returns (Form 1120 / 1040)",
  good_standing: "Certificate of Good Standing",
  health_permit: "Retail Food Establishment Permit",
  servsafe: "ServSafe Food Protection Certification",
  commissary_agreement: "Commissary / Shared Kitchen Agreement",
};

/** Human-readable Vault document name for readiness gaps and reasons. */
export function vaultSlotLabel(key: string): string {
  return (
    CUSTOM_DOC_SLOTS.find((slot) => slot.key === key)?.name ??
    CORE_VAULT_SLOT_LABELS[key] ??
    key.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase())
  );
}

/** Human-readable file type for a Vault card, including AutoGrant files. */
export function vaultFileTypeLabel(slotKey: string): string {
  if (
    !slotKey ||
    slotKey === "other" ||
    slotKey.startsWith("chat-upload-") ||
    slotKey.startsWith("custom-")
  )
    return "Other document";
  if (slotKey.startsWith("grant-requirements-")) return "Grant Guidelines Checklist";
  if (slotKey.startsWith("grant-notice-text-")) return "Grant Notice Text";
  if (slotKey.startsWith("grant-source-")) return "Grant Source";
  if (isGeneratedVaultSlotKey(slotKey)) {
    const base = slotKey.replace(VAULT_UUID_SUFFIX, "");
    if (base === "summary") return "Executive Summary";
    if (base === "draft") return "Draft Document";
    if (base === "budget-item") return "Budget Line Item";
    if (base === "budget") return "Budget Justification";
    return base.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
  }
  return vaultSlotLabel(slotKey);
}

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

/** The MIME type we store for each supported Vault extension. */
export const VAULT_MIME_BY_EXT: Record<string, { mime: string; accept: readonly string[] }> = {
  ".pdf": { mime: "application/pdf", accept: ["application/pdf"] },
  ".docx": {
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    accept: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  },
  ".xlsx": {
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    accept: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  },
  ".pptx": {
    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    accept: ["application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  },
  ".odt": {
    mime: "application/vnd.oasis.opendocument.text",
    accept: ["application/vnd.oasis.opendocument.text"],
  },
  ".ods": {
    mime: "application/vnd.oasis.opendocument.spreadsheet",
    accept: ["application/vnd.oasis.opendocument.spreadsheet"],
  },
  ".odp": {
    mime: "application/vnd.oasis.opendocument.presentation",
    accept: ["application/vnd.oasis.opendocument.presentation"],
  },
  ".txt": { mime: "text/plain", accept: ["text/plain"] },
  ".md": { mime: "text/markdown", accept: ["text/markdown", "text/plain"] },
  ".csv": { mime: "text/csv", accept: ["text/csv", "text/plain"] },
  ".html": { mime: "text/html", accept: ["text/html"] },
  ".htm": { mime: "text/html", accept: ["text/html"] },
  ".rtf": { mime: "application/rtf", accept: ["application/rtf", "text/rtf"] },
  ".jpg": { mime: "image/jpeg", accept: ["image/jpeg"] },
  ".jpeg": { mime: "image/jpeg", accept: ["image/jpeg"] },
  ".png": { mime: "image/png", accept: ["image/png"] },
};

export const VAULT_FILE_ACCEPT = Object.keys(VAULT_MIME_BY_EXT).join(",");

/** Resolve the MIME type from the extension, never trusting a spoofed browser type. */
export function vaultMimeTypeForFileName(fileName: string): string | null {
  const dot = fileName.lastIndexOf(".");
  const ext = dot >= 0 ? fileName.slice(dot).toLowerCase() : "";
  return VAULT_MIME_BY_EXT[ext]?.mime ?? null;
}

/** Returns an error message, or null when the file is acceptable. */
export function validateVaultFile(file: {
  name: string;
  type: string;
  size: number;
}): string | null {
  const dot = file.name.lastIndexOf(".");
  const ext = dot >= 0 ? file.name.slice(dot).toLowerCase() : "";
  const rule = VAULT_MIME_BY_EXT[ext];
  const typeOk = rule?.accept.includes(file.type) ?? false;
  // Browsers on some Windows setups report an empty type or
  // application/octet-stream even for a known extension. The extension decides
  // the server-side content type, so an unknown browser type is safe to accept.
  const unknownType = file.type === "" || file.type === "application/octet-stream";
  if (!rule || (!typeOk && !unknownType)) {
    return `Rejected: "${file.name}" must be a valid PDF, DOCX, XLSX, PPTX, ODT, ODS, ODP, TXT, MD, CSV, HTML, RTF, JPG, or PNG document.`;
  }
  if (file.size <= 0) return `Rejected: "${file.name}" is empty.`;
  if (file.size > MAX_UPLOAD_BYTES) return "Rejected: File exceeds 15MB limit.";
  return null;
}
