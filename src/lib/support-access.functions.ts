import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  canRequestSupportStatus,
  normalizeSupportEmail,
  SUPPORT_REQUESTABLE_STATUSES,
  SUPPORT_STATUS_REQUEST_METADATA_KEY,
  supportProfilePatch,
} from "./support-access";
import {
  loadSupportAccount,
  markSupportAccess,
  requireSupportGrant,
  type SupportAdminClient,
} from "./support-access.server";
import type { TablesUpdate } from "@/integrations/supabase/types";

const ownerEmailSchema = z
  .string()
  .trim()
  .email("Enter the email the client uses to sign in.")
  .max(254)
  .transform(normalizeSupportEmail);

const profileInputSchema = z.object({
  project_name: z.string().max(160).optional(),
  entity_type: z.string().max(160).optional(),
  lifecycle_stage: z.string().max(160).optional(),
  industry: z.string().max(200).optional(),
  sector_code: z.string().max(20).optional(),
  location: z.string().max(500).optional(),
  funding_goal: z.string().max(100).optional(),
  funding_purpose: z.string().max(5000).optional(),
  email: z.union([z.literal(""), z.string().trim().email().max(254)]).optional(),
  autopilot: z.boolean().optional(),
  onboarded: z.boolean().optional(),
});

async function getAdmin(): Promise<SupportAdminClient> {
  if (!process.env["SUPABASE_URL"] || !process.env["SUPABASE_SERVICE_ROLE_KEY"]) {
    throw new Error(
      "Support access is not configured on this deployment. The server needs its Supabase service role key.",
    );
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

export const supportAccessReadiness = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    try {
      const admin = await getAdmin();
      const { error } = await admin.from("profiles").select("id").limit(1);
      if (error) {
        return { ready: false as const, reason: "The support service cannot reach account data." };
      }
      return { ready: true as const };
    } catch {
      return {
        ready: false as const,
        reason: "Support access needs the server's Supabase service role key on this deployment.",
      };
    }
  });

export const openSupportAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ ownerEmail: ownerEmailSchema }).parse(input))
  .handler(async ({ data, context }) => {
    const admin = await getAdmin();
    const grant = await requireSupportGrant(admin, context.userId, data.ownerEmail);
    const account = await loadSupportAccount(admin, grant.ownerId, grant.ownerEmail);
    await markSupportAccess(admin, grant.ownerId, data.ownerEmail);
    return account;
  });

export const updateSupportProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        ownerEmail: ownerEmailSchema,
        profile: profileInputSchema,
        accountName: z.string().trim().max(120).optional(),
        accountPhone: z.string().trim().max(40).optional(),
        notificationOptIn: z.boolean().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const admin = await getAdmin();
    const grant = await requireSupportGrant(admin, context.userId, data.ownerEmail);

    const patch = supportProfilePatch(data.profile);
    const profileChanged =
      Object.keys(patch).length > 0 ||
      data.profile.autopilot !== undefined ||
      data.profile.onboarded !== undefined;

    if (profileChanged) {
      const profileUpdate: TablesUpdate<"profiles"> = {
        ...patch,
        ...(patch.email === "" ? { email: null } : {}),
        ...(data.profile.autopilot !== undefined ? { autopilot: data.profile.autopilot } : {}),
        ...(data.profile.onboarded !== undefined ? { onboarded: data.profile.onboarded } : {}),
        updated_at: new Date().toISOString(),
      };
      const { error } = await admin.from("profiles").upsert(
        {
          id: grant.ownerId,
          ...profileUpdate,
        },
        { onConflict: "id" },
      );
      if (error) throw new Error(`Profile could not be saved: ${error.message}`);
    }

    if (
      data.accountName !== undefined ||
      data.accountPhone !== undefined ||
      data.notificationOptIn !== undefined
    ) {
      const metadata: Record<string, unknown> = {};
      if (data.accountName !== undefined) metadata["name"] = data.accountName.trim();
      if (data.accountPhone !== undefined) metadata["phone"] = data.accountPhone.trim();
      if (data.notificationOptIn !== undefined) {
        metadata["notification_opt_in"] = data.notificationOptIn;
      }
      const { error: metadataError } = await admin.auth.admin.updateUserById(grant.ownerId, {
        user_metadata: metadata,
      });
      if (metadataError) {
        throw new Error(`Contact details could not be saved: ${metadataError.message}`);
      }
    }

    return loadSupportAccount(admin, grant.ownerId, grant.ownerEmail);
  });

