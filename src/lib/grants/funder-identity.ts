/**
 * Who is behind a grant: the named funder or sponsor, the role the page gives
 * that organization, and the kind of organization it is. Everything here comes
 * from the funder's own name and wording, the record's funder type, or a stored
 * scan fact. Unknown stays unknown; nothing is guessed from a logo or a title.
 */

export type SponsorType =
  | "federal_agency"
  | "state_agency"
  | "local_government"
  | "tribal_government"
  | "government_agency"
  | "private_foundation"
  | "community_foundation"
  | "corporate_foundation"
  | "corporation"
  | "nonprofit"
  | "university"
  | "industry_association"
  | "public_private_partnership"
  | "unknown";

export type FunderRole = "funder" | "sponsor" | "administrator" | "partner" | "fiscal_sponsor";

export type FunderOrganization = {
  name: string;
  role: FunderRole;
  sponsorType: SponsorType;
  evidence?: string;
};

export type FunderIdentity = {
  name: string;
  role: FunderRole;
  sponsorType: SponsorType;
  /** Where the identity came from: the page wording, the record, or storage. */
  source: "page" | "record" | "stored";
  evidence?: string;
  /** Other named organizations with their own stated role. */
  organizations?: FunderOrganization[];
};

const SPONSOR_TYPES: readonly SponsorType[] = [
  "federal_agency",
  "state_agency",
  "local_government",
  "tribal_government",
  "government_agency",
  "private_foundation",
  "community_foundation",
  "corporate_foundation",
  "corporation",
  "nonprofit",
  "university",
  "industry_association",
  "public_private_partnership",
  "unknown",
];

const FUNDER_ROLES: readonly FunderRole[] = [
  "funder",
  "sponsor",
  "administrator",
  "partner",
  "fiscal_sponsor",
];

const ROLE_LABELS: Record<FunderRole, string> = {
  funder: "Funder",
  sponsor: "Sponsor",
  administrator: "Administrator",
  partner: "Partner",
  fiscal_sponsor: "Fiscal sponsor",
};

const TYPE_LABELS: Record<SponsorType, string> = {
  federal_agency: "Federal agency",
  state_agency: "State agency",
  local_government: "Local government",
  tribal_government: "Tribal government",
  government_agency: "Government agency",
  private_foundation: "Private foundation",
  community_foundation: "Community foundation",
  corporate_foundation: "Corporate foundation",
  corporation: "Company",
  nonprofit: "Nonprofit organization",
  university: "University or college",
  industry_association: "Business or industry association",
  public_private_partnership: "Public-private partnership",
  unknown: "Type not stated",
};

const STATE_NAMES =
  "(?:alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new\\s+hampshire|new\\s+jersey|new\\s+mexico|new\\s+york|north\\s+carolina|north\\s+dakota|ohio|oklahoma|oregon|pennsylvania|rhode\\s+island|south\\s+carolina|south\\s+dakota|tennessee|texas|utah|vermont|virginia|washington|west\\s+virginia|wisconsin|wyoming|district\\s+of\\s+columbia|puerto\\s+rico)";

const FEDERAL_AGENCY =
  /\b(?:u\.?\s?s\.?\s+(?:department|small\s+business\s+administration|environmental\s+protection\s+agency|patent\s+and\s+trademark|international\s+development|trade\s+and\s+development|treasury|federal|army|navy|air\s+force|coast\s+guard)|united\s+states\s+(?:department|small\s+business\s+administration|agency)|national\s+science\s+foundation|national\s+institutes?\s+of\s+health|national\s+endowment\s+for\s+the\s+(?:arts|humanities)|small\s+business\s+administration|environmental\s+protection\s+agency|federal\s+emergency\s+management|centers\s+for\s+disease\s+control|food\s+and\s+drug\s+administration|national\s+aeronautics\s+and\s+space\s+administration|federal\s+trade\s+commission|securities\s+and\s+exchange\s+commission|federal\s+communications\s+commission|national\s+institute\s+of\s+standards\s+and\s+technology|defense\s+advanced\s+research\s+projects\s+agency|export-import\s+bank|air\s+force\s+office\s+of\s+scientific\s+research|office\s+of\s+naval\s+research|army\s+research\s+office|department\s+of\s+(?:defense|homeland\s+security|veterans\s+affairs)|nasa|nsf|nih|sba|usda|usaid|darpa|nist)\b/iu;

