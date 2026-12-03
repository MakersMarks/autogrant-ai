import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_COPILOT_MODEL,
  DEFAULT_DRAFT_MODEL,
  LOVABLE_BASE_URL,
  LOVABLE_FALLBACK_MODEL,
  OPENROUTER_BASE_URL,
  findModel,
  formatCredentialReport,
  loadEnv,
  modelSupportsImage,
  normalizeSupabaseKeyPaste,
  runCredentialChecks,
  supabaseAuthHeaders,
  supabaseKeyKind,
  supabaseProjectRef,
  type CredentialReport,
} from "../../scripts/check-credentials.mjs";

const PROJECT_REF = "amcuaoihfwtffvyjrbuu";
const SUPABASE_URL = `https://${PROJECT_REF}.supabase.co`;
const PUBLISHABLE = `sb_publishable_${"a".repeat(40)}`;
const SECRET = `sb_secret_${"b".repeat(40)}`;
const OPENROUTER_KEY = `sk-or-v1-${"c".repeat(40)}`;
const LOVABLE_KEY = `sk_lovable_${"d".repeat(40)}`;

function jwt(claims: Record<string, unknown>): string {
  return [
    Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url"),
    Buffer.from(JSON.stringify(claims)).toString("base64url"),
    "signature",
  ].join(".");
}

function catalog(ids: string[], input: string[] = ["text", "image"]): unknown {
  return { data: ids.map((id) => ({ id, modalities: { input }, context_window: 1_000_000 })) };
}

type Reply = { status: number; body?: unknown };

function fakeFetch(handler: (url: string, init?: RequestInit) => Reply) {
  const calls: string[] = [];
  const impl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push(url);
    const reply = handler(url, init);
    return {
      ok: reply.status >= 200 && reply.status < 300,
      status: reply.status,
      text: async () => JSON.stringify(reply.body ?? {}),
    };
  };
  return { fetchImpl: impl as unknown as typeof fetch, calls };
}

function recordingFetch(handler: (url: string) => Reply) {
  const requests: Array<{ url: string; headers: Record<string, string> }> = [];
  const impl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    requests.push({ url, headers: Object.fromEntries(new Headers(init?.headers).entries()) });
    const reply = handler(url);
    return {
      ok: reply.status >= 200 && reply.status < 300,
      status: reply.status,
      text: async () => JSON.stringify(reply.body ?? {}),
    };
  };
  return { fetchImpl: impl as unknown as typeof fetch, requests };
}

function statuses(report: CredentialReport): Record<string, string> {
  const map: Record<string, string> = {};
  for (const group of report.groups) {
    for (const check of group.checks) map[`${group.id}:${check.name}`] = check.status;
  }
  return map;
}

function findCheck(report: CredentialReport, groupId: string, name: string) {
  return report.groups
    .find((group) => group.id === groupId)
    ?.checks.find((check) => check.name === name);
}

const supabaseEnv = {
  VITE_SUPABASE_URL: SUPABASE_URL,
  VITE_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE,
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE,
  SUPABASE_SERVICE_ROLE_KEY: SECRET,
};

describe("supabaseProjectRef", () => {
  it("extracts the project ref from the base URL, with or without a trailing slash", () => {
    expect(supabaseProjectRef(SUPABASE_URL)).toBe(PROJECT_REF);
    expect(supabaseProjectRef(`${SUPABASE_URL}/`)).toBe(PROJECT_REF);
    expect(supabaseProjectRef(` ${SUPABASE_URL} `)).toBe(PROJECT_REF);
  });

  it("rejects dashboard URLs, API paths and other hosts", () => {
    expect(supabaseProjectRef(`${SUPABASE_URL}/project/settings/api`)).toBeNull();
    expect(supabaseProjectRef("https://supabase.com/dashboard")).toBeNull();
    expect(supabaseProjectRef("http://localhost:54321")).toBeNull();
    expect(supabaseProjectRef("")).toBeNull();
  });
});

