import { describe, expect, it, vi } from "vitest";

import {
  applySupabaseBuildEnvFallback,
  installSupabaseBuildEnvFallback,
  type SupabaseBuildEnv,
} from "@/lib/supabase-build-env.server";

const buildEnv: SupabaseBuildEnv = {
  url: "https://build.supabase.co",
  publishableKey: "sb_publishable_build",
};

describe("applySupabaseBuildEnvFallback", () => {
  it("fills both public values when the host configured neither", () => {
    const target: Record<string, string | undefined> = {};

    expect(applySupabaseBuildEnvFallback(target, buildEnv)).toEqual([
      "SUPABASE_URL",
      "SUPABASE_PUBLISHABLE_KEY",
    ]);
    expect(target).toEqual({
      SUPABASE_URL: "https://build.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_build",
    });
  });

  it("keeps both values the host already configured", () => {
    const target: Record<string, string | undefined> = {
      SUPABASE_URL: "https://runtime.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_runtime",
    };

    expect(applySupabaseBuildEnvFallback(target, buildEnv)).toEqual([]);
    expect(target).toEqual({
      SUPABASE_URL: "https://runtime.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_runtime",
    });
  });

  it("leaves a half-configured host alone so the missing-variable error stays accurate", () => {
    const onlyUrl: Record<string, string | undefined> = {
      SUPABASE_URL: "https://runtime.supabase.co",
    };
    const onlyKey: Record<string, string | undefined> = {
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_runtime",
    };

    expect(applySupabaseBuildEnvFallback(onlyUrl, buildEnv)).toEqual([]);
    expect(applySupabaseBuildEnvFallback(onlyKey, buildEnv)).toEqual([]);
    expect(onlyUrl).toEqual({ SUPABASE_URL: "https://runtime.supabase.co" });
    expect(onlyKey).toEqual({ SUPABASE_PUBLISHABLE_KEY: "sb_publishable_runtime" });
  });

  it("does nothing when the build carried no Supabase values", () => {
    const target: Record<string, string | undefined> = {};

    expect(applySupabaseBuildEnvFallback(target, {})).toEqual([]);
    expect(applySupabaseBuildEnvFallback(target, { url: "https://build.supabase.co" })).toEqual([]);
    expect(target).toEqual({});
  });

  it("never touches the private service-role or AI values", () => {
    const target: Record<string, string | undefined> = {
      SUPABASE_SERVICE_ROLE_KEY: "sb_secret_runtime",
      OPENROUTER_API_KEY: "sk-or-runtime",
    };

    applySupabaseBuildEnvFallback(target, buildEnv);

    expect(target).toEqual({
      SUPABASE_URL: "https://build.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_build",
      SUPABASE_SERVICE_ROLE_KEY: "sb_secret_runtime",
      OPENROUTER_API_KEY: "sk-or-runtime",
    });
  });
});

describe("installSupabaseBuildEnvFallback", () => {
  it("returns null instead of throwing when the env object rejects writes", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const frozen = Object.freeze({}) as Record<string, string | undefined>;

    expect(installSupabaseBuildEnvFallback(frozen, buildEnv)).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);

    warn.mockRestore();
  });

  it("applies an explicit build fixture to a writable env object", () => {
    const target: Record<string, string | undefined> = {};

    expect(installSupabaseBuildEnvFallback(target, buildEnv)).toEqual([
      "SUPABASE_URL",
      "SUPABASE_PUBLISHABLE_KEY",
    ]);
    expect(target["SUPABASE_URL"]).toBe("https://build.supabase.co");
  });
});
