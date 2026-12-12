import { beforeEach, describe, expect, it, vi } from "vitest";

const { signInWithOAuth } = vi.hoisted(() => ({ signInWithOAuth: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { signInWithOAuth } },
}));

import { signInWithSupabaseOAuth } from "@/lib/auth/supabase-oauth";

describe("Supabase-native OAuth", () => {
  beforeEach(() => {
    signInWithOAuth.mockReset();
  });

  it("starts the project's Google flow with the current origin", async () => {
    signInWithOAuth.mockResolvedValue({ data: { provider: "google" }, error: null });

    const error = await signInWithSupabaseOAuth("google", "http://127.0.0.1:8787");

    expect(error).toBeNull();
    expect(signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: {
        redirectTo: "http://127.0.0.1:8787",
        queryParams: { prompt: "select_account" },
      },
    });
  });

  it("surfaces a disabled or misconfigured provider instead of pretending success", async () => {
    const providerError = new Error("Unsupported provider: provider is not enabled");
    signInWithOAuth.mockResolvedValue({ data: {}, error: providerError });

    await expect(signInWithSupabaseOAuth("google", "https://example.test")).resolves.toBe(
      providerError,
    );
  });
});