describe("supabaseKeyKind", () => {
  it("recognizes publishable and secret keys", () => {
    expect(supabaseKeyKind(PUBLISHABLE)).toBe("publishable");
    expect(supabaseKeyKind(SECRET)).toBe("secret");
  });

  it("reads the role claim from a legacy JWT so a service key cannot pass as anon", () => {
    expect(supabaseKeyKind(jwt({ role: "service_role" }))).toBe("legacy-service-role");
    expect(supabaseKeyKind(jwt({ role: "anon" }))).toBe("legacy-anon");
    expect(supabaseKeyKind(jwt({ role: "authenticated" }))).toBe("legacy-jwt");
  });

  it("reports missing and unrecognizable values", () => {
    expect(supabaseKeyKind("")).toBe("missing");
    expect(supabaseKeyKind("  ")).toBe("missing");
    expect(supabaseKeyKind("not-a-key")).toBe("unknown");
  });
});

describe("model catalog helpers", () => {
  it("finds a model by exact id and reports its image support", () => {
    const payload = catalog(["google/gemini-3.8-flash"]);
    const entry = findModel(payload, "google/gemini-3.8-flash");
    expect(entry?.id).toBe("google/gemini-3.8-flash");
    expect(modelSupportsImage(entry)).toBe(true);
  });

  it("does not match a model the gateway stopped listing", () => {
    // The fallback used to point at google/gemini-2.5-flash, which Lovable's
    // gateway does not list at all. Missing must be a failure, not a pass.
    const payload = catalog(["google/gemini-3.8-flash"]);
    expect(findModel(payload, "google/gemini-2.5-flash")).toBeNull();
  });

  it("reads OpenRouter's architecture.input_modalities shape too", () => {
    expect(
      modelSupportsImage({ id: "x", architecture: { input_modalities: ["text", "image"] } }),
    ).toBe(true);
    expect(modelSupportsImage({ id: "x", architecture: { input_modalities: ["text"] } })).toBe(
      false,
    );
  });

  it("prefers the gateway's modalities field when both shapes are present", () => {
    expect(
      modelSupportsImage({
        id: "x",
        modalities: { input: ["text"] },
        architecture: { input_modalities: ["text", "image"] },
      }),
    ).toBe(false);
  });

  it("treats a catalog without modality data as not image-capable", () => {
    expect(modelSupportsImage({ id: "x" })).toBe(false);
    expect(modelSupportsImage(null)).toBe(false);
  });
});

describe("loadEnv", () => {
  it("lets .env.local override .env and the real environment override both", () => {
    const readFile = (file: string) =>
      file.endsWith(".env.local")
        ? { A: "local", B: "local" }
        : { A: "file", B: "file", C: "file" };
    const env = loadEnv({ readFile, env: { C: "process" }, cwd: "/project" });
    expect(env).toEqual({ A: "local", B: "local", C: "process" });
  });
});

