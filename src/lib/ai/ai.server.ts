import { streamText, APICallError, stepCountIs, type ToolSet } from "ai";
import { createLovableAiGatewayProvider, createOpenRouterProvider } from "./gateway.server";

// Proposal drafting and scanned-document transcription reward prose quality and
// image understanding; the copilot rewards reliable tool calling. They are
// tuned separately and can change without a deploy via the model overrides.
const DEFAULT_DRAFT_MODEL = "anthropic/claude-sonnet-5.5";
const DEFAULT_COPILOT_MODEL = "openai/gpt-5.6-terra";
// Lovable's gateway names models differently from OpenRouter, and google/gemini-2.5-flash
// is not in its catalog at all. Keep this id in the gateway's own catalog; the
// credential check fails when it is missing.
const LOVABLE_MODEL = "google/gemini-3.8-flash";

// This deployment runs on an OpenRouter account without purchased credits, so
// the paid models answer 402 on every request. OpenRouter's `:free` catalogue
// speaks the same API at no cost with a daily cap, so drafting falls back to
// those before it gives up. The free catalogue churns — slugs get delisted and
// providers rate-limit one model at a time — so one busy upstream must not fail
// the request. AI_FREE_MODEL names the first choice; "" disables the fallback.
const DEFAULT_FREE_MODELS = [
  "particle-ai/particle-1:free",
  "nvidia/nemotron-3.5-super-vl:free",
  "baidu/ernie-5.5-flash-preview:free",
  "google/gemma-4-26b-a4b-it:free",
  "google/gemma-4-31b-it:free",
  // Reasoning models spend a small token budget thinking and return nothing, so
  // they sit last, after the models measured to write prose.
  "nvidia/nemotron-3.5-lightning:free",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
];

function freeModelChain(): string[] {
  const configured = process.env["AI_FREE_MODEL"];
  if (configured !== undefined && !configured.trim()) return [];
  const first = configured?.trim();
  return [...new Set([...(first ? [first] : []), ...DEFAULT_FREE_MODELS])];
}

type AiTask = "draft" | "copilot";

// OpenRouter is preferred because one key reaches the strongest models for each
// task. Lovable's gateway stays as the fallback for deployments that only have
// a Lovable key, where the Gemini Flash model is the supported default.
function resolveAiProvider(task: AiTask) {
  const modelOverride =
    process.env[task === "draft" ? "AI_DRAFT_MODEL" : "AI_COPILOT_MODEL"]?.trim();
  const openRouterKey = process.env["OPENROUTER_API_KEY"]?.trim();
  if (openRouterKey) {
    return {
      provider: createOpenRouterProvider(openRouterKey),
      model: modelOverride || (task === "draft" ? DEFAULT_DRAFT_MODEL : DEFAULT_COPILOT_MODEL),
      // Lovable's gateway catalogue has no free tier, so only OpenRouter gets
      // fallback models.
      freeModels: freeModelChain(),
    };
  }
  const lovableKey = process.env["LOVABLE_API_KEY"]?.trim();
  if (lovableKey) {
    return {
      provider: createLovableAiGatewayProvider(lovableKey, undefined, {
        baseURL: "https://ai.gateway.lovable.dev",
      }),
      model: modelOverride || LOVABLE_MODEL,
      freeModels: [] as string[],
    };
  }
  throw new Error("AI is not configured yet.");
}

const AI_FAILURE_FALLBACK = "The AI request failed. Please try again.";

// A provider pause is a circuit breaker, not a permanent lock. A billing pause
// clears itself as soon as credits are added, so a row left over from a failed
// attempt must not keep answering requests after the account is healthy again.
const AI_PAUSE_TTL_MS = 60 * 1000;

export function aiPauseIsActive(
  row: { reason?: unknown; created_at?: unknown } | null | undefined,
): boolean {
  if (!row || typeof row.reason !== "string" || !row.reason.trim()) return false;
  const created = typeof row.created_at === "string" ? Date.parse(row.created_at) : Number.NaN;
  // A row with no readable timestamp was written by hand; keep honoring it.
  if (!Number.isFinite(created)) return true;
  return Date.now() - created < AI_PAUSE_TTL_MS;
}

// Providers answer with bodies like {"error":{"message":"Provider returned
// error"}} when an upstream model refuses, and that sentence tells the
// applicant nothing. The HTTP status is the dependable signal, so it drives the
// message; a provider's own wording is used only when it adds real information.
/**
 * The provider's own error body, read once: the human-readable reason (skipping
 * the "Provider returned error" placeholder whose real text is in
 * metadata.raw) and, for a 402, whether the cap is on the key or the account.
 */
