import { streamText, APICallError, stepCountIs, type ToolSet } from "ai";
import {
  createGoogleAiProvider,
  createLovableAiGatewayProvider,
  createOpenRouterProvider,
} from "./gateway.server";

// Proposal drafting and scanned-document transcription reward prose quality and
// image understanding; the copilot rewards reliable tool calling. They are
// tuned separately and can change without a deploy via the model overrides.
const DEFAULT_DRAFT_MODEL = "anthropic/claude-sonnet-5.5";
const DEFAULT_COPILOT_MODEL = "openai/gpt-5.6-terra";
// Lovable's gateway names models differently from OpenRouter, and google/gemini-2.5-flash
// is not in its catalog at all. Keep this id in the gateway's own catalog; the
// credential check fails when it is missing.
const LOVABLE_MODEL = "google/gemini-3.8-flash";

// OpenRouter's `:free` catalogue speaks the standard chat API at no cost with a
// shared daily cap. Free slugs churn, so only live models measured to write
// prose sit here. AI_FREE_MODEL names the first choice; "" disables this chain.
const DEFAULT_FREE_MODELS = [
  "google/gemma-4-31b-it:free",
  "google/gemma-4-26b-a4b-it:free",
  "nvidia/nemotron-3.5-super-vl:free",
  "nvidia/nemotron-3.5-lightning:free",
  "z-ai/glm-5.3:free",
  // Reasoning models spend a small token budget thinking and return nothing, so
  // they sit last, after the models measured to write prose.
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
];

// Google AI Studio's free tier is separate from OpenRouter's, so one vendor's
// daily cap does not stop a draft or a tool call. Model names move; an unknown
// one answers 404 and the next candidate is tried. Each model carries its own
// daily allowance.
const GEMINI_TEXT_MODELS = [
  "gemini-flash-lite-latest",
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemma-4-31b-it",
  "gemma-4-26b-a4b-it",
  "gemini-flash-latest",
  "gemini-2.5-flash",
];

// Only Gemini models call tools here. Gemma models reject a separate system
// instruction and are not the reliable tool-calling choice.
const GEMINI_TOOL_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-flash-lite-latest",
  "gemini-flash-latest",
  "gemini-2.5-flash",
];

/**
 * A single OpenRouter account-wide key: when the daily free allowance is spent
 * every free model answers the same 429, so one row stops the whole chain until
 * the next UTC midnight. The id contains ":free" so existing pause records stay
 * in the same family.
 */
const OPENROUTER_FREE_DAILY_KEY = "openrouter:free-models-per-day";

function freeModelChain(): string[] {
  const configured = process.env["AI_FREE_MODEL"];
  if (configured !== undefined && !configured.trim()) return [];
  const first = configured?.trim();
  return [...new Set([...(first ? [first] : []), ...DEFAULT_FREE_MODELS])];
}

function geminiTextModels(): string[] {
  const configured = process.env["GEMINI_MODEL"]?.trim();
  return [...new Set([...(configured ? [configured] : []), ...GEMINI_TEXT_MODELS])];
}

function geminiToolModels(): string[] {
  const configured = process.env["GEMINI_MODEL"]?.trim();
  return [...new Set([...(configured ? [configured] : []), ...GEMINI_TOOL_MODELS])].filter(
    (model) => !model.startsWith("gemma"),
  );
}

function googleApiKey(): string {
  return (
    process.env["GOOGLE_AI_API_KEY"]?.trim() ||
    process.env["GEMINI_API_KEY"]?.trim() ||
    process.env["GOOGLE_API_KEY"]?.trim() ||
    ""
  );
}

type AiTask = "draft" | "copilot";
type AiProvider =
  | ReturnType<typeof createOpenRouterProvider>
  | ReturnType<typeof createLovableAiGatewayProvider>
  | ReturnType<typeof createGoogleAiProvider>;
type RouteFamily = "google" | "openrouter-free" | "primary";
type AiRoute = {
  provider: AiProvider;
  model: string;
  /** Row id in ai_gateway_state for a paused route. */
  pauseKey: string;
  family: RouteFamily;
  providerName: "openrouter" | "google" | "lovable";
  /** Gemma rejects a separate system instruction, so fold it into the user turn. */
  foldSystem?: boolean;
};

// OpenRouter is preferred because one key reaches the strongest models for each
// task. Lovable's gateway stays as the fallback for deployments that only have
// a Lovable key, where the Gemini Flash model is the supported default.
function resolvePrimaryProvider(task: AiTask): {
  provider: AiProvider;
  model: string;
  providerName: "openrouter" | "lovable";
} | null {
  const modelOverride =
    process.env[task === "draft" ? "AI_DRAFT_MODEL" : "AI_COPILOT_MODEL"]?.trim();
  const openRouterKey = process.env["OPENROUTER_API_KEY"]?.trim();
  if (openRouterKey) {
    return {
      provider: createOpenRouterProvider(openRouterKey),
      model: modelOverride || (task === "draft" ? DEFAULT_DRAFT_MODEL : DEFAULT_COPILOT_MODEL),
      providerName: "openrouter",
    };
  }
  const lovableKey = process.env["LOVABLE_API_KEY"]?.trim();
  if (lovableKey) {
    return {
      provider: createLovableAiGatewayProvider(lovableKey, undefined, {
        baseURL: "https://ai.gateway.lovable.dev",
      }),
      model: modelOverride || LOVABLE_MODEL,
      providerName: "lovable",
    };
  }
  return null;
}