describe("OpenRouter checks", () => {
  const okFetch = () =>
    fakeFetch((url) => {
      if (url.endsWith("/key"))
        return {
          status: 200,
          body: {
            data: {
              label: "AutoGrant",
              limit: 20,
              limit_remaining: 18.5,
              usage: 1.5,
              is_free_tier: false,
            },
          },
        };
      if (url.endsWith("/models"))
        return { status: 200, body: catalog([DEFAULT_DRAFT_MODEL, DEFAULT_COPILOT_MODEL]) };
      return { status: 404 };
    });

  it("passes the key and both default models against the live catalog shape", async () => {
    const { fetchImpl } = okFetch();
    const report = await runCredentialChecks({
      groups: ["openrouter"],
      env: { OPENROUTER_API_KEY: OPENROUTER_KEY },
      fetchImpl,
    });
    const map = statuses(report);
    expect(map["openrouter:OPENROUTER_API_KEY"]).toBe("pass");
    expect(map["openrouter:key identity"]).toBe("pass");
    expect(map["openrouter:draft model"]).toBe("pass");
    expect(map["openrouter:copilot model"]).toBe("pass");
    expect(map["openrouter:live draft call"]).toBe("skip");
    expect(findCheck(report, "openrouter", "key identity")?.detail).toContain('"AutoGrant"');
  });

  it("fails when OpenRouter rejects the key", async () => {
    const { fetchImpl } = fakeFetch(() => ({
      status: 401,
      body: { error: { message: "User not found." } },
    }));
    const report = await runCredentialChecks({
      groups: ["openrouter"],
      env: { OPENROUTER_API_KEY: OPENROUTER_KEY },
      fetchImpl,
    });
    const identity = findCheck(report, "openrouter", "key identity");
    expect(identity?.status).toBe("fail");
    expect(identity?.detail).toContain("User not found.");
  });

  it("fails a model override that is not in the catalog, without needing a key", async () => {
    const { fetchImpl } = fakeFetch((url) =>
      url.endsWith("/models")
        ? { status: 200, body: catalog([DEFAULT_COPILOT_MODEL]) }
        : { status: 404 },
    );
    const report = await runCredentialChecks({
      groups: ["openrouter"],
      env: { OPENROUTER_API_KEY: OPENROUTER_KEY, AI_DRAFT_MODEL: "anthropic/does-not-exist" },
      fetchImpl,
    });
    const draft = findCheck(report, "openrouter", "draft model");
    expect(draft?.status).toBe("fail");
    expect(draft?.detail).toContain("AI_DRAFT_MODEL");
  });

  it("proves the key with a minimal live call when asked", async () => {
    const liveFetch = fakeFetch((url) => {
      if (url.endsWith("/chat/completions"))
        return { status: 200, body: { choices: [{ message: { content: "OK" } }] } };
      if (url.endsWith("/key")) return { status: 200, body: { data: { is_free_tier: false } } };
      return { status: 200, body: catalog([DEFAULT_DRAFT_MODEL, DEFAULT_COPILOT_MODEL]) };
    });
    const report = await runCredentialChecks({
      groups: ["openrouter"],
      env: { OPENROUTER_API_KEY: OPENROUTER_KEY },
      fetchImpl: liveFetch.fetchImpl,
      live: true,
    });
    const live = findCheck(report, "openrouter", "live draft call");
    expect(live?.status).toBe("pass");
    expect(live?.detail).toContain("answered");
  });

  it("reports a credit failure instead of a broken key", async () => {
    const { fetchImpl } = fakeFetch((url) => {
      if (url.endsWith("/chat/completions"))
        return { status: 402, body: { error: { message: "Insufficient credits" } } };
      if (url.endsWith("/key")) return { status: 200, body: { data: {} } };
      return { status: 200, body: catalog([DEFAULT_DRAFT_MODEL, DEFAULT_COPILOT_MODEL]) };
    });
    const report = await runCredentialChecks({
      groups: ["openrouter"],
      env: { OPENROUTER_API_KEY: OPENROUTER_KEY },
      fetchImpl,
      live: true,
    });
    const live = findCheck(report, "openrouter", "live draft call");
    expect(live?.status).toBe("fail");
    expect(live?.detail).toContain("Insufficient credits");
    expect(live?.detail).toContain("https://openrouter.ai/settings/credits");
  });

  it("reports a free-tier account as having no purchased credits, not a balance", async () => {
    const { fetchImpl } = fakeFetch((url) => {
      if (url.endsWith("/key"))
        return {
          status: 200,
          body: {
            data: {
              label: "AutoGrant",
              is_free_tier: true,
              limit: 100,
              limit_remaining: 100,
              usage: 0,
            },
          },
        };
      return { status: 200, body: catalog([DEFAULT_DRAFT_MODEL, DEFAULT_COPILOT_MODEL]) };
    });
    const report = await runCredentialChecks({
      groups: ["openrouter"],
      env: { OPENROUTER_API_KEY: OPENROUTER_KEY },
      fetchImpl,
    });
    const identity = findCheck(report, "openrouter", "key identity");
    expect(identity?.status).toBe("pass");
    expect(identity?.detail).toContain("no purchased credits");
    expect(identity?.detail).toContain("key spend limit $100");
    expect(identity?.detail).not.toContain("free tier, $100");
  });

  it("names the account-credit remedy when OpenRouter reports an empty balance", async () => {
    const { fetchImpl } = fakeFetch((url) => {
      if (url.endsWith("/chat/completions"))
        return {
          status: 402,
          body: {
            error: {
              message: "Insufficient credits. This account never purchased credits.",
              code: 402,
              metadata: { limit_source: "openrouter_credits" },
            },
          },
        };
      if (url.endsWith("/key")) return { status: 200, body: { data: { is_free_tier: true } } };
      return { status: 200, body: catalog([DEFAULT_DRAFT_MODEL, DEFAULT_COPILOT_MODEL]) };
    });
    const report = await runCredentialChecks({
      groups: ["openrouter"],
      env: { OPENROUTER_API_KEY: OPENROUTER_KEY },
      fetchImpl,
      live: true,
    });
    const live = findCheck(report, "openrouter", "live draft call");
    expect(live?.status).toBe("fail");
    expect(live?.detail).toContain("never purchased credits");
    expect(live?.detail).toContain("https://openrouter.ai/settings/credits");
    expect(live?.detail).toContain(":free");
  });

  it("points at the key's spend limit when that is what the 402 comes from", async () => {
    const { fetchImpl } = fakeFetch((url) => {
      if (url.endsWith("/chat/completions"))
        return {
          status: 402,
          body: {
            error: {
              message: "Key limit exceeded.",
              code: 402,
              metadata: { limit_source: "key_limit" },
            },
          },
        };
      if (url.endsWith("/key")) return { status: 200, body: { data: { is_free_tier: false } } };
      return { status: 200, body: catalog([DEFAULT_DRAFT_MODEL, DEFAULT_COPILOT_MODEL]) };
    });
    const report = await runCredentialChecks({
      groups: ["openrouter"],
      env: { OPENROUTER_API_KEY: OPENROUTER_KEY },
      fetchImpl,
      live: true,
    });
    const live = findCheck(report, "openrouter", "live draft call");
    expect(live?.status).toBe("fail");
    expect(live?.detail).toContain("Key limit exceeded");
    expect(live?.detail).toContain("https://openrouter.ai/keys");
    expect(live?.detail).not.toContain("Add credits");
  });

  it("does not count public catalog checks as credential passes", async () => {
    const { fetchImpl } = fakeFetch(() => ({
      status: 200,
      body: catalog([DEFAULT_DRAFT_MODEL, DEFAULT_COPILOT_MODEL]),
    }));
    const report = await runCredentialChecks({ groups: ["openrouter"], env: {}, fetchImpl });
    expect(report.summary.credentialPassed).toBe(0);
    expect(report.summary.publicPassed).toBe(2);
    expect(report.summary.passed).toBe(0);
    expect(formatCredentialReport(report)).toContain("0 credential check(s) passed");
  });

  it("does not pass key identity on a 200 without key details", async () => {
    const { fetchImpl } = fakeFetch((url) =>
      url.endsWith("/key")
        ? { status: 200, body: { unexpected: true } }
        : { status: 200, body: catalog([DEFAULT_DRAFT_MODEL, DEFAULT_COPILOT_MODEL]) },
    );
    const report = await runCredentialChecks({
      groups: ["openrouter"],
      env: { OPENROUTER_API_KEY: OPENROUTER_KEY },
      fetchImpl,
    });
    const identity = findCheck(report, "openrouter", "key identity");
    expect(identity?.status).toBe("fail");
    expect(identity?.detail).toContain("without key details");
  });

  it("does not blame the draft model when the catalog is unreachable", async () => {
    const { fetchImpl } = fakeFetch(() => ({ status: 500 }));
    const report = await runCredentialChecks({
      groups: ["openrouter"],
      env: { OPENROUTER_API_KEY: OPENROUTER_KEY },
      fetchImpl,
      live: true,
    });
    const live = findCheck(report, "openrouter", "live draft call");
    expect(live?.status).toBe("skip");
    expect(live?.detail).toContain("catalog could not be read");
  });
});