const FEDERAL_DEPARTMENT =
  /\bdepartment\s+of\s+(?:agriculture|commerce|education|energy|health\s+and\s+human\s+services|housing\s+and\s+urban\s+development|interior|justice|labor|state|transportation|treasury)\b/iu;

const LOCAL_GOVERNMENT =
  /\b(?:city\s+of|city\s+and\s+county\s+of|county\s+of|town\s+of|village\s+of|borough\s+of|township\s+of|parish\s+of|mayor'?s\s+office|office\s+of\s+the\s+mayor|board\s+of\s+supervisors|county\s+(?:government|board|commission|commissioners|council|department|office|authority|agency|executive|supervisors)|city\s+council|municipal|downtown\s+development|urban\s+renewal|port\s+authority|housing\s+authority|transit\s+authority|city\s+department|city\s+government)\b/iu;

const STATE_AGENCY = new RegExp(
  `\\b(?:state\\s+of\\s+(?:[a-z]+\\s+)?|${STATE_NAMES}\\b[^.;]{0,60}\\b(?:department|office|authority|commission|commerce|economic\\s+development|development\\s+corporation|workforce|agriculture|agency|board|fund)|business\\s+oregon|empire\\s+state\\s+development|launchtn|tennessee\\s+ecd|economic\\s+development\\s+(?:authority|corporation|office|commission)|commerce\\s+authority|department\\s+of\\s+(?:agriculture|commerce|economic\\s+development|workforce|labor|community|business)|office\\s+of\\s+(?:economic|international|trade)|development\\s+authority|finance\\s+authority|housing\\s+finance\\s+agency)\\b`,
  "iu",
);

const GOVERNMENT_CUES =
  /\b(?:department|agency|commission|authority|office\s+of|administration|board|bureau|service|district)\b/iu;

/** Readable name for a sponsor type, e.g. "State agency". */
export function sponsorTypeLabel(type: SponsorType): string {
  return TYPE_LABELS[type] ?? TYPE_LABELS.unknown;
}

/** Readable name for the role the page gives an organization. */
export function funderRoleLabel(role: FunderRole): string {
  return ROLE_LABELS[role] ?? ROLE_LABELS.funder;
}

/**
 * Classify the kind of organization from its own name, with the record's
 * coarse funder type, grant tier and host as weak fallback hints.
 */
export function classifySponsorType(
  name: string,
  hints: {
    funderType?: string | null | undefined;
    tier?: string | null | undefined;
    pageUrl?: string | null | undefined;
    siteName?: string | null | undefined;
  } = {},
): SponsorType {
  const org = name.replace(/\s+/gu, " ").trim();
  const haystack = `${org} ${hints.siteName ?? ""}`;
  const lower = haystack.toLowerCase();
  const hint = (hints.funderType ?? "").trim().toLowerCase();
  const tier = (hints.tier ?? "").trim().toLowerCase();
  let host = "";
  try {
    host = hints.pageUrl ? new URL(hints.pageUrl).hostname.toLowerCase() : "";
  } catch {
    host = "";
  }
  if (/\b(?:public[- ]private|public\/private)\b/iu.test(haystack)) {
    return "public_private_partnership";
  }
  if (
    /\b(?:tribal|tribe|indian\s+nation|native\s+american\s+nation|reservation|pueblo|navajo\s+nation|cherokee\s+nation|choctaw\s+nation|chickasaw\s+nation|muscogee|seminole\s+tribe)\b/iu.test(
      haystack,
    )
  ) {
    return "tribal_government";
  }
  if (/\b(?:university|college|school\s+of|polytechnic)\b/iu.test(haystack)) {
    return "university";
  }
  if (
    /\b(?:chamber\s+of\s+commerce|chamber|trade\s+association|industry\s+association|business\s+association|manufacturers?\s+association|association)\b/iu.test(
      haystack,
    )
  ) {
    return "industry_association";
  }
  if (
    FEDERAL_AGENCY.test(haystack) ||
    (host.endsWith(".gov") &&
      /\b(?:u\.?\s?s\.?|united\s+states|national|federal)\b/iu.test(haystack) &&
      !/\b(?:state|city|county|commonwealth)\b/iu.test(haystack))
  ) {
    return "federal_agency";
  }
  if (LOCAL_GOVERNMENT.test(haystack)) {
    return "local_government";
  }
  if (STATE_AGENCY.test(haystack) || /\bstate\s+of\b/iu.test(haystack)) {
    return "state_agency";
  }
  if (FEDERAL_DEPARTMENT.test(haystack)) return "federal_agency";
  if (/\bcommunity\s+foundation\b/iu.test(haystack)) return "community_foundation";
  if (
    /\b(?:corporate\s+foundation|company\s+foundation)\b/iu.test(haystack) ||
    (/\bfoundation\b/iu.test(haystack) && hint === "corporate")
  ) {
    return "corporate_foundation";
  }
  if (/\bfoundation\b/iu.test(haystack) || hint === "private_foundation") {
    return "private_foundation";
  }
  if (
    /\b(?:inc|inc\.|llc|l\.l\.c\.?|corp|corporation|company|co\.|ltd|limited|plc|holdings|group|media|ventures|technologies|bank|insurance|airlines)\b/iu.test(
      haystack,
    ) ||
    hint === "corporate"
  ) {
    return "corporation";
  }
  if (
    /\b(?:nonprofit|non-profit|not-for-profit|charity|charitable|partnership|initiative|coalition|council|center|institute|society|trust|league|alliance|network|project|program|organization)\b/iu.test(
      haystack,
    ) ||
    hint === "nonprofit"
  ) {
    return "nonprofit";
  }
  if (hint === "government" || tier === "federal" || tier === "state" || tier === "local") {
    if (tier === "federal") return "federal_agency";
    if (tier === "local") return "local_government";
    if (tier === "state") return "state_agency";
    return "government_agency";
  }
  if (host.endsWith(".gov")) return "government_agency";
  if (host.endsWith(".edu")) return "university";
  if (GOVERNMENT_CUES.test(lower)) return "government_agency";
  return "unknown";
}

function sameName(left: string, right: string): boolean {
  const key = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/gu, "");
  return key(left) === key(right);
}

