import { beforeEach, describe, expect, it, vi } from "vitest";

const { getProviderAvailability, signInWithSupabaseOAuth } = vi.hoisted(() => ({
  getProviderAvailability: vi.fn(),
  signInWithSupabaseOAuth: vi.fn(),
}));

vi.mock("@/lib/auth/provider-availability", () => ({ getProviderAvailability }));
vi.mock("@/lib/auth/supabase-oauth", () => ({ signInWithSupabaseOAuth }));

import { startGoogleSignIn } from "@/lib/auth/google-signin";

describe("startGoogleSignIn", () => {
  beforeEach(() => {
    getProviderAvailability.mockReset();
    signInWithSupabaseOAuth.mockReset();
  });

  it("redirects through Supabase when the provider is enabled", async () => {
    getProviderAvailability.mockResolvedValue("enabled");
    signInWithSupabaseOAuth.mockResolvedValue(null);

    await expect(startGoogleSignIn("http://localhost:3000")).resolves.toBe("redirected");
    expect(signInWithSupabaseOAuth).toHaveBeenCalledWith("google", "http://localhost:3000");
  });

  it("does not redirect when the provider is disabled", async () => {
    getProviderAvailability.mockResolvedValue("disabled");

    await expect(startGoogleSignIn("http://localhost:3000")).resolves.toBe("disabled");
    expect(signInWithSupabaseOAuth).not.toHaveBeenCalled();
  });

  it("separates an unreachable project from a disabled provider", async () => {
    getProviderAvailability.mockResolvedValue("unknown");

    await expect(startGoogleSignIn("http://localhost:3000")).resolves.toBe("unreachable");
    expect(signInWithSupabaseOAuth).not.toHaveBeenCalled();
  });

  it("reports a failed OAuth start", async () => {
    getProviderAvailability.mockResolvedValue("enabled");
    signInWithSupabaseOAuth.mockResolvedValue(new Error("network down"));

    await expect(startGoogleSignIn("http://localhost:3000")).resolves.toBe("error");
  });

  it("never throws, so the button can always be re-enabled", async () => {
    getProviderAvailability.mockRejectedValue(new Error("unexpected"));

    await expect(startGoogleSignIn("http://localhost:3000")).resolves.toBe("error");
  });
});