describe("Lovable checks", () => {
  it("passes the fallback model when the gateway lists it and leaves the key unproven without --live", async () => {
    const { fetchImpl } = fakeFetch(() => ({
      status: 200,
      body: catalog([LOVABLE_FALLBACK_MODEL]),
    }));
    const report = await runCredentialChecks({
      groups: ["lovable"],
      env: { LOVABLE_API_KEY: LOVABLE_KEY },
      fetchImpl,
    });
    const map = statuses(report);
    expect(map["lovable:LOVABLE_API_KEY"]).toBe("pass");
    expect(map["lovable:key format"]).toBe("pass");
    expect(map["lovable:draft and copilot model"]).toBe("pass");
    expect(map["lovable:live gateway call"]).toBe("skip");
    expect(findCheck(report, "lovable", "live gateway call")?.detail).toContain("only --live");
  });

  it("fails a key without the sk_ prefix before calling the gateway", async () => {
    const { fetchImpl, calls } = fakeFetch(() => ({
      status: 200,
      body: catalog([LOVABLE_FALLBACK_MODEL]),
    }));
    const report = await runCredentialChecks({
      groups: ["lovable"],
      env: { LOVABLE_API_KEY: "bogus-key" },
      fetchImpl,
    });
    const format = findCheck(report, "lovable", "key format");
    expect(format?.status).toBe("fail");
    expect(format?.detail).toContain("sk_");
    expect(calls.some((url) => url.includes("/chat/completions"))).toBe(false);
  });

  it("fails when the fallback model is not in the gateway catalog", async () => {
    const { fetchImpl } = fakeFetch(() => ({
      status: 200,
      body: catalog(["google/gemini-3.5-flash"]),
    }));
    const report = await runCredentialChecks({
      groups: ["lovable"],
      env: { LOVABLE_API_KEY: LOVABLE_KEY },
      fetchImpl,
    });
    const model = findCheck(report, "lovable", "draft and copilot model");
    expect(model?.status).toBe("fail");
    expect(model?.detail).toContain("not in Lovable's catalog");
  });

  it("checks the copilot override separately, because Lovable applies it too", async () => {
    const { fetchImpl } = fakeFetch(() => ({
      status: 200,
      body: catalog([LOVABLE_FALLBACK_MODEL]),
    }));
    const report = await runCredentialChecks({
      groups: ["lovable"],
      env: { LOVABLE_API_KEY: LOVABLE_KEY, AI_COPILOT_MODEL: "openai/not-a-real-model" },
      fetchImpl,
    });
    expect(findCheck(report, "lovable", "draft model")?.status).toBe("pass");
    const copilot = findCheck(report, "lovable", "copilot model");
    expect(copilot?.status).toBe("fail");
    expect(copilot?.detail).toContain("openai/not-a-real-model");
  });

  it("proves the key with a live call, because the model list is public", async () => {
    const { fetchImpl } = fakeFetch((url) =>
      url.includes("/chat/completions")
        ? { status: 200, body: { choices: [{ message: { content: "OK" } }] } }
        : { status: 200, body: catalog([LOVABLE_FALLBACK_MODEL]) },
    );
    const report = await runCredentialChecks({
      groups: ["lovable"],
      env: { LOVABLE_API_KEY: LOVABLE_KEY },
      fetchImpl,
      live: true,
    });
    expect(findCheck(report, "lovable", "live gateway call")?.status).toBe("pass");
  });

  it("fails the live call when the gateway rejects the key", async () => {
    const { fetchImpl } = fakeFetch((url) =>
      url.includes("/chat/completions")
        ? { status: 401, body: { title: "Invalid API key format." } }
        : { status: 200, body: catalog([LOVABLE_FALLBACK_MODEL]) },
    );
    const report = await runCredentialChecks({
      groups: ["lovable"],
      env: { LOVABLE_API_KEY: LOVABLE_KEY },
      fetchImpl,
      live: true,
    });
    const live = findCheck(report, "lovable", "live gateway call");
    expect(live?.status).toBe("fail");
    expect(live?.detail).toContain("Invalid API key format.");
  });

  it("warns that OpenRouter wins when both AI keys are set", async () => {
    const { fetchImpl } = fakeFetch(() => ({
      status: 200,
      body: catalog([LOVABLE_FALLBACK_MODEL]),
    }));
    const report = await runCredentialChecks({
      groups: ["lovable"],
      env: { LOVABLE_API_KEY: LOVABLE_KEY, OPENROUTER_API_KEY: OPENROUTER_KEY },
      fetchImpl,
    });
    expect(findCheck(report, "lovable", "precedence")?.status).toBe("warn");
  });
});