const SENTENCE_PERIOD = /\.\s+/gu;
const ABBREVIATION_END = /\b(?:u\.s(?:\.a)?|no|st|dr)\.$/iu;
const COMPANY_SUFFIX_END = /\b(?:inc|corp|co|ltd|jr|sr)$/iu;

function trimOrgName(raw: string): string {
  let value = raw.replace(/\s+/gu, " ").trim();
  value = value.replace(
    /^(?:(?:a|an)\s+)?(?:(?:generous|major|joint|special)\s+)?(?:grant|funding|award|investment)\s+(?:from|by)\s+/iu,
    "",
  );
  value = value.replace(/^the\s+/u, "");
  value = value.replace(
    /\s+\b(?:(?:in\s+partnership|partnered|partnering)\s+with|(?:administered|managed|operated|sponsored|underwritten|presented|funded|offered|provided|awarded|granted|powered|backed|made\s+possible)\s+by|through|via)\b.*$/iu,
    "",
  );
  value = value.split(/\s*[|;•]\s*|\s+[–—]\s+/u)[0] ?? "";
  SENTENCE_PERIOD.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SENTENCE_PERIOD.exec(value)) !== null) {
    const before = value.slice(0, match.index + 1);
    if (ABBREVIATION_END.test(before)) continue;
    const keepSuffixPeriod = COMPANY_SUFFIX_END.test(value.slice(0, match.index));
    value = value.slice(0, match.index) + (keepSuffixPeriod ? "." : "");
    break;
  }
  value = value.replace(/,\s+(?:a|an|the|which|who|that|in\s+partnership|with)\b.*$/iu, "");
  value = value.replace(/\s+(?:and|&)\s*$/iu, "").trim();
  const keepAbbreviationPeriod = COMPANY_SUFFIX_END.test(value.replace(/\.$/u, ""));
  value = value.replace(/[.,:;–—-]+$/u, "").trim();
  if (keepAbbreviationPeriod && value) value += ".";
  if (value.length > 160) {
    value = value
      .slice(0, 160)
      .replace(/\s+\S*$/u, "")
      .replace(/[.,:;–—-]+$/u, "")
      .trim();
  }
  if (value.length < 2) return "";
  if (!/[a-z]/iu.test(value) || /https?:|@/iu.test(value)) return "";
  if (
    /^(?:us|we|our|you|your|applicants?|this\s+program|program|organization|organization\s+name)\b/iu.test(
      value,
    )
  ) {
    return "";
  }
  return value;
}

