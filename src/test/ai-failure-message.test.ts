import { APICallError } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  failure: null as unknown,
  pauseRow: null as Record<string, unknown> | null,
  upserts: [] as Array<Record<string, unknown>>,
}));

vi.mock("ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ai")>();
  return {
    ...actual,
    streamText: () => ({
      text: state.failure ? Promise.reject(state.failure) : Promise.resolve("ok"),
    }),
  };
});

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: state.pauseRow, error: null }),
        }),
      }),
      upsert: async (row: Record<string, unknown>) => {
        state.upserts.push(row);
        return { error: null };
      },
    }),
  },
}));

const { aiPauseIsActive, describeAiFailure, generateCopilotWithTools, generateWithGemini } =
  await import("@/lib/ai/ai.server");

function apiError(statusCode: number, body: unknown): APICallError {
  return new APICallError({
    message: "Provider returned error",
    url: "https://openrouter.ai/api/v1/chat/completions",
    requestBodyValues: {},
    statusCode,
    responseBody: typeof body === "string" ? body : JSON.stringify(body),
    isRetryable: false,
  });
}

const openRouterBody = {
  error: {
    message: "Provider returned error",
    code: 429,
    metadata: { raw: "google/gemma-4-31b-it:free is temporarily rate-limited upstream" },
  },
};

describe("describeAiFailure", () => {
  it("turns a rate-limited provider body into a human busy message", () => {
    const result = describeAiFailure(apiError(429, openRouterBody));
    expect(result.message).toBe("AI is busy right now. Wait a minute and try again.");
    expect(result.message).not.toContain("Provider returned error");
    expect(result.pause).toBe(false);
  });

  it("explains an empty balance and asks to pause calls", () => {
    const result = describeAiFailure(
      apiError(402, {
        error: { message: "Insufficient credits. This account never purchased credits." },
      }),
    );
    expect(result.message).toContain("out of credits or over its spend limit");
    expect(result.message).toContain("in a minute");
    expect(result.pause).toBe(true);
  });

  it("blames the key's spend limit when OpenRouter says that is the cause", () => {
    const keyLimit = describeAiFailure(
      apiError(402, { error: { code: 402, metadata: { limit_source: "key_limit" } } }),
    );
    expect(keyLimit.message).toContain("key has hit its spend limit");
    expect(keyLimit.message).toContain("Raise the key's limit");
    expect(keyLimit.pause).toBe(true);
  });

  it("explains a rejected key", () => {
    expect(describeAiFailure(apiError(401, { message: "No auth credentials found" }))).toEqual({
      message:
        "The AI provider rejected the app's API key. Check the AI key in the deployment settings, then try again.",
      pause: false,
    });
  });

  it("names a content-policy block and does not pause the model", () => {
    const policy = describeAiFailure(
      apiError(403, { error: { message: "Input was flagged by moderation." } }),
    );
    expect(policy.pause).toBe(false);
    expect(policy.message).toBe(
      "The AI provider blocked this request under its content policy. Rephrase the request and try again.",
    );

    const permission = describeAiFailure(apiError(403, { error: { message: "Key lacks scope." } }));
    expect(permission.pause).toBe(false);
    expect(permission.message).toBe("The AI provider refused this request: Key lacks scope.");

    const bare = describeAiFailure(apiError(403, {}));
    expect(bare.pause).toBe(false);
    expect(bare.message).toContain("refused this request");
    expect(bare.message).toContain("Check the AI key and account status");
  });

  it("treats an upstream rate limit wrapped in a 400 as busy", () => {
    const wrapped = apiError(400, {
      error: {
        message: "Provider returned error",
        metadata: {
          raw: "google/gemma-4-31b-it:free is temporarily rate-limited upstream. Please retry shortly.",
        },
      },
    });
    expect(describeAiFailure(wrapped).message).toBe(
      "AI is busy right now. Wait a minute and try again.",
    );
  });

  it("names an unavailable model and a provider outage", () => {
    expect(describeAiFailure(apiError(404, { message: "No endpoints found" })).message).toContain(
      "model is not available",
    );
    expect(describeAiFailure(apiError(502, "bad gateway")).message).toContain("temporary problem");
    expect(describeAiFailure(apiError(504, "")).message).toContain("took too long");
  });

  it("keeps a provider sentence only when it is more than a placeholder", () => {
    const detail = describeAiFailure(
      apiError(400, { error: { message: "This model's maximum context length is 8192 tokens." } }),
    );
    expect(detail.message).toBe(
      "The AI provider said: This model's maximum context length is 8192 tokens.",
    );

    const placeholder = describeAiFailure(
      apiError(400, { error: { message: "Provider returned error" } }),
    );
    expect(placeholder.message).toBe("The AI request failed. Please try again.");
    expect(placeholder.message).not.toContain("Provider returned error");
  });

  it("never relays HTML error pages", () => {
    expect(describeAiFailure(apiError(400, "<html><body>Bad gateway</body></html>")).message).toBe(
      "The AI request failed. Please try again.",
    );
  });

  it("treats the SDK's status-less network error as a connection problem", () => {
    const network = new APICallError({
      message: "Cannot connect to API: fetch failed",
      url: "https://openrouter.ai/api/v1/chat/completions",
      requestBodyValues: {},
      isRetryable: true,
    });
    expect(network.statusCode).toBeUndefined();
    expect(describeAiFailure(network).message).toBe(
      "Could not reach the AI provider. Check your connection and try again.",
    );
    expect(describeAiFailure(new TypeError("fetch failed")).message).toBe(
      "Could not reach the AI provider. Check your connection and try again.",
    );
  });

  it("falls back for an unknown error instead of echoing it", () => {
    expect(describeAiFailure(new Error("boom")).message).toBe(
      "The AI request failed. Please try again.",
    );
  });
});

