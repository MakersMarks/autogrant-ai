import { createOpenAICompatible } from "@ai-sdk/openai-compatible";

import { createLovableAiGatewayRunIdFetch } from "./run-id.server";
export {
  createLovableAiGatewayRunIdFetch,
  getLovableAiGatewayRunId,
  getLovableAiGatewayResponseHeaders,
  withLovableAiGatewayRunIdHeader,
} from "./run-id.server";

export function createOpenRouterProvider(openRouterApiKey: string) {
  return createOpenAICompatible({
    name: "openrouter",
    baseURL: "https://openrouter.ai/api/v1",
    apiKey: openRouterApiKey,
    headers: {
      "HTTP-Referer": "https://makersmarks-autogrant-ai.jeremiahdaniels95.workers.dev",
      "X-Title": "AutoGrant AI",
    },
  });
}

export function createGoogleAiProvider(googleApiKey: string) {
  // Google AI Studio's OpenAI-compatible endpoint speaks the same chat API as
  // OpenRouter, including tool calls and image input.
  return createOpenAICompatible({
    name: "google-ai",
    baseURL: "https://generativelanguage.googleapis.com/v1beta/openai",
    apiKey: googleApiKey,
  });
}

export function createLovableAiGatewayProvider(
  lovableApiKey: string,
  initialRunId: string | undefined,
  options: { baseURL: string; structuredOutputs?: boolean },
) {
  const runIdFetch = createLovableAiGatewayRunIdFetch(initialRunId);

  const provider = createOpenAICompatible({
    name: "lovable",
    baseURL: `${options.baseURL.replace(/\/+$/, "").replace(/\/v1$/, "")}/v1`,
    supportsStructuredOutputs: options?.structuredOutputs ?? false,
    headers: {
      "Lovable-API-Key": lovableApiKey,
      "X-Lovable-AIG-SDK": "vercel-ai-sdk",
    },
    fetch: runIdFetch.fetch,
  });

  return Object.assign(provider, {
    getRunId: runIdFetch.getRunId,
    waitForRunId: runIdFetch.waitForRunId,
  });
}
