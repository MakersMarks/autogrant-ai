/**
 * Shared, non-secret rules for account support access.
 *
 * The grant itself lives in the account owner's Supabase auth metadata. A
 * support person must be signed in with the exact email the owner granted.
 * These helpers are deliberately free of server imports so the UI can show the
 * same rules it enforces.
 */

export const SUPPORT_EMAIL_METADATA_KEY = "support_email";
export const SUPPORT_STATUS_REQUEST_METADATA_KEY = "support_status_request";
export const SUPPORT_LAST_ACCESS_METADATA_KEY = "support_last_access_at";

export const SUPPORT_APPLICATION_STATUSES = [
  "draft",
  "submission_ready",
  "submitted",
  "under_review",
  "awarded",
  "not_selected",
] as const;

export type SupportApplicationStatus = (typeof SUPPORT_APPLICATION_STATUSES)[number];

export const SUPPORT_REQUESTABLE_STATUSES = ["under_review", "awarded", "not_selected"] as const;

export type SupportRequestableStatus = (typeof SUPPORT_REQUESTABLE_STATUSES)[number];

export function isSupportRequestableStatus(value: unknown): value is SupportRequestableStatus {
  return (
    typeof value === "string" && (SUPPORT_REQUESTABLE_STATUSES as readonly string[]).includes(value)
  );
}

export type SupportStatusRequest = {
  applicationId: string;
  applicationName: string;
  nextStatus: SupportRequestableStatus;
  requestedBy: string;
  requestedAt: string;
};

export const SUPPORT_PROFILE_FIELDS = [
  "project_name",
  "entity_type",
  "lifecycle_stage",
  "industry",
  "sector_code",
  "location",
  "funding_goal",
  "funding_purpose",
  "email",
] as const;

export type SupportProfileField = (typeof SUPPORT_PROFILE_FIELDS)[number];

export type SupportProfile = {
  project_name: string;
  entity_type: string;
  lifecycle_stage: string;
  industry: string;
  sector_code: string;
  location: string;
  funding_goal: string;
  funding_purpose: string;
  email: string;
  demographics: string[];
  autopilot: boolean;
  onboarded: boolean;
};

export type SupportFundingSummary = {
  goal: number;
  awarded: number;
  remaining: number;
  progress: number;
};

export type SupportBankContext = {
  institutionName: string;
  accountType: string;
  mask: string;
  routingLast4: string;
  connected: boolean;
  deposits: { id: string; amount: number; sourceLabel: string; postedAt: string }[];
};

export type SupportAccountSettings = {
  name: string;
  phone: string;
  notificationOptIn: boolean;
};

export type SupportApplication = {
  id: string;
  name: string;
  funder: string;
  amount: string;
  status: string;
  confirmation: string;
  created_at: string;
  narrative: string;
};

export type SupportAccount = {
  ownerEmail: string;
  profile: SupportProfile;
  account: SupportAccountSettings;
  applications: SupportApplication[];
  statusRequest: SupportStatusRequest | null;
  funding: SupportFundingSummary;
  bank: SupportBankContext;
};

export type SupportProfileUpdate = Partial<Pick<SupportProfile, SupportProfileField>>;

export function normalizeSupportEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

/**
 * The one authorization rule for support access. Comparing normalized email
 * values keeps the owner's saved grant case-insensitive without allowing a
 * different account through.
 */
export function supportGrantMatches(grantedEmail: unknown, signedInEmail: unknown): boolean {
  const granted = normalizeSupportEmail(grantedEmail);
  const signedIn = normalizeSupportEmail(signedInEmail);
  return Boolean(granted) && granted === signedIn;
}

export function isSupportApplicationStatus(value: unknown): value is SupportApplicationStatus {
  return (
    typeof value === "string" && (SUPPORT_APPLICATION_STATUSES as readonly string[]).includes(value)
  );
}

/**
 * Application rows store a submission confirmation in the status column after
 * a double colon. Parse it the same way the applicant workspace does so the
 * support view never displays or writes a status the main app cannot read.
 */
export function parseSupportApplicationStatus(raw: unknown): {
  status: string;
  confirmation: string;
} {
  const value = typeof raw === "string" ? raw : "";
  const separator = value.indexOf("::");
  const candidate = (separator === -1 ? value : value.slice(0, separator)).trim().toLowerCase();
  return {
    status: isSupportApplicationStatus(candidate) ? candidate : "draft",
    confirmation: separator === -1 ? "" : value.slice(separator + 2).trim(),
  };
}

/**
 * Support may ask the applicant to record a post-submission decision, but may
 * not write status itself. These are the only transitions a request can name;
 * the applicant approves the request in their own workspace.
 */
export function canRequestSupportStatus(currentRaw: unknown, next: unknown): boolean {
  if (!isSupportRequestableStatus(next)) return false;
  const current = parseSupportApplicationStatus(currentRaw).status;
  if (next === "under_review") return current === "submitted";
  return current === "submitted" || current === "under_review";
}

export function parseSupportStatusRequest(value: unknown): SupportStatusRequest | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const nextStatus = record["nextStatus"];
  if (
    typeof record["applicationId"] !== "string" ||
    typeof record["applicationName"] !== "string" ||
    typeof record["requestedBy"] !== "string" ||
    typeof record["requestedAt"] !== "string" ||
    !isSupportRequestableStatus(nextStatus)
  ) {
    return null;
  }
  return {
    applicationId: record["applicationId"],
    applicationName: record["applicationName"],
    nextStatus,
    requestedBy: record["requestedBy"],
    requestedAt: record["requestedAt"],
  };
}

/**
 * Build a profile update from client input, dropping every field the support
 * console is not allowed to change. This is intentionally an allowlist: a
 * future profile column cannot become support-editable by accident.
 */
export function supportProfilePatch(input: Record<string, unknown>): SupportProfileUpdate {
  const patch: SupportProfileUpdate = {};
  for (const field of SUPPORT_PROFILE_FIELDS) {
    const value = input[field];
    if (typeof value === "string") patch[field] = value;
  }
  return patch;
}

export const SUPPORT_ACCESS_SCOPE =
  "Support can view and update the business profile, contact name and phone, notification email, and application tracker. Vault documents are never included.";

export const SUPPORT_ACCESS_DENIED_MESSAGE =
  "No active support access for that account. Ask the client to grant access from Settings.";