describe("generateWithGemini failure wiring", () => {
  beforeEach(() => {
    state.failure = null;
    state.pauseRow = null;
    state.upserts = [];
    vi.stubEnv("OPENROUTER_API_KEY", `sk-or-v1-${"a".repeat(40)}`);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("throws the human message instead of the provider placeholder", async () => {
    state.failure = apiError(429, openRouterBody);
    await expect(generateWithGemini("system", "prompt")).rejects.toThrow(
      "AI is busy right now. Wait a minute and try again.",
    );
    expect(state.upserts).toHaveLength(0);
  });

  it("stores the human reason when the provider pauses the account", async () => {
    state.failure = apiError(402, { error: { message: "Insufficient credits" } });
    await expect(generateWithGemini("system", "prompt")).rejects.toThrow(
      "The AI account is out of credits or over its spend limit. Add credits, then try again in a minute.",
    );
    expect(state.upserts).toHaveLength(1);
    const stored = state.upserts[0];
    expect(stored?.["reason"]).toContain("out of credits");
    expect(stored?.["reason"]).not.toContain("Insufficient credits");
    expect(typeof stored?.["created_at"]).toBe("string");
  });

  it("lets a request through once a billing pause has expired", async () => {
    state.pauseRow = {
      reason: "The AI account is out of credits or over its spend limit.",
      created_at: new Date(Date.now() - 5 * 60_000).toISOString(),
    };
    await expect(generateWithGemini("system", "prompt")).resolves.toBe("ok");
  });

  it("keeps blocking while a recent pause is active", async () => {
    state.pauseRow = {
      reason:
        "The AI account is out of credits or over its spend limit. Add credits, then try again in a minute.",
      created_at: new Date().toISOString(),
    };
    await expect(generateWithGemini("system", "prompt")).rejects.toThrow(
      "The AI account is out of credits",
    );
    expect(state.upserts).toHaveLength(0);
  });

  it("does not pause calls for a busy or unauthorized provider", async () => {
    state.failure = apiError(401, { message: "No auth credentials found" });
    await expect(generateWithGemini("system", "prompt")).rejects.toThrow(
      "rejected the app's API key",
    );
    state.failure = apiError(429, openRouterBody);
    await expect(generateWithGemini("system", "prompt")).rejects.toThrow("AI is busy");
    state.failure = apiError(403, { error: { message: "Input was flagged by moderation." } });
    await expect(generateWithGemini("system", "prompt")).rejects.toThrow(
      "blocked this request under its content policy",
    );
    expect(state.upserts).toHaveLength(0);
  });
});

describe("aiPauseIsActive", () => {
  it("honors a recent pause, expires an old one and ignores an empty row", () => {
    expect(
      aiPauseIsActive({ reason: "out of credits", created_at: new Date().toISOString() }),
    ).toBe(true);
    expect(
      aiPauseIsActive({
        reason: "out of credits",
        created_at: new Date(Date.now() - 10 * 60_000).toISOString(),
      }),
    ).toBe(false);
    expect(aiPauseIsActive(null)).toBe(false);
    expect(aiPauseIsActive({ reason: "  ", created_at: new Date().toISOString() })).toBe(false);
    expect(aiPauseIsActive({ reason: "manual pause", created_at: "not a date" })).toBe(true);
  });
});

describe("generateCopilotWithTools failure wiring", () => {
  beforeEach(() => {
    state.failure = null;
    state.pauseRow = null;
    state.upserts = [];
    vi.stubEnv("OPENROUTER_API_KEY", `sk-or-v1-${"a".repeat(40)}`);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("throws the human busy message and does not pause", async () => {
    state.failure = apiError(429, openRouterBody);
    await expect(generateCopilotWithTools("system", [], {})).rejects.toThrow(
      "AI is busy right now. Wait a minute and try again.",
    );
    expect(state.upserts).toHaveLength(0);
  });

  it("pauses the copilot model only when the account cannot answer", async () => {
    state.failure = apiError(402, { error: { message: "Insufficient credits" } });
    await expect(generateCopilotWithTools("system", [], {})).rejects.toThrow(
      "The AI account is out of credits or over its spend limit. Add credits, then try again in a minute.",
    );
    expect(state.upserts).toHaveLength(1);
    expect(state.upserts[0]?.["model_id"]).toBe("openai/gpt-5.6-terra");
    expect(state.upserts[0]?.["reason"]).not.toContain("Insufficient credits");
  });
});