describe("Supabase checks", () => {
  const okFetch = () =>
    fakeFetch((url) => {
      if (url.includes("/auth/v1/settings"))
        return { status: 200, body: { external: { email: true, google: false, apple: true } } };
      if (url.includes("/auth/v1/admin/users"))
        return { status: 200, body: { users: [{ id: "one" }] } };
      if (url.includes("/rest/v1/ai_gateway_state")) return { status: 200, body: [] };
      return { status: 404 };
    });

  it("passes a fully configured project and names the enabled providers", async () => {
    const { fetchImpl } = okFetch();
    const report = await runCredentialChecks({ groups: ["supabase"], env: supabaseEnv, fetchImpl });
    const map = statuses(report);
    expect(map["supabase:VITE_SUPABASE_URL"]).toBe("pass");
    expect(map["supabase:VITE_SUPABASE_PUBLISHABLE_KEY"]).toBe("pass");
    expect(map["supabase:SUPABASE_URL"]).toBe("pass");
    expect(map["supabase:SUPABASE_PUBLISHABLE_KEY"]).toBe("pass");
    expect(map["supabase:URL and key pair"]).toBe("pass");
    expect(map["supabase:SUPABASE_SERVICE_ROLE_KEY"]).toBe("pass");
    expect(map["supabase:service-role access"]).toBe("pass");
    expect(map["supabase:ai_gateway_state table"]).toBe("pass");
    expect(findCheck(report, "supabase", "URL and key pair")?.detail).toContain("email, apple");
  });

  it("fails when the publishable key belongs to a different project", async () => {
    const { fetchImpl } = fakeFetch((url) =>
      url.includes("/auth/v1/settings")
        ? { status: 401, body: { message: "Invalid API key" } }
        : { status: 200, body: [] },
    );
    const report = await runCredentialChecks({ groups: ["supabase"], env: supabaseEnv, fetchImpl });
    const pair = findCheck(report, "supabase", "URL and key pair");
    expect(pair?.status).toBe("fail");
    expect(pair?.detail).toContain("different projects");
  });

  it("fails a publishable key used in the service-role slot", async () => {
    const { fetchImpl, calls } = okFetch();
    const report = await runCredentialChecks({
      groups: ["supabase"],
      env: { ...supabaseEnv, SUPABASE_SERVICE_ROLE_KEY: PUBLISHABLE },
      fetchImpl,
    });
    expect(findCheck(report, "supabase", "SUPABASE_SERVICE_ROLE_KEY")?.status).toBe("fail");
    expect(calls.some((url) => url.includes("/admin/users"))).toBe(false);
  });

  it("fails a secret key placed in a browser-facing build variable", async () => {
    const { fetchImpl } = okFetch();
    const report = await runCredentialChecks({
      groups: ["supabase"],
      env: { ...supabaseEnv, VITE_SUPABASE_PUBLISHABLE_KEY: SECRET },
      fetchImpl,
    });
    const buildKey = findCheck(report, "supabase", "VITE_SUPABASE_PUBLISHABLE_KEY");
    expect(buildKey?.status).toBe("fail");
    expect(buildKey?.detail).toContain("every browser");
  });

  it("warns when the runtime key differs from the build key", async () => {
    const { fetchImpl } = okFetch();
    const report = await runCredentialChecks({
      groups: ["supabase"],
      env: { ...supabaseEnv, SUPABASE_PUBLISHABLE_KEY: `${PUBLISHABLE}x` },
      fetchImpl,
    });
    expect(findCheck(report, "supabase", "SUPABASE_PUBLISHABLE_KEY")?.status).toBe("warn");
  });

  it("explains that AI depends on the service-role key when it is missing", async () => {
    const { fetchImpl } = okFetch();
    const { SUPABASE_SERVICE_ROLE_KEY: _omitted, ...withoutServiceRole } = supabaseEnv;
    const report = await runCredentialChecks({
      groups: ["supabase"],
      env: withoutServiceRole,
      fetchImpl,
    });
    const service = findCheck(report, "supabase", "SUPABASE_SERVICE_ROLE_KEY");
    expect(service?.status).toBe("fail");
    expect(service?.detail).toContain("ai_gateway_state");
  });

  it("fails when the ai_gateway_state table is missing", async () => {
    const { fetchImpl } = fakeFetch((url) => {
      if (url.includes("/auth/v1/settings")) return { status: 200, body: { external: {} } };
      if (url.includes("/auth/v1/admin/users")) return { status: 200, body: { users: [] } };
      return { status: 404, body: { message: "relation does not exist" } };
    });
    const report = await runCredentialChecks({ groups: ["supabase"], env: supabaseEnv, fetchImpl });
    const table = findCheck(report, "supabase", "ai_gateway_state table");
    expect(table?.status).toBe("fail");
    expect(table?.detail).toContain("Lovable Cloud");
  });

  it("sends a new-format secret key in apikey only, matching the app's clients", async () => {
    const { fetchImpl, requests } = recordingFetch((url) => {
      if (url.includes("/auth/v1/settings")) return { status: 200, body: { external: {} } };
      if (url.includes("/auth/v1/admin/users")) return { status: 200, body: { users: [] } };
      return { status: 200, body: [] };
    });
    await runCredentialChecks({ groups: ["supabase"], env: supabaseEnv, fetchImpl });
    const admin = requests.find((request) => request.url.includes("/admin/users"));
    expect(admin?.headers["apikey"]).toBe(SECRET);
    expect(admin?.headers["authorization"]).toBeUndefined();
  });

  it("keeps the Bearer header for a legacy service-role JWT", async () => {
    const legacy = jwt({ role: "service_role" });
    const { fetchImpl, requests } = recordingFetch((url) => {
      if (url.includes("/auth/v1/settings")) return { status: 200, body: { external: {} } };
      if (url.includes("/auth/v1/admin/users")) return { status: 200, body: { users: [] } };
      return { status: 200, body: [] };
    });
    await runCredentialChecks({
      groups: ["supabase"],
      env: { ...supabaseEnv, SUPABASE_SERVICE_ROLE_KEY: legacy },
      fetchImpl,
    });
    const admin = requests.find((request) => request.url.includes("/admin/users"));
    expect(admin?.headers["authorization"]).toBe(`Bearer ${legacy}`);
  });

  it("diagnoses a service-role key pasted with a leading dot and verifies the cleaned key", async () => {
    const legacy = jwt({ role: "service_role" });
    const { fetchImpl, requests } = recordingFetch((url) => {
      if (url.includes("/auth/v1/settings")) return { status: 200, body: { external: {} } };
      if (url.includes("/auth/v1/admin/users"))
        return { status: 200, body: { users: [{ id: "one" }] } };
      return { status: 200, body: [] };
    });
    const report = await runCredentialChecks({
      groups: ["supabase"],
      env: { ...supabaseEnv, SUPABASE_SERVICE_ROLE_KEY: `.${legacy}` },
      fetchImpl,
    });
    const service = findCheck(report, "supabase", "SUPABASE_SERVICE_ROLE_KEY");
    expect(service?.status).toBe("fail");
    expect(service?.detail).toContain('stray "."');
    expect(service?.detail).toContain("valid service_role key");
    const admin = requests.find((request) => request.url.includes("/admin/users"));
    expect(admin?.headers["authorization"]).toBe(`Bearer ${legacy}`);
    const access = findCheck(report, "supabase", "service-role access");
    expect(access?.status).toBe("pass");
    expect(access?.detail).toContain("once the pasted artifact is removed");
  });

  it("diagnoses a publishable key pasted with a stray dot", async () => {
    const { fetchImpl } = okFetch();
    const report = await runCredentialChecks({
      groups: ["supabase"],
      env: { ...supabaseEnv, VITE_SUPABASE_PUBLISHABLE_KEY: `.${PUBLISHABLE}` },
      fetchImpl,
    });
    const buildKey = findCheck(report, "supabase", "VITE_SUPABASE_PUBLISHABLE_KEY");
    expect(buildKey?.status).toBe("fail");
    expect(buildKey?.detail).toContain('stray "."');
    const pair = findCheck(report, "supabase", "URL and key pair");
    expect(pair?.status).toBe("pass");
    expect(pair?.detail).toContain("once the pasted artifact is removed");
  });

  it("reports the unverified checks when a service key has no URL", async () => {
    const { fetchImpl } = fakeFetch(() => ({ status: 200, body: {} }));
    const report = await runCredentialChecks({
      groups: ["supabase"],
      env: { SUPABASE_SERVICE_ROLE_KEY: SECRET },
      fetchImpl,
    });
    expect(findCheck(report, "supabase", "service-role access")?.status).toBe("skip");
    expect(findCheck(report, "supabase", "ai_gateway_state table")?.status).toBe("skip");
  });
});

