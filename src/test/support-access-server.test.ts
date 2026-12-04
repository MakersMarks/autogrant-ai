import { describe, expect, it, vi } from "vitest";
import {
  findSupportOwnerId,
  loadSupportAccount,
  markSupportAccess,
  requireSupportGrant,
  saveSupportDraft,
  type SupportAdminClient,
} from "@/lib/support-access.server";
import { SUPPORT_ACCESS_DENIED_MESSAGE } from "@/lib/support-access";

function query(result: unknown) {
  const builder: Record<string, unknown> = {};
  for (const method of ["select", "eq", "ilike", "limit", "order", "insert", "upsert"]) {
    builder[method] = vi.fn(() => builder);
  }
  builder["maybeSingle"] = vi.fn(async () => result);
  builder["then"] = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve);
  return builder;
}

function makeAdmin(input: {
  profile?: Record<string, unknown> | null;
  applications?: Record<string, unknown>[];
  ownerMetadata?: Record<string, unknown>;
  supportEmail?: string;
  supportConfirmed?: boolean;
  authUsers?: { id: string; email: string }[];
}) {
  const profile = input.profile === undefined ? { id: "owner-id" } : input.profile;
  const applications = input.applications ?? [];
  const ownerMetadata = input.ownerMetadata ?? {
    support_email: "help@example.com",
  };
  const supportUser = {
    id: "support-id",
    email: input.supportEmail ?? "help@example.com",
    email_confirmed_at: input.supportConfirmed === false ? null : "2026-01-01T00:00:00.000Z",
  };
  const ownerUser = {
    id: "owner-id",
    email: "client@example.com",
    user_metadata: ownerMetadata,
  };
  const authUsers = input.authUsers ?? [ownerUser];

  const from = vi.fn((table: string) => {
    if (table === "profiles") return query({ data: profile, error: null });
    if (table === "applications") return query({ data: applications, error: null });
    throw new Error(`Unexpected table: ${table}`);
  });
  const getUserById = vi.fn(async (id: string) => {
    if (id === "support-id") return { data: { user: supportUser }, error: null };
    return { data: { user: ownerUser }, error: null };
  });
  const admin = {
    from,
    auth: {
      admin: {
        getUserById,
        listUsers: vi.fn(async () => ({ data: { users: authUsers }, error: null })),
        updateUserById: vi.fn(async () => ({ data: { user: ownerUser }, error: null })),
      },
    },
  };
  return admin as unknown as SupportAdminClient & {
    from: typeof from;
    auth: {
      admin: {
        updateUserById: ReturnType<typeof vi.fn>;
      };
    };
  };
}

function makeDraftAdmin(input: {
  existingOnFirst?: boolean;
  existingOnRetry?: boolean;
  insertError?: string | null;
}) {
  let lookups = 0;
  const builder = {
    select: vi.fn(() => builder),
    eq: vi.fn(() => builder),
    maybeSingle: vi.fn(async () => {
      lookups += 1;
      const exists = lookups === 1 ? input.existingOnFirst : input.existingOnRetry;
      return { data: exists ? { id: "draft-id" } : null, error: null };
    }),
    insert: vi.fn(async () => ({ error: input.insertError ?? null })),
  };
  return { from: vi.fn(() => builder), builder } as unknown as SupportAdminClient & {
    from: ReturnType<typeof vi.fn>;
    builder: typeof builder;
  };
}

describe("support draft idempotency", () => {
  const draft = {
    requestId: "11111111-1111-4111-8111-111111111111",
    name: "Draft grant",
    funder: "Funder",
    amount: "$1,000",
    narrative: "Narrative",
  };

  it("does not insert when the request id already exists", async () => {
    const admin = makeDraftAdmin({ existingOnFirst: true });
    await saveSupportDraft(admin, "owner-id", draft);
    expect(admin.builder.insert).not.toHaveBeenCalled();
  });

  it("inserts once with the request id as the row id", async () => {
    const admin = makeDraftAdmin({});
    await saveSupportDraft(admin, "owner-id", draft);
    expect(admin.builder.insert).toHaveBeenCalledWith(
      expect.objectContaining({ id: draft.requestId, grant_id: `support-${draft.requestId}` }),
    );
  });

  it("treats a primary-key collision as an idempotent retry", async () => {
    const admin = makeDraftAdmin({
      insertError: "duplicate key value violates unique constraint",
      existingOnRetry: true,
    });
    await expect(saveSupportDraft(admin, "owner-id", draft)).resolves.toBeUndefined();
  });

  it("reports a real insert failure", async () => {
    const admin = makeDraftAdmin({ insertError: "database unavailable" });
    await expect(saveSupportDraft(admin, "owner-id", draft)).rejects.toThrow(
      "Application tracker draft could not be added",
    );
  });
});

