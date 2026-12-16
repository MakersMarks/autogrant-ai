import { APICallError } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  finishReason: "stop",
  failure: null as unknown,
  // Failure used only when the request runs on a `:free` model, so the paid-model
  // fallback can be tested without a live provider.
  freeFailure: null as unknown,
  // Failures for named free models, so the chain can be tested model by model.
  freeFailures: {} as Record<string, unknown>,
  // Failure for Google AI Studio routes.
  googleFailure: null as unknown,
  // Every model id the code asked for, in order.
  models: [] as string[],
  pauseRow: null as Record<string, unknown> | null,
  // Per-model pause rows, so a paused paid model can be tested while the free
  // fallback stays available.
  pauseRows: {} as Record<string, Record<string, unknown>>,
  upserts: [] as Array<Record<string, unknown>>,
}));

vi.mock("ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ai")>();
  return {
    ...actual,
    streamText: (options: { model?: unknown }) => {
      const model = JSON.stringify(options?.model ?? "");
      state.models.push(model);
      const isFree = model.includes(":free");
      const isGoogle = !isFree && /gemini|gemma/iu.test(model);
      const keyed = Object.entries(state.freeFailures).find(([slug]) => model.includes(slug))?.[1];
      const failure = isGoogle
        ? state.googleFailure
        : isFree
          ? (keyed ?? state.freeFailure)
          : state.failure;
      return {
        finishReason: Promise.resolve(state.finishReason),
        text: failure ? Promise.reject(failure) : Promise.resolve("ok"),
      };
    },
  };
});

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: (_column: string, model: string) => ({
          maybeSingle: async () => ({
            data: state.pauseRows[model] ?? state.pauseRow,
            error: null,
          }),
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

  it("explains an empty balance without telling the applicant to buy credit", () => {
    const result = describeAiFailure(
      apiError(402, {
        error: { message: "Insufficient credits. This account never purchased credits." },
      }),
    );
    expect(result.message).toContain("no credit");
    expect(result.message).toContain("backup models");
    expect(result.message).not.toContain("Add credits");
    expect(result.pause).toBe(true);
  });

  it("names today's free-model limit instead of a generic busy message", () => {
    const result = describeAiFailure(
      apiError(429, {
        error: {
          message:
            "Rate limit exceeded: free-models-per-day. Add 10 credits to unlock 1000 free model requests per day",
        },
      }),
    );
    expect(result.message).toContain("free-model limit");
    expect(result.message).toContain("midnight UTC");
    expect(result.message).toContain("nothing was charged");
    expect(result.pause).toBe(true);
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
    state.finishReason = "stop";
    state.failure = null;
    state.freeFailure = null;
    state.freeFailures = {};
    state.googleFailure = null;
    state.models = [];
    state.pauseRow = null;
    state.pauseRows = {};
    state.upserts = [];
    vi.stubEnv("OPENROUTER_API_KEY", `sk-or-v1-${"a".repeat(40)}`);
    vi.stubEnv("GOOGLE_AI_API_KEY", "");
    vi.stubEnv("GEMINI_API_KEY", "");
    vi.stubEnv("GOOGLE_API_KEY", "");
    vi.stubEnv("GEMINI_MODEL", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(["length", "error", "content-filter"])(
    "does not accept partial text after %s",
    async (reason) => {
      state.finishReason = reason;
      await expect(generateWithGemini("system", "prompt")).rejects.toThrow(/declined|stopped/);
      expect(state.models).toHaveLength(1);
    },
  );

  it("uses a free text model first and does not touch the paid model", async () => {
    await expect(generateWithGemini("system", "prompt")).resolves.toBe("ok");
    expect(state.models[0]).toContain(":free");
    expect(state.models).toHaveLength(1);
    expect(state.upserts).toHaveLength(0);
  });

  it("answers on the free model when the paid model has no credit", async () => {
    state.failure = apiError(402, { error: { message: "Insufficient credits" } });
    await expect(generateWithGemini("system", "prompt")).resolves.toBe("ok");
    expect(state.upserts).toHaveLength(0);
  });

  it("steps past a rate-limited free model to the next one", async () => {
    vi.stubEnv("AI_FREE_MODEL", "particle-ai/particle-1:free");
    state.freeFailures = {
      "particle-ai/particle-1:free": apiError(429, {
        error: { message: "particle-ai/particle-1:free is temporarily rate-limited upstream" },
      }),
    };
    await expect(generateWithGemini("system", "prompt")).resolves.toBe("ok");
    expect(state.models[0]).toContain("particle-ai/particle-1:free");
    expect(state.models.length).toBeGreaterThan(1);
    expect(state.upserts).toHaveLength(0);
  });

  it("throws the human message instead of the provider placeholder when every route is busy", async () => {
    state.freeFailure = apiError(429, openRouterBody);
    state.failure = apiError(429, openRouterBody);
    await expect(generateWithGemini("system", "prompt")).rejects.toThrow(
      "AI is busy right now. Wait a minute and try again.",
    );
    expect(state.upserts).toHaveLength(0);
  });

  it("stores the free-model limit when the free and paid routes are exhausted", async () => {
    state.failure = apiError(402, { error: { message: "Insufficient credits" } });
    state.freeFailure = apiError(429, {
      error: { message: "Rate limit exceeded: free-models-per-day" },
    });
    await expect(generateWithGemini("system", "prompt")).rejects.toThrow("free-model limit");
    // The account-wide free limit stops the chain after the first refusal.
    expect(state.models[0]).toContain(":free");
    expect(state.models.length).toBeLessThanOrEqual(2);
    const stored = state.upserts.find((row) => String(row["model_id"]).includes(":free"));
    expect(stored?.["model_id"]).toBe("openrouter:free-models-per-day");
    expect(stored?.["reason"]).toContain("free-model limit");
    expect(typeof stored?.["created_at"]).toBe("string");
  });

  it("drafts on Google when the OpenRouter free limit is spent and the paid model has no credit", async () => {
    vi.stubEnv("GOOGLE_AI_API_KEY", "google-test-key");
    state.failure = apiError(402, { error: { message: "Insufficient credits" } });
    state.freeFailure = apiError(429, {
      error: { message: "Rate limit exceeded: free-models-per-day" },
    });
    await expect(generateWithGemini("system", "prompt")).resolves.toBe("ok");
    expect(state.models[0]).toMatch(/gemini|gemma/iu);
  });

  it("falls back to Google free text models when OpenRouter is busy", async () => {
    vi.stubEnv("GOOGLE_AI_API_KEY", "google-test-key");
    state.freeFailure = apiError(429, openRouterBody);
    state.failure = apiError(429, openRouterBody);
    await expect(generateWithGemini("system", "prompt")).resolves.toBe("ok");
    expect(state.models.some((model) => /gemini|gemma/iu.test(model))).toBe(true);
  });

  it("lets a request through once a billing pause has expired", async () => {
    state.pauseRow = {
      reason: "The AI account is out of credits or over its spend limit.",
      created_at: new Date(Date.now() - 5 * 60_000).toISOString(),
    };
    await expect(generateWithGemini("system", "prompt")).resolves.toBe("ok");
  });

  it("routes a recently paused paid model straight to the free fallback", async () => {
    state.pauseRows = {
      "anthropic/claude-sonnet-5.5": {
        reason: "AI drafting is paused: the AI account has no credit.",
        created_at: new Date().toISOString(),
      },
    };
    await expect(generateWithGemini("system", "prompt")).resolves.toBe("ok");
    expect(state.upserts).toHaveLength(0);
  });

  it("surfaces the stored pause when no model is available", async () => {
    state.pauseRow = {
      reason: "AI drafting has reached today's free-model limit.",
      created_at: new Date().toISOString(),
    };
    await expect(generateWithGemini("system", "prompt")).rejects.toThrow("free-model limit");
  });

  it("does not pause calls for a busy or unauthorized provider", async () => {
    const auth = apiError(401, { message: "No auth credentials found" });
    state.freeFailure = auth;
    state.failure = auth;
    await expect(generateWithGemini("system", "prompt")).rejects.toThrow(
      "rejected the app's API key",
    );
    const busy = apiError(429, openRouterBody);
    state.freeFailure = busy;
    state.failure = busy;
    await expect(generateWithGemini("system", "prompt")).rejects.toThrow("AI is busy");
    const flagged = apiError(403, { error: { message: "Input was flagged by moderation." } });
    state.freeFailure = flagged;
    state.failure = flagged;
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

  it("keeps a daily free-model pause until the next UTC midnight", () => {
    const now = new Date();
    expect(
      aiPauseIsActive({
        reason: "AI drafting has reached today's free-model limit.",
        created_at: now.toISOString(),
      }),
    ).toBe(true);
    const yesterday = new Date(now.getTime() - 36 * 60 * 60_000);
    expect(
      aiPauseIsActive({
        reason: "AI drafting has reached today's free-model limit.",
        created_at: yesterday.toISOString(),
      }),
    ).toBe(false);
  });
});

describe("generateCopilotWithTools failure wiring", () => {
  beforeEach(() => {
    state.finishReason = "stop";
    state.failure = null;
    state.freeFailure = null;
    state.freeFailures = {};
    state.googleFailure = null;
    state.models = [];
    state.pauseRow = null;
    state.pauseRows = {};
    state.upserts = [];
    vi.stubEnv("OPENROUTER_API_KEY", `sk-or-v1-${"a".repeat(40)}`);
    vi.stubEnv("GOOGLE_AI_API_KEY", "");
    vi.stubEnv("GEMINI_API_KEY", "");
    vi.stubEnv("GOOGLE_API_KEY", "");
    vi.stubEnv("GEMINI_MODEL", "");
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

  it("never sends tool work to the text-only OpenRouter free models", async () => {
    state.failure = apiError(402, { error: { message: "Insufficient credits" } });
    await expect(generateCopilotWithTools("system", [], {})).rejects.toThrow("no credit");
    expect(state.models.some((model) => model.includes(":free"))).toBe(false);
    expect(state.upserts).toHaveLength(1);
    expect(state.upserts[0]?.["model_id"]).not.toContain(":free");
  });

  it("uses the paid copilot model first while it has credit", async () => {
    vi.stubEnv("GOOGLE_AI_API_KEY", "google-test-key");
    await expect(generateCopilotWithTools("system", [], {})).resolves.toBe("ok");
    expect(state.models).toHaveLength(1);
    expect(state.models[0]).not.toMatch(/gemini|gemma/iu);
  });

  it("falls back to a tool-capable Google model when the paid model has no credit", async () => {
    vi.stubEnv("GOOGLE_AI_API_KEY", "google-test-key");
    state.failure = apiError(402, { error: { message: "Insufficient credits" } });
    await expect(generateCopilotWithTools("system", [], {})).resolves.toBe("ok");
    expect(state.models.at(-1)).toMatch(/gemini/iu);
    expect(state.models.some((model) => model.includes("gemma"))).toBe(false);
    expect(state.upserts).toHaveLength(1);
  });
});