function resolveGoogleProvider(): AiProvider | null {
  const key = googleApiKey();
  return key ? createGoogleAiProvider(key) : null;
}

function googleRoutes(
  provider: AiProvider,
  models: string[],
  foldSystemFor: (model: string) => boolean,
): AiRoute[] {
  return models.map((model) => ({
    provider,
    model,
    pauseKey: `google:${model}`,
    family: "google",
    providerName: "google",
    ...(foldSystemFor(model) ? { foldSystem: true } : {}),
  }));
}

/**
 * Text-only work runs on free models first: Google's free tier, then the
 * OpenRouter free chain, and only then the paid model. Tool work skips the
 * text-only free chain because those models do not call tools reliably; it
 * tries the paid copilot model first and falls back to a tool-capable Gemini.
 */
function buildRoutes(task: AiTask): AiRoute[] {
  const routes: AiRoute[] = [];
  const google = resolveGoogleProvider();
  const primary = resolvePrimaryProvider(task);

  if (task === "draft") {
    if (google) {
      routes.push(
        ...googleRoutes(google, geminiTextModels(), (model) => model.startsWith("gemma")),
      );
    }
    if (primary?.providerName === "openrouter") {
      for (const model of freeModelChain()) {
        routes.push({
          provider: primary.provider,
          model,
          pauseKey: model,
          family: "openrouter-free",
          providerName: "openrouter",
        });
      }
    }
    if (primary) {
      routes.push({
        provider: primary.provider,
        model: primary.model,
        pauseKey: primary.model,
        family: "primary",
        providerName: primary.providerName,
      });
    }
  } else {
    if (primary) {
      routes.push({
        provider: primary.provider,
        model: primary.model,
        pauseKey: primary.model,
        family: "primary",
        providerName: primary.providerName,
      });
    }
    if (google) {
      routes.push(...googleRoutes(google, geminiToolModels(), () => false));
    }
  }
  if (!routes.length) throw new Error("AI is not configured yet.");
  return routes;
}

const AI_FAILURE_FALLBACK = "The AI request failed. Please try again.";
const EMPTY_RESPONSE_MESSAGE = "The AI returned an empty response.";

class IncompleteGenerationError extends Error {
  constructor(reason: string) {
    super(
      reason === "content-filter"
        ? "The provider declined this request. Review the supplied text."
        : "The AI stopped before finishing. Try a shorter section or try again.",
    );
  }
}

class EmptyResponseError extends Error {
  constructor() {
    super(EMPTY_RESPONSE_MESSAGE);
    this.name = "EmptyResponseError";
  }
}

// A provider pause is a circuit breaker, not a permanent lock. A billing pause
// clears itself as soon as credits are added, so a row left over from a failed
// attempt must not keep answering requests after the account is healthy again.
const AI_PAUSE_TTL_MS = 60 * 1000;

/** UTC midnight after the given moment; a spent daily free limit resets then. */
function nextUtcMidnight(moment: number): number {
  const date = new Date(moment);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
}