describe("support access server boundary", () => {
  it("resolves the owner by sign-in email, never by the profile notification email", async () => {
    const admin = makeAdmin({});
    await expect(findSupportOwnerId(admin, "client@example.com")).resolves.toBe("owner-id");
    await expect(findSupportOwnerId(admin, "notifications@example.com")).resolves.toBeNull();
    expect(admin.from).not.toHaveBeenCalled();
  });

  it("accepts only the exact granted, confirmed support email", async () => {
    const admin = makeAdmin({});
    await expect(
      requireSupportGrant(admin, "support-id", "client@example.com"),
    ).resolves.toMatchObject({
      ownerId: "owner-id",
      ownerEmail: "client@example.com",
      supportEmail: "help@example.com",
    });

    await expect(
      requireSupportGrant(
        makeAdmin({ ownerMetadata: { support_email: "someone@example.com" } }),
        "support-id",
        "client@example.com",
      ),
    ).rejects.toThrow(SUPPORT_ACCESS_DENIED_MESSAGE);

    await expect(
      requireSupportGrant(
        makeAdmin({ ownerMetadata: { support_email: null } }),
        "support-id",
        "client@example.com",
      ),
    ).rejects.toThrow(SUPPORT_ACCESS_DENIED_MESSAGE);

    await expect(
      requireSupportGrant(
        makeAdmin({ supportConfirmed: false }),
        "support-id",
        "client@example.com",
      ),
    ).rejects.toThrow("Confirm your email");
  });

  it("loads only profile, account, and applications, and preserves confirmation", async () => {
    const admin = makeAdmin({
      profile: {
        project_name: "Bright Path",
        entity_type: "LLC",
        lifecycle_stage: "Growing",
        industry: "Food",
        sector_code: "BC",
        location: "Davenport, IA",
        funding_goal: "25000",
        funding_purpose: "Equipment",
        email: "owner@example.com",
        demographics: [],
        autopilot: false,
      },
      applications: [
        {
          id: "application-1",
          name: "Community Grant",
          funder: "Example",
          amount: "$5,000",
          status: "submitted::APP-1",
          created_at: "2026-01-01T00:00:00.000Z",
          narrative: "Saved.",
        },
      ],
      ownerMetadata: {
        support_email: "help@example.com",
        name: "Client Name",
        phone: "555-0100",
        notification_opt_in: true,
      },
    });

    const account = await loadSupportAccount(admin, "owner-id", "client@example.com");
    expect(account.profile.project_name).toBe("Bright Path");
    expect(account.account).toMatchObject({ name: "Client Name", notificationOptIn: true });
    expect(account.applications[0]).toMatchObject({
      status: "submitted",
      confirmation: "APP-1",
    });
    expect(account.statusRequest).toBeNull();

    const tables = admin.from.mock.calls.map(([table]) => table);
    expect(tables).toEqual(["profiles", "applications"]);
    expect(tables).not.toContain("vault_documents");
  });

  it("returns an empty profile instead of blocking an account before onboarding", async () => {
    const admin = makeAdmin({ profile: null });
    const account = await loadSupportAccount(admin, "owner-id", "client@example.com");
    expect(account.profile.project_name).toBe("");
    expect(account.applications).toEqual([]);
  });

  it("records a best-effort access trail without rewriting the grant", async () => {
    const admin = makeAdmin({});
    await markSupportAccess(admin, "owner-id", "help@example.com");
    expect(admin.auth.admin.updateUserById).toHaveBeenCalledWith("owner-id", {
      user_metadata: {
        support_last_access_at: expect.any(String),
        support_last_access_by: "help@example.com",
      },
    });
    const update = admin.auth.admin.updateUserById.mock.calls[0]?.[1] as {
      user_metadata: Record<string, unknown>;
    };
    expect(update.user_metadata).not.toHaveProperty("support_email");
  });
});