const ROLE_PATTERNS: Array<{ role: FunderRole; pattern: RegExp }> = [
  { role: "fiscal_sponsor", pattern: /\bfiscal\s+sponsor(?:\s+is)?\s*[:\-–—]?\s*/giu },
  {
    role: "administrator",
    pattern: /\b(?:administered|managed|operated|facilitated|disbursed|run)\s+by\s*[:\-–—]?\s*/giu,
  },
  {
    role: "administrator",
    pattern: /\b(?:program\s+)?(?:administrator|administers?)\s*[:\-–—]\s*/giu,
  },
  { role: "sponsor", pattern: /\b(?:sponsored|underwritten|presented)\s+by\s*[:\-–—]?\s*/giu },
  { role: "sponsor", pattern: /\b(?:program\s+)?sponsor\s*[:\-–—]\s*/giu },
  {
    role: "partner",
    pattern:
      /\b(?:in\s+partnership\s+with|partnered\s+with|partnering\s+with|partner\s*[:\-–—])\s*/giu,
  },
  {
    role: "funder",
    pattern:
      /\b(?:offered|funded|provided|awarded|granted|powered|backed|made\s+possible)\s+by\s*[:\-–—]?\s*/giu,
  },
  { role: "funder", pattern: /\b(?:funder|grantor)\s*[:\-–—]\s*/giu },
];

const ROLE_SUBJECT =
  /(?:^|\b)(?:programs?|grants?|funding|awards?|opportunit(?:y|ies)|initiatives?|funds?|rounds?|cycles?|applications?)\b(?:\s+(?:is|are|will\s+be|was|were|may\s+be|can\s+be))?\s*$/iu;
const ROLE_CUE_START =
  /^(?:offered|funded|provided|awarded|granted|powered|backed|made\s+possible|sponsored|underwritten|presented|administered|managed|operated|facilitated|disbursed|run|fiscal\s+sponsor|in\s+partnership\s+with|partnered\s+with|partnering\s+with|funder|grantor|program\s+sponsor|sponsor|administrator)\b/iu;

function sentencePrefix(line: string, index: number): string {
  const before = line.slice(0, index);
  let start = 0;
  SENTENCE_PERIOD.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SENTENCE_PERIOD.exec(before)) !== null) {
    if (ABBREVIATION_END.test(before.slice(0, match.index + 1))) continue;
    start = match.index + match[0].length;
  }
  return before
    .slice(start)
    .replace(/^[\s\-–—•*]+/u, "")
    .trim();
}

