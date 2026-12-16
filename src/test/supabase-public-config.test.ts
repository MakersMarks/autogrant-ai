import { describe, expect, it } from "vitest";
import { publicSupabaseDefines } from "../../build/supabase-public-config";

describe("public Supabase build configuration", () => {
  it("connects to the current project even without an env file", () => {
    const values = publicSupabaseDefines({});
    expect(JSON.parse(values["import.meta.env.VITE_SUPABASE_URL"])).toBe(
      "https://amcuaoihfwtffvyjrbuu.supabase.co",
    );
    expect(JSON.parse(values["import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY"])).toMatch(
      /^sb_publishable_/,
    );
    expect(JSON.parse(values["import.meta.env.VITE_SUPABASE_PROJECT_ID"])).toBe(
      "amcuaoihfwtffvyjrbuu",
    );
    expect(Object.keys(values)).toHaveLength(3);
  });

  it("preserves explicitly configured Cloudflare public values", () => {
    const values = publicSupabaseDefines({
      VITE_SUPABASE_URL: "https://other.supabase.co",
      VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_override",
    });
    expect(JSON.parse(values["import.meta.env.VITE_SUPABASE_URL"])).toBe(
      "https://other.supabase.co",
    );
    expect(JSON.parse(values["import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY"])).toBe(
      "sb_publishable_test_override",
    );
  });

  it("does not mix a different project's URL or key with a fallback", () => {
    expect(() => publicSupabaseDefines({ VITE_SUPABASE_URL: "https://other.supabase.co" })).toThrow(
      "Set both",
    );
    expect(() =>
      publicSupabaseDefines({ VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_override" }),
    ).toThrow("Set both");
  });

  it("never defines server-only credentials for the browser", () => {
    expect(
      Object.keys(publicSupabaseDefines({ SUPABASE_SERVICE_ROLE_KEY: "test-private-value" })),
    ).toEqual([
      "import.meta.env.VITE_SUPABASE_URL",
      "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY",
      "import.meta.env.VITE_SUPABASE_PROJECT_ID",
    ]);
  });
});
