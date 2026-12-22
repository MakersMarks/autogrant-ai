import { describe, expect, it } from "vitest";
import {
  buildPortalBrowserScript,
  maskPortalUsername,
  parsePortalBrowserResult,
  parsePortalConnectionRecords,
  portalBrowserSourceNote,
  portalHost,
  portalHttpsUrl,
  portalSiteMatches,
  PORTAL_CONNECTIONS_METADATA_KEY,
} from "@/lib/grants/portal-browser";
import { PAGE_SNAPSHOT_MARKER, parsePageSnapshot } from "@/lib/grants/page-snapshot";

const LOGIN = "https://portal.example.com/login";
const APPLY = "https://portal.example.com/apply/123";

describe("portal login helpers", () => {
  it("accepts only public https portal links", () => {
    expect(portalHttpsUrl(LOGIN).toString()).toBe(LOGIN);
    expect(portalHttpsUrl(`${APPLY}#step-2`).toString()).toBe(APPLY);
    for (const bad of [
      "http://portal.example.com/login",
      "https://localhost/login",
      "https://127.0.0.1/login",
      "https://10.0.0.4/login",
      "https://user:pass@portal.example.com/login",
      "not a link",
    ]) {
      expect(() => portalHttpsUrl(bad), bad).toThrow();
    }
  });

  it("matches subdomains on the same site and rejects unrelated hosts", () => {
    expect(portalSiteMatches("https://boost.shophand.com/apply", "https://shophand.com/login")).toBe(
      true,
    );
    expect(portalSiteMatches("https://accounts.younoodle.com/login", "https://younoodle.com/apply")).toBe(
      true,
    );
    expect(portalSiteMatches("https://portal.example.com/login", "https://evil.example.net/login")).toBe(
      false,
    );
    expect(portalHost("https://www.portal.example.com/apply")).toBe("portal.example.com");
  });

  it("masks the saved username and keeps only valid metadata rows", () => {
    expect(maskPortalUsername("jeremiah@example.com")).toBe("je…@example.com");
    expect(maskPortalUsername("founder")).toBe("f…r");
    const records = parsePortalConnectionRecords([
      {
        id: "one",
        loginUrl: LOGIN,
        applicationUrl: APPLY,
        usernameHint: "je…@example.com",
        credential: "cipher",
        updatedAt: "2026-12-21T00:00:00.000Z",
      },
      { id: "bad", loginUrl: "javascript:alert(1)", credential: "x" },
      { id: "missing-credential", loginUrl: LOGIN },
      null,
    ]);
    expect(records).toHaveLength(1);
    expect(records[0]?.loginUrl).toBe(LOGIN);
    expect(PORTAL_CONNECTIONS_METADATA_KEY).toBe("portal_connections_v1");
  });
});