function roleCueAllowed(line: string, index: number): boolean {
  const prefix = sentencePrefix(line, index);
  if (!prefix) return true;
  return ROLE_SUBJECT.test(prefix) || ROLE_CUE_START.test(prefix);
}

const ORG_NAME_CUE =
  /\b(?:foundation|department|authority|agency|office|bank|chamber|university|college|association|corporation|company|inc|llc|fund|trust|society|council|board|commission|district|cent(?:er|re)|institute|initiative|partners?|partnership|group|network|alliance|cooperative|credit\s+union|city|county|state|nation|federal|u\.s\.|united\s+states|score|administration|committee|coalition|federation)\b/iu;
const ORG_NAME_STOP =
  /\b(?:may|can|must|apply|applications?|eligible|eligibility|for-profit|nonprofit|non-profit|awards?|grants?|deadline|funding|who|that|with|is|are|will|be)\b/iu;

function looksLikeOrgName(raw: string): boolean {
  const value = trimOrgName(raw);
  if (!value || value.length > 120) return false;
  if (ROLE_CUE_START.test(value)) return false;
  if (ORG_NAME_CUE.test(value)) return true;
  return value.split(/\s+/u).length <= 5 && !ORG_NAME_STOP.test(value);
}

function extractOrganizations(
  text: string,
  hints: {
    funderType?: string | null | undefined;
    tier?: string | null | undefined;
    pageUrl?: string | null | undefined;
    siteName?: string | null | undefined;
  },
): FunderOrganization[] {
  const found: FunderOrganization[] = [];
  const lines = text
    .split(/\n+/u)
    .map((line) => line.replace(/\s+/gu, " ").trim())
    .filter(Boolean)
    .slice(0, 80);
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex]!;
    for (const { role, pattern } of ROLE_PATTERNS) {
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(line)) !== null) {
        if (!roleCueAllowed(line, match.index)) continue;
        const tail = line.slice(match.index + match[0].length);
        let name = trimOrgName(tail);
        let evidenceLine = line;
        if (!name) {
          const next = lines[lineIndex + 1];
          if (!next || !looksLikeOrgName(next)) continue;
          name = trimOrgName(next);
          evidenceLine = `${line} ${next}`;
        }
        if (!name) continue;
        if (found.some((entry) => sameName(entry.name, name))) continue;
        const evidence = evidenceLine.trim().slice(0, 220);
        found.push({
          name,
          role,
          sponsorType: classifySponsorType(name, hints),
          ...(evidence ? { evidence } : {}),
        });
        if (found.length >= 8) return found;
      }
    }
  }
  return found;
}

/** Validate and trim a stored identity. Invalid fields are dropped. */
export function normalizeFunderIdentity(value: unknown): FunderIdentity | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const name = typeof record["name"] === "string" ? trimOrgName(record["name"]) : "";
  if (!name) return null;
  const role = FUNDER_ROLES.includes(record["role"] as FunderRole)
    ? (record["role"] as FunderRole)
    : "funder";
  const sponsorType = SPONSOR_TYPES.includes(record["sponsorType"] as SponsorType)
    ? (record["sponsorType"] as SponsorType)
    : "unknown";
  const source =
    record["source"] === "page" || record["source"] === "record" ? record["source"] : "stored";
  const out: FunderIdentity = { name, role, sponsorType, source };
  if (typeof record["evidence"] === "string") {
    const evidence = record["evidence"].replace(/\s+/gu, " ").trim().slice(0, 220);
    if (evidence) out.evidence = evidence;
  }
  if (Array.isArray(record["organizations"])) {
    const others: FunderOrganization[] = [];
    for (const entry of record["organizations"].slice(0, 8)) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const item = entry as Record<string, unknown>;
      const itemName = typeof item["name"] === "string" ? trimOrgName(item["name"]) : "";
      if (!itemName || sameName(itemName, name)) continue;
      if (others.some((existing) => sameName(existing.name, itemName))) continue;
      const itemRole = FUNDER_ROLES.includes(item["role"] as FunderRole)
        ? (item["role"] as FunderRole)
        : "partner";
      const itemType = SPONSOR_TYPES.includes(item["sponsorType"] as SponsorType)
        ? (item["sponsorType"] as SponsorType)
        : "unknown";
      const organization: FunderOrganization = {
        name: itemName,
        role: itemRole,
        sponsorType: itemType,
      };
      if (typeof item["evidence"] === "string") {
        const evidence = item["evidence"].replace(/\s+/gu, " ").trim().slice(0, 220);
        if (evidence) organization.evidence = evidence;
      }
      others.push(organization);
    }
    if (others.length) out.organizations = others;
  }
  return out;
}

