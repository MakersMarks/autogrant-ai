/** SAM.gov UEIs are 12 letters and numbers. The letters I and O are never used. */
export const SAM_UEI_PATTERN = /^[A-HJ-NP-Z0-9]{12}$/i;

/** CAGE codes are 5 letters and numbers. */
export const SAM_CAGE_PATTERN = /^[A-Z0-9]{5}$/i;

/**
 * Front-end switch. Keep the SAM.gov lookup and data helpers in the backend
 * only until the product has practical messages for applicants.
 */
export const SAM_REGISTRATION_UI_VISIBLE = false;

export function isValidSamUei(value: string): boolean {
  return SAM_UEI_PATTERN.test(value.trim());
}

export type SamRegistrationVerdict = "active" | "expired" | "inactive" | "unknown";

/**
 * SAM.gov's entity API returns words such as "Active" and "Inactive" in the
 * v3 entityRegistration record. Some older responses use one-letter codes.
 * Read both spellings so a live registration is not reported as unknown.
 */
export function samRegistrationVerdict(raw: unknown): SamRegistrationVerdict {
  const value = String(raw ?? "")
    .trim()
    .toUpperCase();
  if (value === "A" || value === "ACTIVE") return "active";
  if (value === "E" || value === "EXPIRED") return "expired";
  if (value === "I" || value === "INACTIVE") return "inactive";
  return "unknown";
}

/** The verified entity facts the backend can reuse without showing them in the UI. */
export type SamEntityDetails = {
  uei: string | null;
  cageCode: string | null;
  legalName: string | null;
  status: SamRegistrationVerdict;
  expirationDate: string | null;
  purposeOfRegistration: string | null;
  naicsCodes: string[];
  city: string | null;
  state: string | null;
  country: string | null;
};

export type SamLookupResult =
  | { status: "not_configured" }
  | { status: "not_found" }
  | { status: "identifier_mismatch" }
  | {
      status: SamRegistrationVerdict;
      expirationDate: string | null;
      entity: SamEntityDetails;
    };

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function textValue(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (Array.isArray(value)) {
    const parts = value.map(textValue).filter((item): item is string => Boolean(item));
    const joined = [...new Set(parts)].join(", ");
    return joined || null;
  }
  return null;
}

