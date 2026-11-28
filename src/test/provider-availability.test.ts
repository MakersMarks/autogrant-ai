import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isProviderEnabled } from "@/lib/auth/provider-availability";

const settings = (google: boolean) => ({
  ok: true,
  json: async () => ({ external: { google, email: true } }),
});

describe("Supabase provider availability", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("reports Google as enabled when the project says so", async () => {
    const fetchMock = vi.fn().mockResolvedValue(settings(true));
    vi.stubGlobal("fetch", fetchMock);

    await expect(isProviderEnabled("google")).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledWith("https://project.supabase.co/auth/v1/settings", {
      headers: { apikey: "sb_publishable_test" },
    });
  });

  it("reports Google as disabled, so the app can explain instead of redirecting", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(settings(false)));

    await expect(isProviderEnabled("google")).resolves.toBe(false);
  });

  it("fails closed when the settings request errors", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));

    await expect(isProviderEnabled("google")).resolves.toBe(false);
  });

  it("fails closed when the project is not configured", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "");
    vi.stubGlobal("fetch", vi.fn());

    await expect(isProviderEnabled("google")).resolves.toBe(false);
  });
});