/** Source detail is safe to store as-is; stored values are normalized on read. */
export function storableFunderIdentity(identity: FunderIdentity): FunderIdentity {
  return normalizeFunderIdentity(identity) ?? identity;
}

export function hasFunderIdentity(identity: FunderIdentity | null | undefined): boolean {
  return Boolean(identity?.name);
}

/**
 * Resolve the funder identity from stored scan facts, page/summary wording and
 * the record's own funder name. An explicit funder named by the page wins over
 * an administrator or sponsor; the record name is kept as the funder when the
 * page names no funder. Stored scan facts win over re-reading older rows.
 */
export function resolveFunderIdentity(input: {
  name?: string | null | undefined;
  text?: string | null | undefined;
  funderType?: string | null | undefined;
  tier?: string | null | undefined;
  pageUrl?: string | null | undefined;
  siteName?: string | null | undefined;
  stored?: unknown;
}): FunderIdentity | null {
  const stored = normalizeFunderIdentity(input.stored);
  if (stored) return stored;
  const hints = {
    funderType: input.funderType,
    tier: input.tier,
    pageUrl: input.pageUrl,
    siteName: input.siteName,
  };
  const organizations = extractOrganizations(input.text ?? "", hints);
  const recordName = trimOrgName(input.name ?? "");
  const recordMatches = organizations.some((entry) => sameName(entry.name, recordName));
  const pageNamesOnlyOtherRoles =
    organizations.length > 0 && !organizations.some((entry) => entry.role === "funder");
  if (recordName && !recordMatches && !pageNamesOnlyOtherRoles) {
    organizations.unshift({
      name: recordName,
      role: "funder",
      sponsorType: classifySponsorType(recordName, hints),
    });
  }
  if (!organizations.length) return null;
  const primary = organizations.find((entry) => entry.role === "funder") ?? organizations[0]!;
  const others = organizations.filter((entry) => !sameName(entry.name, primary.name));
  return {
    name: primary.name,
    role: primary.role,
    sponsorType: primary.sponsorType,
    source: primary.evidence ? "page" : "record",
    ...(primary.evidence ? { evidence: primary.evidence } : {}),
    ...(others.length ? { organizations: others } : {}),
  };
}

/** Common grant fields accepted by resolveGrantFunderIdentity. */
export type GrantFunderFields = {
  funder?: string | null;
  funderName?: string | null;
  funder_name?: string | null;
  agency?: string | null;
  funderType?: string | null;
  funder_type?: string | null;
  tier?: string | null;
  poolTier?: string | null;
  pool_tier?: string | null;
  grantTier?: string | null;
  grant_tier?: string | null;
  summaryText?: string | null;
  summary_text?: string | null;
  summary?: string | null;
  description?: string | null;
  prerequisites?: string | readonly string[] | null;
  officialUrl?: string | null;
  official_url?: string | null;
  portalUrl?: string | null;
  portal_url?: string | null;
  sourceUrl?: string | null;
  source_url?: string | null;
  applyUrl?: string | null;
  apply_url?: string | null;
  url?: string | null;
  siteName?: string | null;
  funderIdentity?: FunderIdentity | null;
  funder_identity?: FunderIdentity | null;
};