function textList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return [...new Set(value.flatMap(textList))];
  }
  if (typeof value === "number" && Number.isFinite(value)) return [String(value)];
  if (typeof value === "string") {
    return value
      .split(/[,;]/u)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

/**
 * Read one SAM.gov entity API response. The caller supplies the query so a
 * UEI-only or CAGE-only lookup can be checked against the returned record.
 */
export function parseSamEntityResponse(
  payload: unknown,
  query: { uei?: string | undefined; cageCode?: string | undefined },
): SamLookupResult {
  const root = asRecord(payload);
  const rows = root?.["entityData"];
  if (!Array.isArray(rows)) {
    throw new Error("SAM.gov returned an unexpected response; the registration was not verified.");
  }
  const wantedUei = query.uei?.trim().toUpperCase() ?? "";
  const wantedCage = query.cageCode?.trim().toUpperCase() ?? "";
  const match = rows.find((row) => {
    const entity = asRecord(row) ?? {};
    const registration = asRecord(entity["entityRegistration"]) ?? {};
    const entityUei = String(registration["ueiSAM"] ?? entity["ueiSAM"] ?? "")
      .trim()
      .toUpperCase();
    const entityCage = String(registration["cageCode"] ?? entity["cageCode"] ?? "")
      .trim()
      .toUpperCase();
    return (!wantedUei || entityUei === wantedUei) && (!wantedCage || entityCage === wantedCage);
  });
  const entity = asRecord(match);
  if (!entity) {
    return {
      status: wantedUei && wantedCage ? "identifier_mismatch" : "not_found",
    };
  }

  const registration = asRecord(entity["entityRegistration"]) ?? {};
  const recordUei = String(registration["ueiSAM"] ?? entity["ueiSAM"] ?? "")
    .trim()
    .toUpperCase();
  const recordCage = String(registration["cageCode"] ?? entity["cageCode"] ?? "")
    .trim()
    .toUpperCase();
  const status = samRegistrationVerdict(
    registration["registrationStatus"] ??
      registration["samExtractCode"] ??
      entity["registrationStatus"] ??
      entity["samExtractCode"],
  );
  const expirationRaw =
    registration["registrationExpirationDate"] ?? entity["registrationExpirationDate"];
  const expirationDate = typeof expirationRaw === "string" ? expirationRaw.trim() || null : null;
  const address =
    asRecord(entity["physicalAddress"]) ?? asRecord(registration["physicalAddress"]) ?? {};
  const legalName =
    textValue(registration["legalBusinessName"]) ??
    textValue(entity["legalBusinessName"]) ??
    textValue(registration["legalName"]) ??
    textValue(entity["legalName"]);
  const purposeOfRegistration =
    textValue(registration["purposeOfRegistrationDesc"]) ??
    textValue(registration["purposeOfRegistration"]) ??
    textValue(entity["purposeOfRegistrationDesc"]) ??
    textValue(entity["purposeOfRegistration"]);
  const naicsCodes = [
    ...new Set([
      ...textList(entity["naicsCode"]),
      ...textList(entity["naicsCodes"]),
      ...textList(entity["primaryNaics"]),
      ...textList(registration["naicsCode"]),
      ...textList(registration["naicsCodes"]),
    ]),
  ];

  const details: SamEntityDetails = {
    uei: recordUei || wantedUei || null,
    cageCode: recordCage || wantedCage || null,
    legalName,
    status,
    expirationDate,
    purposeOfRegistration,
    naicsCodes,
    city: textValue(address["city"]) ?? textValue(registration["city"]),
    state:
      textValue(address["stateOrProvinceCode"]) ??
      textValue(address["state"]) ??
      textValue(registration["stateOfProvince"]),
    country: textValue(address["countryCode"]) ?? textValue(address["country"]),
  };

  return {
    status,
    expirationDate,
    entity: details,
  };
}

export type SamBackendNextStep =
  "ready_for_federal_awards" | "renew_before_applying" | "verify_registration";

/** True when a grant record is federal money that needs a federal registration. */
export function isFederalGrantTarget(input: {
  grantId?: string | null | undefined;
  poolTier?: string | null | undefined;
  tier?: string | null | undefined;
}): boolean {
  const id = input.grantId?.trim() ?? "";
  if (/^\d+$/u.test(id) || /^sbir-/iu.test(id)) return true;
  const pool = (input.poolTier ?? "").trim().toLowerCase();
  if (pool === "federal" || pool === "federal_innovation") return true;
  return /\bfederal\b/iu.test(input.tier ?? "");
}

export type SamBackendSignals = {
  federalAwardsReady: boolean;
  renewalDueSoon: boolean;
  expiresBeforeDeadline: boolean | null;
  daysUntilExpiry: number | null;
  nextStep: SamBackendNextStep;
};

const DAY_MS = 86_400_000;

function timeOf(value: Date | string | null | undefined): number | null {
  if (!value) return null;
  if (value instanceof Date) {
    const time = value.getTime();
    return Number.isFinite(time) ? time : null;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Backend guidance for a federal application. It checks the registration
 * against the application deadline and renewal window without writing to the
 * profile or showing anything in the UI.
 */
export function samRegistrationSignals(
  result: SamLookupResult,
  options: { now?: Date | string; deadline?: string | null } = {},
): SamBackendSignals {
  if (
    result.status === "not_configured" ||
    result.status === "not_found" ||
    result.status === "identifier_mismatch" ||
    result.status === "unknown"
  ) {
    return {
      federalAwardsReady: false,
      renewalDueSoon: false,
      expiresBeforeDeadline: null,
      daysUntilExpiry: null,
      nextStep: "verify_registration",
    };
  }

  const nowMs = timeOf(options.now ?? new Date()) ?? Date.now();
  const expiryMs = timeOf(result.expirationDate);
  const deadlineMs = timeOf(options.deadline);
  const daysUntilExpiry = expiryMs === null ? null : Math.ceil((expiryMs - nowMs) / DAY_MS);
  const expiresBeforeDeadline =
    expiryMs !== null && deadlineMs !== null ? expiryMs < deadlineMs : null;

  if (result.status !== "active") {
    return {
      federalAwardsReady: false,
      renewalDueSoon: daysUntilExpiry !== null && daysUntilExpiry <= 60,
      expiresBeforeDeadline,
      daysUntilExpiry,
      nextStep: "renew_before_applying",
    };
  }

  const pastExpiry = daysUntilExpiry !== null && daysUntilExpiry < 0;
  const federalAwardsReady = !pastExpiry && expiresBeforeDeadline !== true;
  return {
    federalAwardsReady,
    renewalDueSoon: daysUntilExpiry !== null && daysUntilExpiry <= 60,
    expiresBeforeDeadline,
    daysUntilExpiry,
    nextStep: federalAwardsReady ? "ready_for_federal_awards" : "renew_before_applying",
  };
}

const BUSINESS_SUFFIXES = new Set([
  "co",
  "company",
  "corp",
  "corporation",
  "inc",
  "incorporated",
  "limited",
  "llc",
  "llp",
  "lp",
  "ltd",
  "pc",
  "pllc",
]);

/** Compare business names without punctuation, case or common legal suffixes. */
export function samBusinessNameMatch(
  samName: string | null | undefined,
  profileName: string | null | undefined,
): boolean | null {
  const clean = (value: string | null | undefined) => {
    const words = (value ?? "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/gu, "")
      .toLowerCase()
      .replace(/&/gu, " and ")
      .replace(/[^a-z0-9]+/gu, " ")
      .trim()
      .split(/\s+/u)
      .filter(Boolean);
    while (words.length > 1 && BUSINESS_SUFFIXES.has(words[words.length - 1] ?? "")) {
      words.pop();
    }
    return words.join(" ");
  };
  const left = clean(samName);
  const right = clean(profileName);
  if (!left || !right) return null;
  return left === right;
}

/** Compare the SAM state code with a state code or a saved location string. */
export function samStateMatch(
  samState: string | null | undefined,
  profileState: string | null | undefined,
): boolean | null {
  const left = (samState ?? "").trim().toUpperCase();
  const right = (profileState ?? "").trim().toUpperCase();
  if (!left || !right) return null;
  if (left === right) return true;
  if (left.length === 2) {
    return new RegExp(`(^|[^A-Z])${left}([^A-Z]|$)`, "u").test(right);
  }
  return false;
}

const SAM_FRONT_END_TERMS = /\b(?:sam(?:\.gov)?|uei|cage)\b|unique entity (?:id|identifier)/iu;

/**
 * Source records can still list SAM.gov or a UEI. Hide those lines from public
 * displays while the feature is off, but keep them for backend logic.
 */
export function visibleSamTextLines<T extends string>(lines: readonly T[] | null | undefined): T[] {
  const list = lines ?? [];
  if (SAM_REGISTRATION_UI_VISIBLE) return [...list];
  return list.filter((line) => !SAM_FRONT_END_TERMS.test(line));
}

/**
 * True when the registration purpose covers federal assistance awards, false
 * when it covers contracts only, and null when the text does not say.
 */
export function samPurposeSupportsAssistance(purpose: string | null | undefined): boolean | null {
  const text = (purpose ?? "").trim().toLowerCase();
  if (!text) return null;
  if (
    /\b(?:all awards|federal assistance|financial assistance|assistance awards?|grants?)\b/u.test(
      text,
    )
  ) {
    return true;
  }
  if (/\bcontracts?\b/u.test(text)) return false;
  return null;
}

export type SamBackendFlag =
  | "unverified"
  | "expired_or_inactive"
  | "expires_before_deadline"
  | "renewal_due_soon"
  | "legal_name_mismatch"
  | "state_mismatch"
  | "purpose_not_assistance";

export type SamBackendProfile = {
  legalName?: string | null;
  state?: string | null;
};

export type SamBackendReview = {
  signals: SamBackendSignals;
  supportsFederalAssistance: boolean | null;
  legalNameMatch: boolean | null;
  stateMatch: boolean | null;
  flags: SamBackendFlag[];
  nextStep: SamBackendNextStep;
};

/** One backend-only review for identity, purpose, renewal and deadline checks. */
export type SamReviewIssue = {
  code: SamBackendFlag;
  /** One plain sentence the applicant can act on. No hidden feature labels. */
  message: string;
  /** True when this issue stops a federal application from being submission-ready. */
  blocksSubmission: boolean;
};

/** Plain wording for each backend review flag, shared by draft and submission checks. */
export const SAM_REVIEW_MESSAGES: Record<SamBackendFlag, string> = {
  unverified:
    "AutoGrant could not confirm your federal registration. Check that it is active before you submit.",
  expired_or_inactive:
    "Your federal registration is expired or inactive. Renew or activate it before you submit.",
  expires_before_deadline:
    "Your federal registration expires before this grant closes. Renew it before you submit.",
  renewal_due_soon: "Your federal registration expires within 60 days. Start the renewal now.",
  legal_name_mismatch:
    "Your saved legal name does not match the name on your federal registration. Make them match before you submit.",
  state_mismatch:
    "Your saved state does not match the address on your federal registration. Correct it before you submit.",
  purpose_not_assistance:
    "Your federal registration does not cover federal assistance awards. Update it before you submit.",
};

/** Turn one backend review into actionable issues for the draft or submission check. */
export function samReviewIssues(review: SamBackendReview | null | undefined): SamReviewIssue[] {
  if (!review) return [];
  return review.flags.map((code) => ({
    code,
    message: SAM_REVIEW_MESSAGES[code],
    blocksSubmission: code !== "renewal_due_soon",
  }));
}

export function samBackendReview(
  result: SamLookupResult,
  options: {
    now?: Date | string;
    deadline?: string | null;
    profile?: SamBackendProfile | null;
  } = {},
): SamBackendReview {
  const signals = samRegistrationSignals(result, {
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.deadline === undefined ? {} : { deadline: options.deadline }),
  });
  const entity = "entity" in result ? result.entity : null;
  const supportsFederalAssistance = entity
    ? samPurposeSupportsAssistance(entity.purposeOfRegistration)
    : null;
  const legalNameMatch = entity
    ? samBusinessNameMatch(entity.legalName, options.profile?.legalName)
    : null;
  const stateMatch = entity ? samStateMatch(entity.state, options.profile?.state) : null;
  const flags: SamBackendFlag[] = [];
  if (signals.nextStep === "verify_registration") flags.push("unverified");
  if (result.status === "expired" || result.status === "inactive") {
    flags.push("expired_or_inactive");
  }
  if (signals.expiresBeforeDeadline === true) flags.push("expires_before_deadline");
  if (signals.renewalDueSoon) flags.push("renewal_due_soon");
  if (legalNameMatch === false) flags.push("legal_name_mismatch");
  if (stateMatch === false) flags.push("state_mismatch");
  if (supportsFederalAssistance === false) flags.push("purpose_not_assistance");
  return {
    signals,
    supportsFederalAssistance,
    legalNameMatch,
    stateMatch,
    flags,
    nextStep: signals.nextStep,
  };
}