describe("normalizeSupabaseKeyPaste", () => {
  it("leaves a clean key unchanged", () => {
    expect(normalizeSupabaseKeyPaste(SECRET)).toEqual({ value: SECRET, issues: [] });
  });

  it("strips a stray leading dot and still names it", () => {
    expect(normalizeSupabaseKeyPaste(`.${SECRET}`)).toEqual({
      value: SECRET,
      issues: ['starts with a stray "."'],
    });
  });

  it("strips a Bearer prefix pasted in front of the key", () => {
    const result = normalizeSupabaseKeyPaste(`Bearer ${SECRET}`);
    expect(result.value).toBe(SECRET);
    expect(result.issues).toEqual(['starts with "Bearer "']);
  });

  it("removes a line break inside the key", () => {
    const wrapped = `${SECRET.slice(0, 12)}\n${SECRET.slice(12)}`;
    expect(normalizeSupabaseKeyPaste(wrapped)).toEqual({
      value: SECRET,
      issues: ["contains whitespace"],
    });
  });

  it("does not invent an issue for an empty value", () => {
    expect(normalizeSupabaseKeyPaste("")).toEqual({ value: "", issues: [] });
  });
});

describe("supabaseAuthHeaders", () => {
  it("omits Authorization for new-format keys and keeps it for legacy JWTs", () => {
    expect(supabaseAuthHeaders(SECRET)).toEqual({ apikey: SECRET });
    expect(supabaseAuthHeaders(PUBLISHABLE)).toEqual({ apikey: PUBLISHABLE });
    const legacy = jwt({ role: "service_role" });
    expect(supabaseAuthHeaders(legacy)).toEqual({
      apikey: legacy,
      Authorization: `Bearer ${legacy}`,
    });
  });
});