function providerFacts(error: APICallError): { detail: string | null; limitSource: string | null } {
  if (!error.responseBody) return { detail: null, limitSource: null };
  try {
    const body = JSON.parse(error.responseBody);
    const candidates = [body?.message, body?.error?.message, body?.error?.metadata?.raw];
    let detail: string | null = null;
    for (const candidate of candidates) {
      if (typeof candidate !== "string") continue;
      const text = candidate.trim();
      if (!text || text.length > 240) continue;
      if (/^provider returned error$/iu.test(text)) continue;
      if (text.startsWith("<")) continue;
      detail = text;
      break;
    }
    const source = body?.error?.metadata?.limit_source ?? body?.metadata?.limit_source;
    return { detail, limitSource: typeof source === "string" ? source : null };
  } catch {
    return { detail: null, limitSource: null };
  }
}

/** True when the paid model refused for billing or quota reasons, so the free model is worth trying. */
function shouldFallBackToFree(error: unknown): boolean {
  if (!APICallError.isInstance(error)) return false;
  if (error.statusCode === 402) return true;
  if (error.statusCode !== 429) return false;
  const detail = providerFacts(error).detail ?? "";
  return /free-models-per-day|insufficient credits|free model/iu.test(detail);
}

/**
 * One human sentence for an AI failure, plus whether the provider told us to
 * stop calling it (a rejected account or an empty balance), which the caller
 * persists as an access pause.
 */
export function describeAiFailure(error: unknown): { message: string; pause: boolean } {
  const status = APICallError.isInstance(error) ? error.statusCode : undefined;
  if (status === 401) {
    return {
      message:
        "The AI provider rejected the app's API key. Check the AI key in the deployment settings, then try again.",
      pause: false,
    };
  }
  if (status === 402) {
    return {
      // Reached when there is no free fallback, or when the free model also
      // refused. The applicant cannot add credit, so do not instruct them to.
      message:
        "AI drafting is paused: the AI account has no credit and the free fallback could not answer. Nothing was charged, and saved data is unaffected.",
      pause: true,
    };
  }
  if (status === 429) {
    if (APICallError.isInstance(error)) {
      const detail = providerFacts(error).detail ?? "";
      if (/free-models-per-day|free model/iu.test(detail)) {
        return {
          message:
            "AI drafting has reached today's free-model limit. It resets at midnight UTC and nothing was charged in the meantime.",
          pause: true,
        };
      }
    }
    return { message: "AI is busy right now. Wait a minute and try again.", pause: false };
  }
  if (status === 403) {
    // 403 covers key permissions, guardrails, moderation and budget limits. A
    // content block must not pause the model until someone clears a row, and
    // telling the applicant to check the key would be wrong for a policy block.
    const detail = APICallError.isInstance(error) ? providerFacts(error).detail : null;
    if (
      detail &&
      /moderation|content policy|policy violation|flagged|guardrail|safety/iu.test(detail)
    ) {
      return {
        message:
          "The AI provider blocked this request under its content policy. Rephrase the request and try again.",
        pause: false,
      };
    }
    return {
      message: detail
        ? `The AI provider refused this request: ${detail}`
        : "The AI provider refused this request. Check the AI key and account status, then try again.",
      pause: false,
    };
  }
  if (status === 404) {
    return {
      message: "The selected AI model is not available. Check the AI model setting for this app.",
      pause: false,
    };
  }
  if (status === 408 || status === 504) {
    return {
      message: "The AI provider took too long to answer. Try again in a moment.",
      pause: false,
    };
  }
  if (typeof status === "number" && status >= 500) {
    return {
      message: "The AI provider had a temporary problem. Try again in a moment.",
      pause: false,
    };
  }
  if (APICallError.isInstance(error)) {
    // The SDK wraps a failed fetch in an APICallError with no status and a
    // "Cannot connect to API: …" message, so the connection case has to be
    // recognised here rather than by catching a raw TypeError.
    if (error.statusCode === undefined && /cannot connect to api/iu.test(error.message)) {
      return {
        message: "Could not reach the AI provider. Check your connection and try again.",
        pause: false,
      };
    }
    const detail = providerFacts(error).detail;
    // Some upstream rate limits arrive wrapped in a 400. The raw text names the
    // rate limit, so answer with the same human busy message instead of jargon.
    if (detail && /rate.?limit/iu.test(detail)) {
      return { message: "AI is busy right now. Wait a minute and try again.", pause: false };
    }
    return detail
      ? { message: `The AI provider said: ${detail}`, pause: false }
      : { message: AI_FAILURE_FALLBACK, pause: false };
  }
  if (error instanceof TypeError) {
    return {
      message: "Could not reach the AI provider. Check your connection and try again.",
      pause: false,
    };
  }
  return { message: AI_FAILURE_FALLBACK, pause: false };
}

/**
 * One failure path for both AI calls: translate, persist an access pause when
 * the provider says the account itself cannot answer, then throw the human
 * message. Keeping this in one place means the pause policy cannot drift
 * between drafting and the copilot.
 */
