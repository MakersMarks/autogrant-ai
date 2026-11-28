import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getProviderAvailability } from "@/lib/auth/provider-availability";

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
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("reports Google as enabled when the project says so", async () => {
    const fetchMock = vi.fn().mockResolvedValue(settings(true));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getProviderAvailability("google")).resolves.toBe("enabled");
    expect(fetchMock).toHaveBeenCalledWith("https://project.supabase.co/auth/v1/settings", {
      headers: { apikey: "sb_publishable_test" },
      signal: expect.any(AbortSignal),
    });
  });

  it("reports Google as disabled, so the app can explain instead of redirecting", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(settings(false)));

    await expect(getProviderAvailability("google")).resolves.toBe("disabled");
  });

  it("never reports a network failure as a disabled provider", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));

    await expect(getProviderAvailability("google")).resolves.toBe("unknown");
  });

  it("stops waiting after five seconds instead of hanging", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            );
          }),
      ),
    );

    const pending = getProviderAvailability("google");
    await vi.advanceTimersByTimeAsync(5000);

    await expect(pending).resolves.toBe("unknown");
  });

  it("reports unknown when the project is not configured", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "");
    vi.stubGlobal("fetch", vi.fn());

    await expect(getProviderAvailability("google")).resolves.toBe("unknown");
  });
});