describe("portal browser script", () => {
  it("is a valid function expression that carries the saved links and escapes markup", () => {
    const script = buildPortalBrowserScript({
      loginUrl: LOGIN,
      applicationUrl: APPLY,
      username: "founder@example.com",
      password: "p<ss>word\"'\n",
    });
    expect(() => new Function(`return (${script});`)).not.toThrow();
    expect(script.startsWith("async ({ page }) =>")).toBe(true);
    expect(script).toContain(APPLY);
    expect(script).not.toContain("p<ss>");
    expect(script).toContain("p\\u003css");
    expect(script).not.toMatch(/solveCaptchas|2captcha|anticaptcha/iu);
    expect(script).toContain("marketingWords");
    expect(script).toContain("newsletter|subscribe");
    expect(script).toContain('[role="switch"]');
    expect(script).not.toMatch(/click\([^)]*subscribe/iu);
  });

  it("refuses an application form link on another website", () => {
    expect(() =>
      buildPortalBrowserScript({
        loginUrl: LOGIN,
        applicationUrl: "https://other.example.net/apply",
        username: "founder",
        password: "secret",
      }),
    ).toThrow(/same website/iu);
  });

  it("stops for a CAPTCHA or a one-time code instead of trying to get past it", async () => {
    const captchaRun = await runScriptWithFakePage(
      buildPortalBrowserScript({
        loginUrl: LOGIN,
        applicationUrl: APPLY,
        username: "founder",
        password: "secret",
      }),
      [
        {
          url: LOGIN,
          title: "Sign in",
          hasPassword: true,
          hasCaptcha: true,
          hasMfa: false,
          text: "complete the captcha",
        },
      ],
    );
    expect(captchaRun.calls).toBe(1);
    expect(captchaRun.result).toMatchObject({ status: "needs_user" });
    expect(captchaRun.result["message"]).toMatch(/CAPTCHA/iu);

    const mfaRun = await runScriptWithFakePage(
      buildPortalBrowserScript({
        loginUrl: LOGIN,
        applicationUrl: APPLY,
        username: "founder",
        password: "secret",
      }),
      [
        {
          url: LOGIN,
          title: "Sign in",
          hasPassword: true,
          hasCaptcha: false,
          hasMfa: false,
          text: "sign in",
        },
        { ok: true },
        { url: LOGIN, title: "Verify", hasPassword: false, hasCaptcha: false, hasMfa: true, text: "verification code" },
      ],
    );
    expect(mfaRun.result).toMatchObject({ status: "needs_user" });
    expect(mfaRun.result["message"]).toMatch(/verification code/iu);
  });

  it("signs in once and returns a page snapshot the server can parse", async () => {
    const snapshot = {
      url: APPLY,
      title: "Growth Grant Application",
      text: "Tell us about your business. (250 words)",
      fields: [{ label: "Tell us about your business.", help: "", required: true, maxLength: 0 }],
    };
    const run = await runScriptWithFakePage(
      buildPortalBrowserScript({
        loginUrl: LOGIN,
        applicationUrl: APPLY,
        username: "founder",
        password: "secret",
      }),
      [
        { url: LOGIN, title: "Sign in", hasPassword: true, hasCaptcha: false, hasMfa: false, text: "sign in" },
        { ok: true, typed: ["founder", "secret"] },
        { url: "https://portal.example.com/dashboard", title: "Dashboard", hasPassword: false, hasCaptcha: false, hasMfa: false, text: "welcome" },
        { url: APPLY, title: "Growth Grant Application", hasPassword: false, hasCaptcha: false, hasMfa: false, text: "application" },
        snapshot,
      ],
    );
    expect(run.result).toMatchObject({ status: "ok" });
    const parsed = parsePageSnapshot(`${PAGE_SNAPSHOT_MARKER}\n${JSON.stringify(run.result["snapshot"])}`);
    expect(parsed?.url).toBe(APPLY);
    expect(run.navigations).toContain(APPLY);
  });

  it("parses only recognized browser replies", () => {
    const snapshot = {
      url: APPLY,
      title: "Application",
      text: "Describe your project. (100 words)",
      fields: [],
    };
    const parsed = parsePortalBrowserResult({
      status: "ok",
      message: "Read",
      snapshot,
    });
    expect(parsed?.status).toBe("ok");
    if (parsed?.status === "ok") {
      expect(parsed.snapshot.url).toBe(APPLY);
      expect(portalBrowserSourceNote(parsed.snapshot)).toMatch(/saved portal login/iu);
    }
    expect(parsePortalBrowserResult({ status: "ok", snapshot: { url: "javascript:alert(1)" } })).toBeNull();
    expect(parsePortalBrowserResult({ status: "other" })).toBeNull();
    expect(parsePortalBrowserResult({ status: "needs_user", message: "Sign in yourself." })).toMatchObject({
      status: "needs_user",
      message: "Sign in yourself.",
    });
  });
});

type FakeState = {
  url: string;
  title: string;
  hasPassword: boolean;
  hasCaptcha: boolean;
  hasMfa: boolean;
  text: string;
};

async function runScriptWithFakePage(
  script: string,
  replies: unknown[],
): Promise<{ result: Record<string, unknown>; calls: number; navigations: string[] }> {
  const navigations: string[] = [];
  let queue = replies.slice();
  let url = LOGIN;
  const page = {
    url: () => url,
    goto: async (next: string) => {
      navigations.push(next);
      url = next;
      return null;
    },
    waitForNavigation: async () => null,
    waitForLoadState: async () => null,
    evaluate: async (fn: (arg?: unknown) => unknown, arg?: unknown) => {
      const next = queue.shift();
      if (typeof fn === "function" && fn.length > 0 && arg && typeof arg === "object") {
        // The credential fill step is the only evaluate call that receives an argument.
        if (next && typeof next === "object" && "ok" in (next as Record<string, unknown>)) {
          return next;
        }
        return { ok: true };
      }
      if (next && typeof next === "object" && "status" in (next as Record<string, unknown>)) {
        return next;
      }
      if (next && typeof next === "object") {
        const state = next as Record<string, unknown>;
        if ("url" in state && "hasPassword" in state) return state;
        if ("fields" in state) return state;
      }
      return next;
    },
  };
  const runner = new Function(`return (${script});`)() as (args: { page: typeof page }) => Promise<Record<string, unknown>>;
  const result = await runner({ page });
  return { result, calls: replies.length - queue.length, navigations };
}
