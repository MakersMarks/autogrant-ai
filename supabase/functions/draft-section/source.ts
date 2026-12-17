/**
 * Continue a resumable draft job from whichever runtime is alive.
 *
 * The job, its frozen manifest and every finished section live in Postgres, so
 * this function needs only the job id: it claims whatever sections are open,
 * writes each one as it finishes, and reports how much is left. A run that keeps
 * dying is replaceable by another function on a different host.
 *
 * Bundled into index.ts by scripts/build-draft-function.mjs. Edit this file.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { runDraftJob } from "@/lib/drafting/job-ledger";
import {
  assertSectionCharacterLimit,
  buildSectionRequest,
  parseSectionBody,
} from "@/lib/drafting/section-plan";
import { replaceUngroundedFigures } from "@/lib/drafting/figure-grounding";
import { stripInflatedWording } from "@/lib/ai/proposal-policy";
import {
  createSupabaseLedger,
  markJobComplete,
  markJobFailed,
  readJobManifest,
  type LedgerDatabase,
} from "@/lib/drafting/supabase-ledger";

declare const Deno: {
  serve(handler: (request: Request) => Response | Promise<Response>): void;
  env: { get(name: string): string | undefined };
};

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type, apikey",
  "access-control-allow-methods": "POST, OPTIONS",
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "content-type": "application/json" },
  });
}

/**
 * One model call for one section. The paid model is tried first, then the free
 * one, so a section that the primary refuses can still be written. The model
 * that answered is recorded on the row, which is what lets the finished document
 * show whether a handoff changed writer.
 */
/**
 * Every model worth trying, in order: the configured pair first, then free
 * models that answered today. The free catalogue churns — slugs get delisted and
 * providers rate-limit individual models — so a single hard-coded model turns one
 * busy upstream into a failed application, not a slow one.
 */
const FALLBACK_MODELS = [
  "particle-ai/particle-1:free",
  "nvidia/nemotron-3.5-super-vl:free",
  "baidu/ernie-5.5-flash-preview:free",
  "google/gemma-4-26b-a4b-it:free",
  "google/gemma-4-31b-it:free",
  // Reasoning models: at a small token budget they spend it thinking and return
  // nothing, so they sit last, after the models measured to write prose.
  "nvidia/nemotron-3.5-lightning:free",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
];

export function modelChain(env: (name: string) => string | undefined): string[] {
  const configured = [env("AI_DRAFT_MODEL")?.trim(), env("AI_FREE_MODEL")?.trim()];
  return [
    ...new Set(
      [...configured, ...FALLBACK_MODELS].filter((model): model is string => Boolean(model)),
    ),
  ];
}

/** The provider's own words beat "answered 429" when something goes wrong. */
function providerMessage(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const error = (payload as { error?: unknown }).error;
  if (typeof error === "string") return error.slice(0, 200);
  if (error && typeof error === "object") {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") return message.slice(0, 200);
  }
  return "";
}

/**
 * One model call for one section, trying each model in turn. The model that
 * answered is recorded on the row, which is what lets the finished document show
 * whether a handoff changed writer.
 */
/**
 * Google AI Studio's free tier is separate from OpenRouter's, so one vendor's
 * daily cap no longer stops a draft. Model names move; an unknown one answers
 * 404 and the next candidate is tried.
 */
const GEMINI_MODELS = [
  // Measured by the diagnose probe: these answer on this key and each carries its
  // own daily allowance, so one exhausted model does not stop the others.
  "gemini-flash-lite-latest",
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemma-4-31b-it",
  "gemma-4-26b-a4b-it",
  // Best prose, smallest allowance: worth the last call of the day.
  "gemini-flash-latest",
  "gemini-2.5-flash",
];

/**
 * Models worth testing in this order when the allowance has only one request in
 * it: the high-quota candidates that would change capacity, then the one we know
 * answers today.
 */
const GEMINI_PROBE_ORDER = [
  "gemma-4-31b-it",
  "gemma-4-26b-a4b-it",
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-flash-lite-latest",
  "gemini-2.5-flash-lite",
  "gemini-flash-latest",
];

function geminiKeyFromEnv(): string {
  return (
    Deno.env.get("GEMINI_API_KEY")?.trim() ||
    Deno.env.get("GOOGLE_AI_API_KEY")?.trim() ||
    Deno.env.get("GOOGLE_API_KEY")?.trim() ||
    ""
  );
}

/**
 * What this key can call, and — with `probe` — what actually answers. Listing
 * models costs no tokens and no daily requests, so it stays useful after the
 * allowance is spent, which is exactly when the question matters. The probe is
 * one tiny generation per candidate, in the order that would change capacity,
 * and it stops at the first 429 rather than spending a whole allowance on
 * questions already answered.
 */
