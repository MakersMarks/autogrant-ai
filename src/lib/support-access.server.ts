import {
  normalizeSupportEmail,
  parseSupportApplicationStatus,
  parseSupportStatusRequest,
  SUPPORT_ACCESS_DENIED_MESSAGE,
  SUPPORT_EMAIL_METADATA_KEY,
  SUPPORT_LAST_ACCESS_METADATA_KEY,
  SUPPORT_STATUS_REQUEST_METADATA_KEY,
  supportGrantMatches,
  type SupportAccount,
  type SupportApplication,
  type SupportProfile,
} from "./support-access";

export type SupportAdminClient = import("@supabase/supabase-js").SupabaseClient<
  import("@/integrations/supabase/types").Database
>;

/**
 * Resolve the account owner from the sign-in email the support person typed.
 * The notification address in `profiles.email` is user-editable and may belong
 * to a different account, so it must never decide whose account is opened.
 * The grant check below is still mandatory.
 */
export async function findSupportOwnerId(
  admin: SupportAdminClient,
  email: string,
): Promise<string | null> {
  for (let page = 1; page <= 10; page += 1) {
    const { data, error: listError } = await admin.auth.admin.listUsers({
      page,
      perPage: 1000,
    });
    if (listError) throw new Error("Could not look up the client account.");
    const match = data.users.find((user) => normalizeSupportEmail(user.email) === email);
    if (match) return match.id;
    if (data.users.length < 1000) break;
  }
  return null;
}

export type SupportDraftInput = {
  requestId: string;
  name: string;
  funder: string;
  amount: string;
  narrative: string;
};

/**
 * Insert a support-created tracker draft once. The request id doubles as the
 * row id, so a retry after a lost response (or two overlapping requests) can
 * never create a second draft for the same submit action.
 */
export async function saveSupportDraft(
  admin: SupportAdminClient,
  ownerId: string,
  draft: SupportDraftInput,
): Promise<void> {
  const findExisting = () =>
    admin
      .from("applications")
      .select("id")
      .eq("id", draft.requestId)
      .eq("user_id", ownerId)
      .maybeSingle();

  const { data: existing, error: existingError } = await findExisting();
  if (existingError) throw new Error("Could not check the tracker draft.");
  if (existing) return;

  const { error } = await admin.from("applications").insert({
    id: draft.requestId,
    user_id: ownerId,
    grant_id: `support-${draft.requestId}`,
    name: draft.name,
    funder: draft.funder,
    amount: draft.amount,
    narrative: draft.narrative,
    status: "draft",
  });
  if (error) {
    const { data: insertedByRetry } = await findExisting();
    if (insertedByRetry) return;
    throw new Error(`Application tracker draft could not be added: ${error.message}`);
  }
}

/**
 * Verify that the signed-in support person is the exact email the owner
 * granted. Every support read and write goes through this check; the owner id
 * is derived from the owner email on the server, never trusted from the client.
 */
export async function requireSupportGrant(
  admin: SupportAdminClient,
  supportUserId: string,
  ownerEmail: string,
): Promise<{ ownerId: string; ownerEmail: string; supportEmail: string }> {
  const { data: supportUser, error: supportError } =
    await admin.auth.admin.getUserById(supportUserId);
  if (supportError || !supportUser.user) {
    throw new Error("Could not verify the signed-in support account.");
  }
  if (!supportUser.user.email_confirmed_at) {
    throw new Error("Confirm your email before opening a client account.");
  }
  const signedInEmail = normalizeSupportEmail(supportUser.user.email);
  if (!signedInEmail) throw new Error(SUPPORT_ACCESS_DENIED_MESSAGE);

  const ownerId = await findSupportOwnerId(admin, ownerEmail);
  if (!ownerId) throw new Error(SUPPORT_ACCESS_DENIED_MESSAGE);

  const { data: owner, error: ownerError } = await admin.auth.admin.getUserById(ownerId);
  if (ownerError || !owner.user) throw new Error(SUPPORT_ACCESS_DENIED_MESSAGE);

  const grantedEmail = owner.user.user_metadata?.[SUPPORT_EMAIL_METADATA_KEY];
  if (!supportGrantMatches(grantedEmail, signedInEmail)) {
    throw new Error(SUPPORT_ACCESS_DENIED_MESSAGE);
  }

  return {
    ownerId,
    ownerEmail: normalizeSupportEmail(owner.user.email) || ownerEmail,
    supportEmail: signedInEmail,
  };
}

const EMPTY_SUPPORT_PROFILE: SupportProfile = {
  project_name: "",
  entity_type: "",
  lifecycle_stage: "",
  industry: "",
  sector_code: "",
  location: "",
  funding_goal: "",
  funding_purpose: "",
  email: "",
  demographics: [],
  autopilot: false,
  onboarded: false,
};