export const updateSupportApplication = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        ownerEmail: ownerEmailSchema,
        applicationId: z.string().uuid(),
        narrative: z.string().max(50000),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const admin = await getAdmin();
    const grant = await requireSupportGrant(admin, context.userId, data.ownerEmail);

    const { data: existing, error: existingError } = await admin
      .from("applications")
      .select("id")
      .eq("id", data.applicationId)
      .eq("user_id", grant.ownerId)
      .maybeSingle();
    if (existingError) throw new Error("Could not load that application.");
    if (!existing) throw new Error("That application is not part of this client account.");

    // Support can correct narrative text, but status and submission receipts
    // stay under the applicant's audited workflow. Writing a bare status here
    // would drop a stored `submitted::confirmation` value and bypass the
    // applicant's attestations.
    const { error } = await admin
      .from("applications")
      .update({ narrative: data.narrative })
      .eq("id", data.applicationId)
      .eq("user_id", grant.ownerId);
    if (error) throw new Error(`Application narrative could not be saved: ${error.message}`);

    return loadSupportAccount(admin, grant.ownerId, grant.ownerEmail);
  });

export const requestSupportApplicationStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        ownerEmail: ownerEmailSchema,
        applicationId: z.string().uuid(),
        nextStatus: z.enum(SUPPORT_REQUESTABLE_STATUSES),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const admin = await getAdmin();
    const grant = await requireSupportGrant(admin, context.userId, data.ownerEmail);
    const { data: application, error } = await admin
      .from("applications")
      .select("id, name, status")
      .eq("id", data.applicationId)
      .eq("user_id", grant.ownerId)
      .maybeSingle();
    if (error) throw new Error("Could not load that application.");
    if (!application) throw new Error("That application is not part of this client account.");
    if (!canRequestSupportStatus(application.status, data.nextStatus)) {
      throw new Error(
        "The applicant must make this status change themselves. Support can request only post-submission review or decision changes.",
      );
    }

    const { error: metadataError } = await admin.auth.admin.updateUserById(grant.ownerId, {
      user_metadata: {
        [SUPPORT_STATUS_REQUEST_METADATA_KEY]: {
          applicationId: application.id,
          applicationName: application.name,
          nextStatus: data.nextStatus,
          requestedBy: grant.supportEmail,
          requestedAt: new Date().toISOString(),
        },
      },
    });
    if (metadataError) {
      throw new Error(`The status request could not be sent: ${metadataError.message}`);
    }

    return loadSupportAccount(admin, grant.ownerId, grant.ownerEmail);
  });

export const createSupportApplication = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        ownerEmail: ownerEmailSchema,
        name: z.string().trim().min(1).max(300),
        funder: z.string().trim().max(300),
        amount: z.string().trim().max(100),
        narrative: z.string().max(50000),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const admin = await getAdmin();
    const grant = await requireSupportGrant(admin, context.userId, data.ownerEmail);

    const { error } = await admin.from("applications").insert({
      user_id: grant.ownerId,
      grant_id: `support-${crypto.randomUUID()}`,
      name: data.name,
      funder: data.funder,
      amount: data.amount,
      narrative: data.narrative,
      status: "draft",
    });
    if (error) throw new Error(`Tracker draft could not be added: ${error.message}`);

    return loadSupportAccount(admin, grant.ownerId, grant.ownerEmail);
  });

export const deleteSupportApplication = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        ownerEmail: ownerEmailSchema,
        applicationId: z.string().uuid(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const admin = await getAdmin();
    const grant = await requireSupportGrant(admin, context.userId, data.ownerEmail);

    const { data: deleted, error } = await admin
      .from("applications")
      .delete()
      .eq("id", data.applicationId)
      .eq("user_id", grant.ownerId)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(`Tracker draft could not be removed: ${error.message}`);
    if (!deleted) throw new Error("That application is not part of this client account.");

    return loadSupportAccount(admin, grant.ownerId, grant.ownerEmail);
  });
