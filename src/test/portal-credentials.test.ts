import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  metadata: {} as Record<string, unknown>,
  users: [] as Array<{ id: string; email?: string; user_metadata?: Record<string, unknown> }>,
}));

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    auth: {
      admin: {
        getUserById: vi.fn(async (id: string) => ({
          data: {
            user: {
              id,
              email: "magoneesupport@gmail.com",
              user_metadata: structuredClone(state.metadata),
            },
          },
          error: null,
        })),
        updateUserById: vi.fn(
          async (_id: string, input: { user_metadata: Record<string, unknown> }) => {
            state.metadata = structuredClone(input.user_metadata);
            return { error: null };
          },
        ),
        listUsers: vi.fn(async ({ page }: { page: number; perPage: number }) => ({
          data: { users: page === 1 ? structuredClone(state.users) : [] },
          error: null,
        })),
      },
    },
  },
}));

import { portalScanStartUrl } from "@/lib/grants/portal-browser";
import {
  claimPortalLogin,
  findDuePortalScanConnectionForOwners,
  listPortalLoginSummaries,
  recordPortalScanOutcome,
  savePortalLogin,
  setPortalScanCadence,
} from "@/lib/grants/portal-credentials.server";

const USER = "user-1";
const LOGIN = "https://portal.example.com/login";
const OLD_LIST = "https://portal.example.com/grants";
const NEW_LIST = "https://portal.example.com/opportunities";

function syncOwnerUser() {
  state.users = [
    {
      id: USER,
      email: "magoneesupport@gmail.com",
      user_metadata: structuredClone(state.metadata),
    },
  ];
}

describe("saved portal login records", () => {
  beforeEach(() => {
    // Use a deterministic test-only AES key; CI must not need production secrets.
    vi.stubEnv("PORTAL_CREDENTIALS_KEY", "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=");
    state.metadata = {};
    state.users = [];
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("saves the newest grant list link, encrypts the password and keeps it after a new save", async () => {
    const saved = await savePortalLogin(USER, {
      loginUrl: LOGIN,
      scanUrl: OLD_LIST,
      username: "magoneesupport@gmail.com",
      password: "secret-password",
    });
    expect(saved.scanUrl).toBe(OLD_LIST);
    expect(JSON.stringify(state.metadata)).not.toContain("secret-password");

    const updated = await setPortalScanCadence(USER, saved.id, "weekly", { scanUrl: NEW_LIST });
    expect(updated).toMatchObject({ scanUrl: NEW_LIST, scanCadence: "weekly" });
    expect(updated.scanNextAt).toBeDefined();

    const resaved = await savePortalLogin(USER, {
      loginUrl: LOGIN,
      username: "magoneesupport@gmail.com",
      password: "new-secret-password",
    });
    expect(resaved.id).toBe(saved.id);
    expect(resaved.scanUrl).toBe(NEW_LIST);
    expect(resaved.scanCadence).toBe("weekly");

    const secret = await claimPortalLogin(USER, saved.id);
    expect(secret.scanUrl).toBe(NEW_LIST);
    expect(secret.password).toBe("new-secret-password");
    expect(portalScanStartUrl(OLD_LIST, NEW_LIST)).toBe(OLD_LIST);
  });

  it("rejects an application form link on another website when saving", async () => {
    await expect(
      savePortalLogin(USER, {
        loginUrl: LOGIN,
        applicationUrl: "https://other.example.net/apply",
        username: "owner",
        password: "secret",
      }),
    ).rejects.toThrow(/same website/iu);
    expect(state.metadata).toEqual({});
  });

  it("clears a grant list link and rejects a link from another website", async () => {
    const saved = await savePortalLogin(USER, {
      loginUrl: LOGIN,
      scanUrl: OLD_LIST,
      username: "owner",
      password: "secret",
    });
    await expect(
      setPortalScanCadence(USER, saved.id, "weekly", {
        scanUrl: "https://other.example.net/grants",
      }),
    ).rejects.toThrow(/same website/iu);
    const summaries = await listPortalLoginSummaries(USER);
    expect(summaries[0]?.scanUrl).toBe(OLD_LIST);
    expect(summaries[0]?.scanCadence).toBe("off");

    const cleared = await setPortalScanCadence(USER, saved.id, "off", { scanUrl: "" });
    expect(cleared.scanUrl).toBeUndefined();
    expect(cleared.scanCadence).toBe("off");
  });

  it("saves an unread page queue and resumes it on the next scan of the same list", async () => {
    const saved = await savePortalLogin(USER, {
      loginUrl: LOGIN,
      scanUrl: OLD_LIST,
      username: "owner",
      password: "secret",
    });
    await setPortalScanCadence(USER, saved.id, "weekly");
    const at = "2026-12-01T10:00:00.000Z";
    const resume = {
      queue: [{ url: `${OLD_LIST}/next`, from: "", application: false }],
      visited: [OLD_LIST],
    };
    await recordPortalScanOutcome(USER, saved.id, {
      status: "ok",
      message: "Some pages remain.",
      saved: 0,
      at,
      resume,
    });
    syncOwnerUser();
    expect(
      await findDuePortalScanConnectionForOwners(new Date("2026-12-01T10:05:00.000Z")),
    ).toMatchObject({
      userId: USER,
      id: saved.id,
    });
    const secret = await claimPortalLogin(USER, saved.id);
    expect(secret.scanResume).toEqual(resume);
    expect((await listPortalLoginSummaries(USER))[0]?.scanHasResume).toBe(true);
    await setPortalScanCadence(USER, saved.id, "weekly");
    expect((await listPortalLoginSummaries(USER))[0]?.scanHasResume).toBe(true);
    await setPortalScanCadence(USER, saved.id, "weekly", { scanUrl: NEW_LIST });
    expect((await listPortalLoginSummaries(USER))[0]?.scanHasResume).toBeUndefined();
    await recordPortalScanOutcome(USER, saved.id, {
      status: "ok",
      message: "Finished.",
      saved: 0,
      at: "2026-12-01T11:00:00.000Z",
      resume: null,
    });
    expect((await listPortalLoginSummaries(USER))[0]?.scanHasResume).toBeUndefined();
  });

  it("retries a temporary error in one hour and waits the full interval after a CAPTCHA", async () => {
    const saved = await savePortalLogin(USER, {
      loginUrl: LOGIN,
      username: "owner",
      password: "secret",
    });
    await setPortalScanCadence(USER, saved.id, "weekly");
    const at = "2026-12-01T10:00:00.000Z";

    await recordPortalScanOutcome(USER, saved.id, {
      status: "error",
      message: "The browser reader is busy right now.",
      saved: 0,
      at,
    });
    syncOwnerUser();
    expect(
      await findDuePortalScanConnectionForOwners(new Date("2026-12-01T10:30:00.000Z")),
    ).toBeNull();
    expect(
      await findDuePortalScanConnectionForOwners(new Date("2026-12-01T11:01:00.000Z")),
    ).toMatchObject({
      userId: USER,
      id: saved.id,
      scanCadence: "weekly",
    });

    await recordPortalScanOutcome(USER, saved.id, {
      status: "needs_user",
      message: "This portal asks for a verification code.",
      saved: 0,
      at,
    });
    syncOwnerUser();
    expect(
      await findDuePortalScanConnectionForOwners(new Date("2026-12-01T11:01:00.000Z")),
    ).toBeNull();
    expect(
      await findDuePortalScanConnectionForOwners(new Date("2026-12-08T10:00:00.000Z")),
    ).toMatchObject({
      userId: USER,
      id: saved.id,
      scanCadence: "weekly",
    });
  });
});