export function aiPauseIsActive(
  row: { reason?: unknown; created_at?: unknown } | null | undefined,
): boolean {
  if (!row || typeof row.reason !== "string" || !row.reason.trim()) return false;
  const created = typeof row.created_at === "string" ? Date.parse(row.created_at) : Number.NaN;
  // A row with no readable timestamp was written by hand; keep honoring it.
  if (!Number.isFinite(created)) return true;
  // A spent daily free limit resets at midnight UTC, not after one minute.
  if (/free-model limit|free-models-per-day|free model requests for today/iu.test(row.reason)) {
    return Date.now() < nextUtcMidnight(created);
  }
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

/**
 * True when OpenRouter's account-wide daily free allowance is spent. An
 * individual upstream rate limit names one model and is not this error.
 */
function isFreeDailyLimit(error: unknown): boolean {
  if (!APICallError.isInstance(error) || error.statusCode !== 429) return false;
  const detail = providerFacts(error).detail ?? "";
  return /free-models-per-day|free model requests per day/iu.test(detail);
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
      // Reached when no free or backup model answered. The applicant cannot add
      // credit, so do not instruct them to.
      message:
        "AI drafting is paused: the AI account has no credit and the backup models could not answer. Nothing was charged, and saved data is unaffected.",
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

async function storeAiPause(modelId: string, reason: string): Promise<void> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // Refresh created_at so repeated failures extend the breaker window and a
  // later success starts from a clean slate once the window passes.
  const { error } = await supabaseAdmin
    .from("ai_gateway_state")
    .upsert({ model_id: modelId, reason, created_at: new Date().toISOString() });
  if (error) console.error("Could not persist AI access pause");
}

/**
 * The circuit-breaker read, kept in one place for both AI calls. Returns the
 * stored reason while a pause is active, so a caller can skip a paused route.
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

/**
 * Run one request along the task's route list. A busy, delisted or failing
 * model is stepped past so one upstream outage does not fail the request.
 * Billing and daily-limit refusals persist a pause, an auth refusal skips that
 * provider, and a content-policy block stops at once. An empty reply counts as
 * a failure so the next model gets a chance.
 */
async function runAiRoutes(
  task: AiTask,
  run: (provider: AiProvider, route: AiRoute) => Promise<string>,
): Promise<string> {
  const routes = buildRoutes(task);
  const skippedProviders = new Set<string>();
  const skippedFamilies = new Set<RouteFamily>();
  const checkedPause = new Map<string, string | null>();
  const persistedPauses = new Set<string>();
  let lastError: unknown = null;
  let pausedMessage: string | null = null;
  let dailyLimitMessage: string | null = null;

  const readPause = async (key: string): Promise<string | null> => {
    if (!checkedPause.has(key)) checkedPause.set(key, await pausedReason(key));
    return checkedPause.get(key) ?? null;
  };
  const persistPause = async (key: string, message: string): Promise<void> => {
    if (persistedPauses.has(key)) return;
    persistedPauses.add(key);
    await storeAiPause(key, message);
  };

  for (const route of routes) {
    if (skippedProviders.has(route.providerName) || skippedFamilies.has(route.family)) continue;

    if (route.family === "openrouter-free") {
      const paused = await readPause(OPENROUTER_FREE_DAILY_KEY);
      if (paused) {
        pausedMessage ??= paused;
        skippedFamilies.add("openrouter-free");
        continue;
      }
    }
    if (route.family === "primary") {
      const paused = await readPause(route.pauseKey);
      if (paused) {
        pausedMessage ??= paused;
        continue;
      }
    }

    let output: string;
    try {
      output = await run(route.provider, route);
    } catch (error) {
      if (error instanceof IncompleteGenerationError) throw error;
      lastError = error;
      if (route.family === "openrouter-free" && isFreeDailyLimit(error)) {
        const description = describeAiFailure(error);
        await persistPause(OPENROUTER_FREE_DAILY_KEY, description.message);
        pausedMessage = description.message;
        dailyLimitMessage = description.message;
        skippedFamilies.add("openrouter-free");
        continue;
      }
      const description = describeAiFailure(error);
      const status = APICallError.isInstance(error) ? error.statusCode : undefined;
      // A content-policy block is a decision about this request, not a model
      // outage. Do not route the same request around it.
      if (
        status === 403 &&
        /blocked this request under its content policy/iu.test(description.message)
      ) {
        throw new Error(description.message);
      }
      if (description.pause) {
        await persistPause(route.pauseKey, description.message);
        continue;
      }
      if (status === 401 || status === 403) {
        skippedProviders.add(route.providerName);
        continue;
      }
      continue;
    }
    if (output.trim()) return output.trim();
    lastError = new EmptyResponseError();
  }

  // A spent daily free limit has a clear reset time, so it is more useful than
  // a later "no credit" refusal from the paid backup.
  if (dailyLimitMessage) throw new Error(dailyLimitMessage);
  if (lastError !== null) {
    if (lastError instanceof EmptyResponseError) throw lastError;
    throw new Error(describeAiFailure(lastError).message);
  }
  if (pausedMessage) throw new Error(pausedMessage);
  throw new Error(AI_FAILURE_FALLBACK);
}

export async function generateWithGemini(
  system: string,
  prompt: string,
  image?: { data: Uint8Array; mediaType: string },
): Promise<string> {
  return runAiRoutes("draft", async (provider, route) => {
    let failure: unknown;
    const foldedPrompt = route.foldSystem ? `${system}\n\n${prompt}` : prompt;
    const result = streamText({
      model: provider.chatModel(route.model),
      ...(route.foldSystem ? {} : { system }),
      ...(image
        ? {
            messages: [
              {
                role: "user" as const,
                content: [
                  { type: "text" as const, text: foldedPrompt },
                  { type: "image" as const, image: image.data, mediaType: image.mediaType },
                ],
              },
            ],
          }
        : { prompt: foldedPrompt }),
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
    const reason = await result.finishReason;
    if (reason === "length" || reason === "error" || reason === "content-filter") {
      throw new IncompleteGenerationError(reason);
    }
    return output;
  });
}

export async function generateCopilotWithTools(
  system: string,
  messages: Array<{ role: "user" | "assistant"; content: string }>,
  tools: ToolSet,
): Promise<string> {
  return runAiRoutes("copilot", async (provider, route) => {
    let failure: unknown;
    const result = streamText({
      model: provider.chatModel(route.model),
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
}
