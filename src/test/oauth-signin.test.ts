import { beforeEach, describe, expect, it, vi } from "vitest";

const { broker, getProviderAvailability, signInWithSupabaseOAuth } = vi.hoisted(() => ({
  broker: vi.fn(),
  getProviderAvailability: vi.fn(),
  signInWithSupabaseOAuth: vi.fn(),
}));

vi.mock("@/integrations/lovable", () => ({
  lovable: { auth: { signInWithOAuth: broker } },
}));
vi.mock("@/lib/auth/provider-availability", () => ({ getProviderAvailability }));
vi.mock("@/lib/auth/supabase-oauth", () => ({ signInWithSupabaseOAuth }));

import { startOAuthSignIn } from "@/lib/auth/oauth-signin";
import { isLovableHostedOrigin, isLovablePreviewHost } from "@/lib/auth/lovable-host";

describe("startOAuthSignIn", () => {
  beforeEach(() => {
    broker.mockReset();
    getProviderAvailability.mockReset();
    signInWithSupabaseOAuth.mockReset();
  });

  it("uses Lovable's OAuth broker on a Lovable preview host", async () => {
    broker.mockResolvedValue({ tokens: { access_token: "a", refresh_token: "r" }, error: null });

    await expect(
      startOAuthSignIn(
        "google",
        "https://id-preview--abc.lovableproject.com",
        "id-preview--abc.lovableproject.com",
      ),
    ).resolves.toBe("redirected");

    expect(broker).toHaveBeenCalledWith("google", {
      redirect_uri: "https://id-preview--abc.lovableproject.com",
      extraParams: { prompt: "select_account" },
    });
    expect(getProviderAvailability).not.toHaveBeenCalled();
    expect(signInWithSupabaseOAuth).not.toHaveBeenCalled();
  });

  it("reports a broker failure instead of falling through to a preview-blocked redirect", async () => {
    broker.mockResolvedValue({ error: new Error("Popup was blocked") });

    await expect(
      startOAuthSignIn(
        "google",
        "https://id-preview--abc.lovable.app",
        "id-preview--abc.lovable.app",
      ),
    ).resolves.toBe("error");
    expect(signInWithSupabaseOAuth).not.toHaveBeenCalled();
  });

  it("keeps Supabase OAuth on non-Lovable hosts", async () => {
    getProviderAvailability.mockResolvedValue("enabled");
    signInWithSupabaseOAuth.mockResolvedValue(null);

    await expect(startOAuthSignIn("google", "https://example.test", "example.test")).resolves.toBe(
      "redirected",
    );
    expect(broker).not.toHaveBeenCalled();
    expect(signInWithSupabaseOAuth).toHaveBeenCalledWith("google", "https://example.test");
  });

  it("keeps Supabase OAuth on a published Lovable site", async () => {
    getProviderAvailability.mockResolvedValue("enabled");
    signInWithSupabaseOAuth.mockResolvedValue(null);

    await expect(
      startOAuthSignIn("google", "https://myapp.lovable.app", "myapp.lovable.app"),
    ).resolves.toBe("redirected");
    expect(broker).not.toHaveBeenCalled();
    expect(signInWithSupabaseOAuth).toHaveBeenCalledWith("google", "https://myapp.lovable.app");
  });
});

describe("isLovableHostedOrigin", () => {
  it.each([
    "lovable.app",
    "myapp.lovable.app",
    "id-preview--abc.lovableproject.com",
    "project--abc-dev.lovableproject-dev.com",
    "preview-abc.lovable.dev",
  ])("accepts %s", (host) => {
    expect(isLovableHostedOrigin(host)).toBe(true);
  });

  it.each(["localhost", "pv-abc.freebuff.site", "notlovable.app", "lovable.app.example.com"])(
    "rejects %s",
    (host) => {
      expect(isLovableHostedOrigin(host)).toBe(false);
    },
  );
});

describe("isLovablePreviewHost", () => {
  it.each([
    "id-preview--abc.lovable.app",
    "project--abc.lovable.app",
    "id-preview--abc.lovableproject.com",
    "preview-abc.lovable.dev",
    "abc12345-1234-4234-8234-123456789abc.lovable.app",
  ])("accepts preview host %s", (host) => {
    expect(isLovablePreviewHost(host)).toBe(true);
  });

  it.each(["myapp.lovable.app", "example.test", "notlovable.app"])(
    "rejects non-preview host %s",
    (host) => {
      expect(isLovablePreviewHost(host)).toBe(false);
    },
  );
});