describe("report", () => {
  it("summarizes counts and never prints a secret value", async () => {
    const { fetchImpl } = fakeFetch(() => ({
      status: 401,
      body: { error: { message: "User not found." } },
    }));
    const report = await runCredentialChecks({
      groups: ["openrouter", "supabase"],
      env: { OPENROUTER_API_KEY: OPENROUTER_KEY, ...supabaseEnv },
      fetchImpl,
    });
    const text = formatCredentialReport(report, { sources: [".env.local"] });
    expect(text).toContain("Summary:");
    expect(text).toContain(".env.local");
    expect(text).not.toContain(OPENROUTER_KEY);
    expect(text).not.toContain(PUBLISHABLE);
    expect(text).not.toContain(SECRET);
    expect(report.summary.failed).toBeGreaterThan(0);
  });
});

describe("checker endpoints match the app", () => {
  it("uses the same provider hosts as the app", () => {
    const gateway = readFileSync(path.join(process.cwd(), "src/lib/ai/gateway.server.ts"), "utf8");
    const server = readFileSync(path.join(process.cwd(), "src/lib/ai/ai.server.ts"), "utf8");
    expect(gateway).toContain(OPENROUTER_BASE_URL);
    expect(server).toContain(`baseURL: "${LOVABLE_BASE_URL}"`);
  });
});

describe("checker defaults match the AI server", () => {
  const source = readFileSync(path.join(process.cwd(), "src/lib/ai/ai.server.ts"), "utf8");

  it("uses the same draft, copilot and Lovable fallback models the app resolves", () => {
    expect(/const DEFAULT_DRAFT_MODEL = "([^"]+)"/.exec(source)?.[1]).toBe(DEFAULT_DRAFT_MODEL);
    expect(/const DEFAULT_COPILOT_MODEL = "([^"]+)"/.exec(source)?.[1]).toBe(DEFAULT_COPILOT_MODEL);
    expect(/const LOVABLE_MODEL = "([^"]+)"/.exec(source)?.[1]).toBe(LOVABLE_FALLBACK_MODEL);
  });
});