async function diagnoseGemini(key: string, probe: boolean) {
  const listed = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&key=${encodeURIComponent(key)}`,
    { method: "GET" },
  );
  if (!listed.ok) {
    const detail = await listed.text().catch(() => "");
    return { ok: false, status: listed.status, error: detail.slice(0, 300) };
  }
  const payload = (await listed.json()) as {
    models?: Array<{
      name?: unknown;
      displayName?: unknown;
      inputTokenLimit?: unknown;
      supportedGenerationMethods?: unknown;
    }>;
  };
  const models = (payload.models ?? []).map((model) => {
    const methods = Array.isArray(model.supportedGenerationMethods)
      ? model.supportedGenerationMethods
      : [];
    return {
      name: String(model.name ?? "").replace(/^models\//u, ""),
      displayName: typeof model.displayName === "string" ? model.displayName : "",
      inputTokenLimit: typeof model.inputTokenLimit === "number" ? model.inputTokenLimit : null,
      writes: methods.includes("generateContent"),
    };
  });
  const writable = models.filter((model) => model.writes).map((model) => model.name);
  const result: Record<string, unknown> = {
    ok: true,
    listed: models.length,
    writable,
    gemma: writable.filter((name) => name.startsWith("gemma")),
    chain: GEMINI_MODELS.map((model) => ({ model, listed: writable.includes(model) })),
  };
  if (!probe) return result;
  const tested: Array<Record<string, unknown>> = [];
  for (const model of GEMINI_PROBE_ORDER.filter((name) => writable.includes(name))) {
    const started = Date.now();
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: "Reply with the single word ok." }] }],
          generationConfig: { maxOutputTokens: 8 },
        }),
      },
    );
    const detail = await response.text().catch(() => "");
    tested.push({
      model,
      status: response.status,
      ms: Date.now() - started,
      ...(response.ok ? { answer: detail.slice(0, 80) } : { error: detail.slice(0, 160) }),
    });
    // A spent allowance refuses every model, so stop instead of burning the
    // probe on the rest of the list.
    if (response.status === 429) break;
  }
  result["probe"] = tested;
  return result;
}

async function generateWithGemini(
  system: string,
  prompt: string,
  key: string,
): Promise<{ text: string; model: string } | null> {
  const preferred = Deno.env.get("GEMINI_MODEL")?.trim();
  const models = [...(preferred ? [preferred] : []), ...GEMINI_MODELS];
  for (const model of models) {
    // Gemma models on this endpoint reject a separate system instruction, so the
    // same words go in front of the user turn instead of being dropped.
    const gemma = model.startsWith("gemma");
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...(gemma ? {} : { system_instruction: { parts: [{ text: system }] } }),
          contents: [
            { role: "user", parts: [{ text: gemma ? `${system}\n\n${prompt}` : prompt }] },
          ],
          generationConfig: { maxOutputTokens: 4000 },
        }),
      },
    );
    if (!response.ok) {
      // A 429 means this one model's allowance is spent, not the whole provider's:
      // the next candidate has a separate quota, and a 503 here is a demand spike
      // that clears on its own. Both are worth stepping past.
      await response.text().catch(() => "");
      continue;
    }
    const payload = (await response.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: unknown }> };
        finishReason?: unknown;
      }>;
    };
    const candidate = payload.candidates?.[0];
    const text = (candidate?.content?.parts ?? [])
      .map((part) => (typeof part.text === "string" ? part.text : ""))
      .join("")
      .trim();
    if (candidate?.finishReason === "MAX_TOKENS" || !text) continue;
    return { text, model: `google/${model}` };
  }
  return null;
}

async function generateSection(system: string, prompt: string) {
  // Accept the common aliases: a key saved under a different name looks exactly
  // like a missing key, and the draft fails for a reason nobody can see.
  const geminiKey = geminiKeyFromEnv();
  if (geminiKey) {
    const written = await generateWithGemini(system, prompt, geminiKey);
    if (written) return written;
  }
  const key = Deno.env.get("OPENROUTER_API_KEY")?.trim();
  if (!key)
    throw new Error(
      geminiKey
        ? "Google's free AI allowance did not answer and no OpenRouter key is set for this function."
        : "OPENROUTER_API_KEY is not set for this function.",
    );
  const models = modelChain((name) => Deno.env.get(name));

  let lastError = "The AI provider did not answer.";
  let onlyRateLimits = true;
  // Two passes: a busy free model often clears within seconds, and the whole
  // catalogue rarely fails at once. Only then is the applicant told to wait.
  for (let pass = 0; pass < 2; pass += 1) {
    if (pass > 0) await new Promise((resolve) => setTimeout(resolve, 3000));
    for (const model of models) {
      const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: system },
            { role: "user", content: prompt },
          ],
          max_tokens: 4000,
        }),
      });
      if (response.ok) {
        const payload = (await response.json()) as {
          choices?: Array<{ message?: { content?: unknown }; finish_reason?: unknown }>;
        };
        const choice = payload.choices?.[0];
        const text = choice?.message?.content;
        // A length-capped section is incomplete prose. Saving it as complete would
        // put a cut-off paragraph in the application with no retry, so fail it and
        // let another model (or the same one, later) write it whole.
        if (choice?.finish_reason === "length") {
          lastError = "The AI response was cut off before the section finished.";
          onlyRateLimits = false;
          continue;
        }
        if (typeof text === "string" && text.trim()) return { text: text.trim(), model };
        lastError = "The AI provider returned an empty response.";
        onlyRateLimits = false;
        continue;
      }
      const detail = providerMessage(await response.json().catch(() => null));
      lastError = detail
        ? `The AI provider answered ${response.status}: ${detail}`
        : `The AI provider answered ${response.status}.`;
      // A rejected key or blocked account will refuse every model, so stop early.
      if (response.status === 401 || response.status === 403) throw new Error(lastError);
      // The account's free allowance is gone for the day. No model will answer,
      // so say what happened instead of repeating the provider's sales copy.
      if (/free-models-per-day|free model requests per day/i.test(detail))
        throw new Error(
          "The free AI requests for today are used up. Nothing was saved; the allowance resets at midnight UTC, so try again tomorrow.",
        );
      if (response.status !== 429) onlyRateLimits = false;
    }
  }
  // Nobody wrote the section because every free model was busy. Say that plainly
  // instead of leaking a provider status code the applicant cannot act on.
  if (onlyRateLimits)
    throw new Error(
      "Every free AI model is busy right now. Nothing was saved, so try again in a minute.",
    );
  throw new Error(lastError);
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (request.method !== "POST") return json(405, { error: "Use POST." });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !anonKey) return json(500, { error: "The function is not configured." });

  const authorization = request.headers.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return json(401, { error: "Sign in to continue." });

  const client = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });
  const { data: userData, error: userError } = await client.auth.getUser(
    authorization.replace(/^Bearer\s+/u, ""),
  );
  if (userError || !userData.user) return json(401, { error: "Sign in again to continue." });

  const body = (await request.json().catch(() => null)) as {
    jobId?: unknown;
    action?: unknown;
    probe?: unknown;
  } | null;
  // A read-only capability check for the key this function holds. Model names
  // are not secret and the listing costs nothing, so the answer is safe to
  // return to anyone signed in.
  if (body?.action === "diagnose") {
    const key = geminiKeyFromEnv();
    if (!key) return json(500, { error: "No Gemini key is set for this function." });
    return json(200, await diagnoseGemini(key, body.probe === true));
  }
  const jobId = typeof body?.jobId === "string" ? body.jobId : "";
  if (!jobId) return json(400, { error: "jobId is required." });

  // Ownership is enforced by row-level security: a job belonging to another
  // account simply reads as missing here.
  const manifest = await readJobManifest(client as unknown as LedgerDatabase, jobId);
  if (!manifest) return json(404, { error: "That draft was not found for this account." });

  const store = createSupabaseLedger(client as unknown as LedgerDatabase);
  try {
    const result = await runDraftJob(store, {
      jobId,
      owner: `edge-${crypto.randomUUID().slice(0, 8)}`,
      // One section per invocation: the function's wall-clock limit is 150 s, and
      // five sections plus a model retry does not fit. The caller simply invokes
      // us again for the next one.
      maxSections: 1,
      generate: async (section, alreadyWritten) => {
        const planned = manifest.plan.find((item) => item.idx === section.idx) ?? {
          idx: section.idx,
          title: section.heading,
        };
        const prompt = buildSectionRequest(manifest, planned, alreadyWritten);
        const output = await generateSection(prompt.system, prompt.prompt);
        const content = parseSectionBody(output.text, planned, { rejectOverCharacterLimit: true });
        if (planned.maxCharacters !== undefined) {
          // Grounding can replace a short unsupported number with a longer
          // placeholder. Leave the section open if the final wording won't fit.
          const grounded = replaceUngroundedFigures(content, [manifest.prompt]);
          assertSectionCharacterLimit(planned, stripInflatedWording(grounded.text).text);
        }
        return { content, model: output.model };
      },
    });
    if (result.status === "complete")
      await markJobComplete(client as unknown as LedgerDatabase, jobId);
    return json(200, {
      jobId,
      status: result.status,
      drafted: result.drafted,
      remaining: result.sections.filter((section) => section.status !== "complete").length,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The draft could not continue.";
    await markJobFailed(client as unknown as LedgerDatabase, jobId, message).catch(() => undefined);
    return json(502, { jobId, error: message });
  }
});