export type GrantFunderOverrides = {
  name?: string | null | undefined;
  funderType?: string | null | undefined;
  tier?: string | null | undefined;
  pageUrl?: string | null | undefined;
  siteName?: string | null | undefined;
  text?: string | null | undefined;
  stored?: unknown;
};

/**
 * One resolver for UI cards, hubs, guest matches and the grant summary. Reads the
 * stored identity from either shape and otherwise resolves from whatever funder,
 * text, link and type fields the row carries. Pass null in an override to drop a
 * record type hint (for example public preview rows).
 */
export function resolveGrantFunderIdentity(
  grant: GrantFunderFields | null | undefined,
  overrides: GrantFunderOverrides = {},
): FunderIdentity | null {
  if (!grant) return null;
  const stored =
    overrides.stored !== undefined
      ? overrides.stored
      : (grant.funderIdentity ?? grant.funder_identity);
  const normalized = normalizeFunderIdentity(stored);
  if (normalized) return normalized;
  const name =
    overrides.name !== undefined
      ? overrides.name
      : (grant.funderName ?? grant.funder_name ?? grant.funder ?? grant.agency ?? "");
  const summary =
    grant.summaryText ?? grant.summary_text ?? grant.summary ?? grant.description ?? "";
  const prerequisites = Array.isArray(grant.prerequisites)
    ? grant.prerequisites.filter(Boolean).join("\n")
    : typeof grant.prerequisites === "string"
      ? grant.prerequisites
      : "";
  const text =
    overrides.text !== undefined
      ? overrides.text
      : [summary, prerequisites].filter(Boolean).join("\n");
  const funderType =
    overrides.funderType !== undefined
      ? overrides.funderType
      : (grant.funderType ?? grant.funder_type);
  const tier =
    overrides.tier !== undefined
      ? overrides.tier
      : (grant.tier ?? grant.poolTier ?? grant.pool_tier ?? grant.grantTier ?? grant.grant_tier);
  const pageUrl =
    overrides.pageUrl !== undefined
      ? overrides.pageUrl
      : (grant.officialUrl ??
        grant.official_url ??
        grant.portalUrl ??
        grant.portal_url ??
        grant.sourceUrl ??
        grant.source_url ??
        grant.applyUrl ??
        grant.apply_url ??
        grant.url);
  const siteName = overrides.siteName !== undefined ? overrides.siteName : (grant.siteName ?? name);
  return resolveFunderIdentity({ name, funderType, tier, pageUrl, siteName, text, stored });
}

function identityEntry(name: string, suffix: string): string {
  return name.endsWith(")") ? `${name} — ${suffix}` : `${name} (${suffix})`;
}

/** One line for the primary identity: "Name (role, type)" when role is not funder. */
export function funderIdentityLines(identity: FunderIdentity | null | undefined): string[] {
  if (!identity?.name) return [];
  const type = sponsorTypeLabel(identity.sponsorType).toLowerCase();
  const role =
    identity.role === "funder" ? "" : `${funderRoleLabel(identity.role).toLowerCase()}, `;
  const lines = [identityEntry(identity.name, `${role}${type}`)];
  for (const org of identity.organizations ?? []) {
    if (sameName(org.name, identity.name)) continue;
    const orgType = sponsorTypeLabel(org.sponsorType).toLowerCase();
    lines.push(
      org.role === "funder"
        ? `Also named: ${identityEntry(org.name, orgType)}`
        : `${funderRoleLabel(org.role)}: ${identityEntry(org.name, orgType)}`,
    );
  }
  return lines.slice(0, 5);
}

/** Full display text for a card row, e.g. "Example Foundation (private foundation); Administrator: State Agency (state agency)". */
export function funderIdentityText(identity: FunderIdentity | null | undefined): string {
  return funderIdentityLines(identity).join("; ");
}
