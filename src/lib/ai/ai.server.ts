import { streamText, APICallError, stepCountIs, type ToolSet } from "ai";
import { createLovableAiGatewayProvider, createOpenRouterProvider } from "./gateway.server";

// Proposal drafting and scanned-document transcription reward prose quality and
// image understanding; the copilot rewards reliable tool calling. They are
// tuned separately and can change without a deploy via the model overrides.
const DEFAULT_DRAFT_MODEL = "anthropic/claude-sonnet-5.5";
const DEFAULT_COPILOT_MODEL = "openai/gpt-5.6-terra";
const LOVABLE_MODEL = "google/gemini-2.5-flash";

type AiTask = "draft" | "copilot";

// OpenRouter is preferred because one key reaches the strongest models for each
// task. Lovable's gateway stays as the fallback for deployments that only have
// a Lovable key, where the Gemini Flash model is the supported default.
function resolveAiProvider(task: AiTask) {
  const modelOverride = process.env[
    task === "draft" ? "AI_DRAFT_MODEL" : "AI_COPILOT_MODEL"
  ]?.trim();
  const openRouterKey = process.env["OPENROUTER_API_KEY"]?.trim();
  if (openRouterKey) {
    return {
      provider: createOpenRouterProvider(openRouterKey),
      model: modelOverride || (task === "draft" ? DEFAULT_DRAFT_MODEL : DEFAULT_COPILOT_MODEL),
    };
  }
  const lovableKey = process.env["LOVABLE_API_KEY"]?.trim();
  if (lovableKey) {
    return {
      provider: createLovableAiGatewayProvider(lovableKey, undefined, {
        baseURL: "https://ai.gateway.lovable.dev",
      }),
      model: modelOverride || LOVABLE_MODEL,
    };
  }
  throw new Error("AI is not configured yet.");
}

export async function generateWithGemini(
  system: string,
  prompt: string,
  image?: { data: Uint8Array; mediaType: string },
): Promise<string> {
  const { provider, model } = resolveAiProvider("draft");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: blocked, error: stateError } = await supabaseAdmin
    .from("ai_gateway_state")
    .select("reason")
    .eq("model_id", model)
    .maybeSingle();
  if (stateError) throw new Error("AI access status could not be checked.");
  if (blocked) throw new Error(blocked.reason);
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
  let text = "";
  try {
    text = await result.text;
  } catch (e) {
    failure ??= e;
  }
  if (failure) {
    const status = APICallError.isInstance(failure) ? failure.statusCode : undefined;
    let message = "The AI request failed. Please try again.";
    if (APICallError.isInstance(failure) && failure.responseBody) {
      try {
        const body = JSON.parse(failure.responseBody);
        const safe = body.message ?? body.error?.message;
        if (typeof safe === "string") message = safe;
      } catch {
        /* Non-JSON errors must not leak raw HTML. */
      }
    }
    if (status === 402 || status === 403) {
      const { error } = await supabaseAdmin
        .from("ai_gateway_state")
        .upsert({ model_id: model, reason: message });
      if (error) console.error("Could not persist AI access pause");
    }
    if (status === 429 && message === "The AI request failed. Please try again.")
      message = "AI is busy. Wait before starting a fresh request.";
    throw new Error(message);
  }
  if (!text.trim()) throw new Error("The AI returned an empty response.");
  return text.trim();
}

export async function generateCopilotWithTools(
  system: string,
  messages: Array<{ role: "user" | "assistant"; content: string }>,
  tools: ToolSet,
): Promise<string> {
  const { provider, model } = resolveAiProvider("copilot");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: blocked, error: stateError } = await supabaseAdmin
    .from("ai_gateway_state")
    .select("reason")
    .eq("model_id", model)
    .maybeSingle();
  if (stateError) throw new Error("AI access status could not be checked.");
  if (blocked) throw new Error(blocked.reason);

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
  let text = "";
  try {
    text = await result.text;
  } catch (error) {
    failure ??= error;
  }
  if (failure) {
    const status = APICallError.isInstance(failure) ? failure.statusCode : undefined;
    let message = "The AI request failed. Please try again.";
    if (APICallError.isInstance(failure) && failure.responseBody) {
      try {
        const body = JSON.parse(failure.responseBody);
        const safe = body.message ?? body.error?.message;
        if (typeof safe === "string") message = safe;
      } catch {
        // Non-JSON errors must not leak raw HTML.
      }
    }
    if (status === 402 || status === 403) {
      const { error } = await supabaseAdmin.from("ai_gateway_state").upsert({
        model_id: model,
        reason: message,
      });
      if (error) console.error("Could not persist AI access pause");
    }
    if (status === 429 && message === "The AI request failed. Please try again.")
      message = "AI is busy. Wait before starting a fresh request.";
    throw new Error(message);
  }
  if (!text.trim()) throw new Error("The AI returned an empty response.");
  return text.trim();
}