async function failAiRequest(failure: unknown, model: string): Promise<never> {
  const { message, pause } = describeAiFailure(failure);
  if (pause) {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Refresh created_at so repeated failures extend the breaker window and a
    // later success starts from a clean slate once the window passes.
    const { error } = await supabaseAdmin
      .from("ai_gateway_state")
      .upsert({ model_id: model, reason: message, created_at: new Date().toISOString() });
    if (error) console.error("Could not persist AI access pause");
  }
  throw new Error(message);
}

/**
 * The circuit-breaker read, kept in one place for both AI calls. Returns the
 * stored reason while a pause is active, so a caller can fall back instead of
 * failing outright.
 */
async function pausedReason(model: string): Promise<string | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: blocked, error } = await supabaseAdmin
    .from("ai_gateway_state")
    .select("reason, created_at")
    .eq("model_id", model)
    .maybeSingle();
  if (error) throw new Error("AI access status could not be checked.");
  return blocked && aiPauseIsActive(blocked) ? String(blocked.reason) : null;
}

type AiProvider = ReturnType<typeof resolveAiProvider>["provider"];

/**
 * A rate limit, a delisted slug or a provider outage on one free model says
 * nothing about the next one, so the chain steps past it. A rejected key or a
 * policy block stops the chain, because every model would answer the same.
 */
function shouldTryNextFreeModel(error: unknown): boolean {
  if (!APICallError.isInstance(error)) return false;
  const status = error.statusCode;
  if (status === 429 || status === 404 || status === 408 || status === 504) return true;
  return typeof status === "number" && status >= 500;
}

/**
 * Run one request against the configured model, then against the free models
 * when the configured model refuses for billing or quota reasons. A 402 from the
 * paid model is not something an applicant can fix, so it must not end the
 * request while a zero-cost model can still answer.
 */
async function runWithFreeFallback(
  task: AiTask,
  run: (provider: AiProvider, model: string) => Promise<string>,
): Promise<string> {
  const { provider, model, freeModels } = resolveAiProvider(task);
  const primaryPaused = await pausedReason(model);
  if (!primaryPaused) {
    try {
      return await run(provider, model);
    } catch (error) {
      if (!freeModels.length || !shouldFallBackToFree(error)) await failAiRequest(error, model);
    }
  }
  if (!freeModels.length) throw new Error(primaryPaused ?? "AI is unavailable right now.");
  let lastError: unknown = null;
  let everyFreeModelPaused = true;
  for (const freeModel of freeModels) {
    const freePaused = await pausedReason(freeModel);
    if (freePaused) {
      lastError ??= new Error(freePaused);
      continue;
    }
    everyFreeModelPaused = false;
    try {
      return await run(provider, freeModel);
    } catch (error) {
      lastError = error;
      if (shouldTryNextFreeModel(error)) continue;
      await failAiRequest(error, freeModel);
    }
  }
  // A stored pause is already the human sentence, so it is thrown as it stands.
  if (everyFreeModelPaused && lastError instanceof Error) throw lastError;
  // Every free model refused. The last failure carries the honest reason, and
  // its pause row is what stops the next request from repeating the same walk.
  await failAiRequest(
    lastError ?? new Error("AI is unavailable right now."),
    freeModels[freeModels.length - 1]!,
  );
  throw new Error("AI is unavailable right now.");
}

export async function generateWithGemini(
  system: string,
  prompt: string,
  image?: { data: Uint8Array; mediaType: string },
): Promise<string> {
  const text = await runWithFreeFallback("draft", async (provider, model) => {
    let failure: unknown;
    const result = streamText({
      model: provider.chatModel(model),
      system,
      ...(image
        ? {
            messages: [
              {
                role: "user" as const,
                content: [
                  { type: "text" as const, text: prompt },
                  { type: "image" as const, image: image.data, mediaType: image.mediaType },
                ],
              },
            ],
          }
        : { prompt }),
      maxRetries: 0,
      onError: ({ error }) => {
        failure = error;
      },
    });
    let output = "";
    try {
      output = await result.text;
    } catch (e) {
      failure ??= e;
    }
    if (failure) throw failure;
    return output;
  });
  if (!text.trim()) throw new Error("The AI returned an empty response.");
  return text.trim();
}

export async function generateCopilotWithTools(
  system: string,
  messages: Array<{ role: "user" | "assistant"; content: string }>,
  tools: ToolSet,
): Promise<string> {
  const text = await runWithFreeFallback("copilot", async (provider, model) => {
    let failure: unknown;
    const result = streamText({
      model: provider.chatModel(model),
      system,
      messages,
      tools,
      stopWhen: stepCountIs(5),
      maxRetries: 0,
      onError: ({ error }) => {
        failure = error;
      },
    });
    let output = "";
    try {
      output = await result.text;
    } catch (error) {
      failure ??= error;
    }
    if (failure) throw failure;
    return output;
  });
  if (!text.trim()) throw new Error("The AI returned an empty response.");
  return text.trim();
}