function toSupportProfile(profile: {
  project_name: string;
  entity_type: string;
  lifecycle_stage: string;
  industry: string;
  location: string;
  funding_goal: string;
  funding_purpose: string;
  sector_code: string;
  email: string | null;
  demographics: string[];
  autopilot: boolean;
  onboarded: boolean;
}): SupportProfile {
  return {
    project_name: profile.project_name ?? "",
    entity_type: profile.entity_type ?? "",
    lifecycle_stage: profile.lifecycle_stage ?? "",
    industry: profile.industry ?? "",
    sector_code: profile.sector_code ?? "",
    location: profile.location ?? "",
    funding_goal: profile.funding_goal ?? "",
    funding_purpose: profile.funding_purpose ?? "",
    email: profile.email ?? "",
    demographics: profile.demographics ?? [],
    autopilot: profile.autopilot === true,
    onboarded: profile.onboarded === true,
  };
}

function toSupportApplication(application: {
  id: string;
  name: string;
  funder: string;
  amount: string;
  status: string;
  created_at: string;
  narrative: string;
}): SupportApplication {
  const parsedStatus = parseSupportApplicationStatus(application.status);
  return {
    id: application.id,
    name: application.name,
    funder: application.funder,
    amount: application.amount,
    status: parsedStatus.status,
    confirmation: parsedStatus.confirmation,
    created_at: application.created_at,
    narrative: application.narrative ?? "",
  };
}

export async function loadSupportAccount(
  admin: SupportAdminClient,
  ownerId: string,
  ownerEmail: string,
): Promise<SupportAccount> {
  const [{ data: profile, error: profileError }, { data: applications, error: appError }, owner] =
    await Promise.all([
      admin
        .from("profiles")
        .select(
          "project_name, entity_type, lifecycle_stage, industry, sector_code, location, funding_goal, funding_purpose, email, demographics, autopilot, onboarded",
        )
        .eq("id", ownerId)
        .maybeSingle(),
      admin
        .from("applications")
        .select("id, name, funder, amount, status, created_at, narrative")
        .eq("user_id", ownerId)
        .order("created_at", { ascending: false }),
      admin.auth.admin.getUserById(ownerId),
    ]);

  if (profileError) throw new Error("Could not load the client profile.");
  if (appError) throw new Error("Could not load the client application tracker.");
  if (owner.error || !owner.data.user) {
    throw new Error("Could not load the client account settings.");
  }

  const metadata = owner.data.user.user_metadata ?? {};
  const fundingGoal = Number(String(profile?.funding_goal ?? "").replace(/[^0-9.]/g, "")) || 0;
  const rawDeposits = metadata["business_bank_deposits"];
  const deposits = (Array.isArray(rawDeposits) ? rawDeposits : []).flatMap((value, index) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return [];
    const record = value as Record<string, unknown>;
    const amount =
      typeof record["amount"] === "number" ? record["amount"] : Number(record["amount"]);
    if (!Number.isFinite(amount)) return [];
    return [
      {
        id: typeof record["id"] === "string" ? record["id"] : `deposit-${index + 1}`,
        amount,
        sourceLabel:
          typeof record["sourceLabel"] === "string" ? record["sourceLabel"] : "Grant deposit",
        postedAt: typeof record["postedAt"] === "string" ? record["postedAt"] : "",
      },
    ];
  });
  const awarded = deposits.reduce((total, deposit) => total + deposit.amount, 0);
  const remaining = Math.max(fundingGoal - awarded, 0);
  const bankRaw = metadata["business_bank_account"];
  const bank =
    bankRaw && typeof bankRaw === "object" && !Array.isArray(bankRaw)
      ? (bankRaw as Record<string, unknown>)
      : {};

  return {
    ownerEmail,
    profile: profile ? toSupportProfile(profile) : { ...EMPTY_SUPPORT_PROFILE },
    account: {
      name: typeof metadata["name"] === "string" ? metadata["name"] : "",
      phone: typeof metadata["phone"] === "string" ? metadata["phone"] : "",
      notificationOptIn: metadata["notification_opt_in"] === true,
    },
    applications: (applications ?? []).map(toSupportApplication),
    statusRequest: parseSupportStatusRequest(metadata[SUPPORT_STATUS_REQUEST_METADATA_KEY]),
    funding: {
      goal: fundingGoal,
      awarded,
      remaining,
      progress: fundingGoal > 0 ? Math.min(Math.round((awarded / fundingGoal) * 100), 100) : 0,
    },
    bank: {
      institutionName: typeof bank["institutionName"] === "string" ? bank["institutionName"] : "",
      accountType: typeof bank["accountType"] === "string" ? bank["accountType"] : "",
      mask: typeof bank["mask"] === "string" ? bank["mask"] : "",
      routingLast4: typeof bank["routingLast4"] === "string" ? bank["routingLast4"] : "",
      connected: bank["connected"] === true,
      deposits,
    },
  };
}

/** A best-effort trail for the owner; a metadata write must not block support. */
export async function markSupportAccess(
  admin: SupportAdminClient,
  ownerId: string,
  supportEmail: string,
) {
  try {
    // Send only the trail fields. Supabase merges user metadata, so this cannot
    // restore a grant the owner revoked between our read and this update.
    await admin.auth.admin.updateUserById(ownerId, {
      user_metadata: {
        [SUPPORT_LAST_ACCESS_METADATA_KEY]: new Date().toISOString(),
        support_last_access_by: supportEmail,
      },
    });
  } catch {
    // The support session remains usable even if the audit timestamp cannot be saved.
  }
}
