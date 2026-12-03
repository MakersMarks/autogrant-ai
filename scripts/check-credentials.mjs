#!/usr/bin/env node
/**
 * Credential doctor for AutoGrant.
 *
 * Every AI and data feature in this app is gated by one of three credential
 * groups. When one is missing or wrong the failure shows up much later, as a
 * vague "AI request failed" or "Missing Supabase environment variable" toast,
 * so this walks the groups in the order they gate the app and reports what is
 * present, well-formed and actually accepted by the provider.
 *
 * Rules:
 * - Never print a secret value. Only presence, length, and provider answers.
 * - Free identity checks run by default; `--live` adds one minimal model call
 *   (a few tokens) because a model catalog alone cannot prove an AI key.
 * - Read-only: no rows are written, no keys are stored.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
export const LOVABLE_BASE_URL = "https://ai.gateway.lovable.dev";

// Must match src/lib/ai/ai.server.ts. Both ids exist in OpenRouter's catalog.
export const DEFAULT_DRAFT_MODEL = "anthropic/claude-sonnet-5.5";
export const DEFAULT_COPILOT_MODEL = "openai/gpt-5.6-terra";
// Lovable's gateway names models differently from OpenRouter (for example
// claude-sonnet-5-5, not claude-sonnet-5.5), so this is a Lovable-catalog id.
// The previous default, google/gemini-2.5-flash, is not in that catalog at all.
export const LOVABLE_FALLBACK_MODEL = "google/gemini-3.8-flash";

const SUPABASE_PROJECT_URL = /^https:\/\/([a-z0-9]{20})\.supabase\.co$/u;
const OPENROUTER_KEY = /^sk-or-v1-[A-Za-z0-9_-]{20,}$/u;
const REQUEST_TIMEOUT_MS = 20_000;
const GROUP_ORDER = ["openrouter", "lovable", "supabase"];

// Node built-ins are used only for the CLI's env files. runCredentialChecks
// takes an injected fetch, so tests never touch the network or the disk.
export function readEnvFile(path) {
  if (!existsSync(path)) return {};
  const values = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/u)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/u.exec(line);
    if (!match) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[match[1]] = value;
  }
  return values;
}

/** Same precedence the app uses locally: `.env`, then `.env.local`, then the real environment. */
export function loadEnv({ env = process.env, readFile = readEnvFile, cwd = process.cwd() } = {}) {
  return {
    ...readFile(resolve(cwd, ".env")),
    ...readFile(resolve(cwd, ".env.local")),
    ...env,
  };
}

function value(env, name) {
  const raw = env?.[name];
  return typeof raw === "string" ? raw.trim() : "";
}

// A public check reads a model catalog that needs no credential; it must not
// inflate the "passed" count when nothing is configured yet.
function check(name, status, detail, isPublic = false) {
  return isPublic ? { name, status, detail, public: true } : { name, status, detail };
}

// A credential pasted out of a dashboard can carry a character that is not part
// of it. The provider then rejects the whole value (Supabase answers "Invalid
// API key"), which reads like a rotated key rather than a one-character typo.
function pasteArtifactCheck(name, issues, cleanDescription) {
  return check(
    name,
    "fail",
    `the saved value ${issues.join(" and ")}; delete that and save it again${
      cleanDescription ? ` — the rest is ${cleanDescription}` : ""
    }`,
  );
}

function asSentence(text) {
  return /[.!?]$/u.test(text) ? text : `${text}.`;
}

export function supabaseProjectRef(url) {
  const match = SUPABASE_PROJECT_URL.exec(
    String(url ?? "")
      .trim()
      .replace(/\/+$/u, ""),
  );
  return match ? match[1] : null;
}

export function jwtClaims(token) {
  const parts = String(token ?? "").split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = Buffer.from(parts[1], "base64url").toString("utf8");
    const claims = JSON.parse(payload);
    return claims && typeof claims === "object" ? claims : null;
  } catch {
    return null;
  }
}

/**
 * publishable | secret | legacy-anon | legacy-service-role | legacy-jwt | unknown | missing
 *
 * The kind decides where a value is allowed to live: a secret key in a `VITE_`
 * variable ships to the browser, and a publishable key in the service-role slot
 * silently loses admin access.
 */
export function supabaseKeyKind(key) {
  const trimmed = String(key ?? "").trim();
  if (!trimmed) return "missing";
  if (trimmed.startsWith("sb_publishable_")) return "publishable";
  if (trimmed.startsWith("sb_secret_")) return "secret";
  const claims = jwtClaims(trimmed);
  if (claims) {
    if (claims.role === "service_role") return "legacy-service-role";
    if (claims.role === "anon") return "legacy-anon";
    return "legacy-jwt";
  }
  return "unknown";
}

/**
 * Separates a key from characters a paste dragged along: a stray leading ".",
 * a "Bearer " prefix, or a line break. The app trims whitespace only, so a
 * value with an artifact fails at the provider; the checker names the artifact
 * and tests the cleaned key so the fix is a character, not a rotated key.
 */
export function normalizeSupabaseKeyPaste(key) {
  let value = String(key ?? "").trim();
  const issues = [];
  const artifacts = [
    { pattern: /^Bearer\s+/iu, description: 'starts with "Bearer "' },
    { pattern: /^\.+/u, description: 'starts with a stray "."' },
  ];
  for (const artifact of artifacts) {
    if (!artifact.pattern.test(value)) continue;
    value = value.replace(artifact.pattern, "");
    issues.push(artifact.description);
  }
  if (/\s/u.test(value)) {
    value = value.replace(/\s+/gu, "");
    issues.push("contains whitespace");
  }
  return { value: value.trim(), issues };
}

/**
 * The app's Supabase clients send new-format keys (`sb_publishable_…`,
 * `sb_secret_…`) in `apikey` only and delete the Bearer header. A secret key on
 * `Authorization` is rejected by PostgREST and the auth admin API, so sending
 * both would report a false failure for the key the user actually has. Legacy
 * JWT keys still need both headers.
 */
export function supabaseAuthHeaders(key) {
  const trimmed = String(key ?? "").trim();
  const kind = supabaseKeyKind(trimmed);
  if (kind === "legacy-anon" || kind === "legacy-service-role" || kind === "legacy-jwt") {
    return { apikey: trimmed, Authorization: `Bearer ${trimmed}` };
  }
  return { apikey: trimmed };
}

export function modelEntries(payload) {
  const data = payload?.data;
  return Array.isArray(data) ? data.filter((entry) => entry && typeof entry.id === "string") : [];
}

export function findModel(payload, id) {
  return modelEntries(payload).find((entry) => entry.id === id) ?? null;
}

// Lovable lists modalities under `modalities.input`; OpenRouter uses
// `architecture.input_modalities`. Reading only one shape reports the other
// provider's vision models as text-only.
export function modelSupportsImage(entry) {
  const lovable = entry?.modalities?.input;
  if (Array.isArray(lovable)) return lovable.includes("image");
  const openRouter = entry?.architecture?.input_modalities;
  if (Array.isArray(openRouter)) return openRouter.includes("image");
  return false;
}

export function modelContextWindow(entry) {
  const size = entry?.context_window ?? entry?.context_length;
  return Number.isFinite(size) ? size : null;
}

async function requestJson(url, init, fetchImpl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const started = Date.now();
  try {
    const response = await fetchImpl(url, { ...init, signal: controller.signal });
    const text = await response.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    return { status: response.status, ok: response.ok, body, text, ms: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

function providerMessage(body, fallback) {
  const message = body?.error?.message ?? body?.message ?? body?.title;
  return typeof message === "string" && message.trim() ? message.trim().slice(0, 200) : fallback;
}

async function describeOpenRouterKey(env, fetchImpl, live) {
  const checks = [];
  const key = value(env, "OPENROUTER_API_KEY");
  const draftModel = value(env, "AI_DRAFT_MODEL") || DEFAULT_DRAFT_MODEL;
  const copilotModel = value(env, "AI_COPILOT_MODEL") || DEFAULT_COPILOT_MODEL;

  if (!key) {
    checks.push(check("OPENROUTER_API_KEY", "fail", "not set"));
  } else {
    checks.push(check("OPENROUTER_API_KEY", "pass", `set (${key.length} characters)`));
    checks.push(
      OPENROUTER_KEY.test(key)
        ? check("key format", "pass", "looks like an OpenRouter key (sk-or-v1-…)")
        : check(
            "key format",
            "warn",
            "does not match sk-or-v1-…; OpenRouter may still accept an older key format",
          ),
    );
    try {
      const response = await requestJson(
        `${OPENROUTER_BASE_URL}/key`,
        { headers: { Authorization: `Bearer ${key}` } },
        fetchImpl,
      );
      if (response.status === 200) {
        const data = response.body?.data ?? {};
        // `limit` is a key-level spend cap, not the account balance. Reporting
        // "free tier, $100, $100 left" reads like $100 of available credits,
        // which is the opposite of a free-tier account: it has no purchased
        // credits at all, and every paid model answers 402.
        const limit = Number.isFinite(data.limit)
          ? `key spend limit $${data.limit}`
          : "no key spend limit";
        const remaining = Number.isFinite(data.limit_remaining)
          ? `$${data.limit_remaining} left on the key`
          : "no key limit";
        const usage = Number.isFinite(data.usage) ? `$${data.usage} used` : "usage unknown";
        const tier = data.is_free_tier
          ? "free tier, no purchased credits (paid models return 402)"
          : "paid account";
        checks.push(
          Object.keys(data).length > 0
            ? check(
                "key identity",
                "pass",
                `${data.label ? `"${data.label}", ` : ""}${tier}, ${limit}, ${remaining}, ${usage}`,
              )
            : check(
                "key identity",
                "fail",
                "the endpoint returned 200 without key details; a proxy or captive portal may have answered",
              ),
        );
      } else if (response.status === 401 || response.status === 403) {
        checks.push(
          check(
            "key identity",
            "fail",
            `OpenRouter rejected the key (${response.status}: ${providerMessage(response.body, "unauthorized")})`,
          ),
        );
      } else {
        checks.push(
          check("key identity", "fail", `unexpected ${response.status} from /api/v1/key`),
        );
      }
    } catch (error) {
      checks.push(
        check("key identity", "fail", `could not reach OpenRouter: ${error.message ?? error}`),
      );
    }
  }

  // The catalog is public, so a bad model override can be caught without a key.
  let draftEntry = null;
  let catalogState = "unknown";
  try {
    const catalog = await requestJson(`${OPENROUTER_BASE_URL}/models`, {}, fetchImpl);
    if (catalog.status === 200) {
      const total = modelEntries(catalog.body).length;
      draftEntry = findModel(catalog.body, draftModel);
      catalogState = draftEntry ? "available" : "missing";
      const copilotEntry = findModel(catalog.body, copilotModel);
      checks.push(
        draftEntry
          ? check(
              "draft model",
              modelSupportsImage(draftEntry) ? "pass" : "warn",
              `${draftModel} is in the catalog (${total} models)${
                modelSupportsImage(draftEntry) ? "" : ", but it does not accept image input"
              }`,
              true,
            )
          : check(
              "draft model",
              "fail",
              `${draftModel} is not in OpenRouter's catalog; set AI_DRAFT_MODEL to one that is`,
              true,
            ),
      );
      checks.push(
        copilotEntry
          ? check("copilot model", "pass", `${copilotModel} is in the catalog`, true)
          : check(
              "copilot model",
              "fail",
              `${copilotModel} is not in OpenRouter's catalog; set AI_COPILOT_MODEL to one that is`,
              true,
            ),
      );
    } else {
      checks.push(check("model catalog", "warn", `could not list models (HTTP ${catalog.status})`));
    }
  } catch (error) {
    checks.push(check("model catalog", "warn", `could not reach OpenRouter: ${error.message}`));
  }

  if (!key) {
    // Nothing to call; the missing-value line above is the whole answer.
  } else if (live) {
    if (catalogState !== "available") {
      checks.push(
        check(
          "live draft call",
          "skip",
          catalogState === "missing"
            ? "skipped because the draft model is not in the catalog"
            : "skipped because the model catalog could not be read",
        ),
      );
    } else {
      try {
        const response = await requestJson(
          `${OPENROUTER_BASE_URL}/chat/completions`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${key}`,
              "Content-Type": "application/json",
              "HTTP-Referer": "https://autogrant.ai",
              "X-Title": "AutoGrant AI credential check",
            },
            body: JSON.stringify({
              model: draftModel,
              messages: [{ role: "user", content: "Reply with the single word OK." }],
              max_tokens: 4,
              temperature: 0,
            }),
          },
          fetchImpl,
        );
        const reply = response.body?.choices?.[0]?.message?.content;
        if (response.status === 200 && typeof reply === "string" && reply.trim()) {
          checks.push(
            check(
              "live draft call",
              "pass",
              `${draftModel} answered in ${response.ms} ms ("${reply.trim().slice(0, 40)}")`,
            ),
          );
        } else if (response.status === 402) {
          // 402 is either an empty account balance or a key spend cap. Name the
          // one OpenRouter reports so the fix is not a guess.
          const limitSource = response.body?.error?.metadata?.limit_source;
          const message = providerMessage(response.body, "insufficient credits");
          const remedy =
            limitSource === "key_limit"
              ? "Raise or remove the key's spend limit at https://openrouter.ai/keys."
              : /openrouter\.ai\/settings\/credits/u.test(message)
                ? 'Free models (an id ending in ":free") cost nothing but are heavily rate-limited upstream, so they are not a substitute for credits.'
                : 'Add credits at https://openrouter.ai/settings/credits; free models (an id ending in ":free") are rate-limited upstream and cannot carry drafting.';
          checks.push(check("live draft call", "fail", `${asSentence(message)} ${remedy}`));
        } else if (response.status === 401 || response.status === 403) {
          checks.push(
            check(
              "live draft call",
              "fail",
              `the key was rejected (${response.status}: ${providerMessage(response.body, "unauthorized")})`,
            ),
          );
        } else if (response.status === 404) {
          checks.push(
            check("live draft call", "fail", `${draftModel} is not available to this key`),
          );
        } else if (response.status === 429) {
          checks.push(
            check("live draft call", "warn", "rate limited by OpenRouter; retry shortly"),
          );
        } else {
          checks.push(
            check(
              "live draft call",
              "fail",
              `HTTP ${response.status}: ${providerMessage(response.body, "the model returned no text")}`,
            ),
          );
        }
      } catch (error) {
        checks.push(
          check("live draft call", "fail", `could not reach OpenRouter: ${error.message}`),
        );
      }
    }
  } else {
    checks.push(
      check("live draft call", "skip", "not requested; rerun with --live to spend a few tokens"),
    );
  }

  return checks;
}

async function describeLovableKey(env, fetchImpl, live) {
  const checks = [];
  const key = value(env, "LOVABLE_API_KEY");
  // ai.server.ts applies either override on the Lovable path, so both effective
  // models have to be checked; an OpenRouter-only id breaks the copilot here.
  const draftModel = value(env, "AI_DRAFT_MODEL") || LOVABLE_FALLBACK_MODEL;
  const copilotModel = value(env, "AI_COPILOT_MODEL") || LOVABLE_FALLBACK_MODEL;
  const modelsToCheck =
    draftModel === copilotModel
      ? [{ label: "draft and copilot model", id: draftModel }]
      : [
          { label: "draft model", id: draftModel },
          { label: "copilot model", id: copilotModel },
        ];

  if (!key) {
    checks.push(
      check(
        "LOVABLE_API_KEY",
        "fail",
        value(env, "OPENROUTER_API_KEY")
          ? "not set; optional on a non-Lovable host because OPENROUTER_API_KEY is configured"
          : "not set",
      ),
    );
  } else {
    checks.push(check("LOVABLE_API_KEY", "pass", `set (${key.length} characters)`));
    checks.push(
      /^sk_/u.test(key)
        ? check("key format", "pass", "matches the gateway's required sk_ prefix")
        : check(
            "key format",
            "fail",
            "Lovable's gateway rejects keys without the sk_ prefix (it returns 401 before any model runs)",
          ),
    );
  }

  // The model list is public: a 200 here proves nothing about the key.
  try {
    const catalog = await requestJson(`${LOVABLE_BASE_URL}/v1/models`, {}, fetchImpl);
    if (catalog.status === 200) {
      const total = modelEntries(catalog.body).length;
      for (const wanted of modelsToCheck) {
        const entry = findModel(catalog.body, wanted.id);
        const context = modelContextWindow(entry);
        checks.push(
          entry
            ? check(
                wanted.label,
                modelSupportsImage(entry) ? "pass" : "warn",
                `${wanted.id} is in the gateway catalog (${total} models${
                  context ? `, ${Math.round(context / 1000).toLocaleString("en-US")}k context` : ""
                })${modelSupportsImage(entry) ? "" : ", but it does not accept image input"}`,
                true,
              )
            : check(
                wanted.label,
                "fail",
                `${wanted.id} is not in Lovable's catalog; scanned-document transcription needs a model that accepts images`,
                true,
              ),
        );
      }
    } else {
      checks.push(check("model catalog", "warn", `could not list models (HTTP ${catalog.status})`));
    }
  } catch (error) {
    checks.push(check("model catalog", "warn", `could not reach the gateway: ${error.message}`));
  }

  if (key && live) {
    try {
      const response = await requestJson(
        `${LOVABLE_BASE_URL}/v1/chat/completions`,
        {
          method: "POST",
          headers: { "Lovable-API-Key": key, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: draftModel,
            messages: [{ role: "user", content: "Reply with the single word OK." }],
            max_tokens: 4,
            temperature: 0,
          }),
        },
        fetchImpl,
      );
      const reply = response.body?.choices?.[0]?.message?.content;
      if (response.status === 200 && typeof reply === "string" && reply.trim()) {
        checks.push(
          check(
            "live gateway call",
            "pass",
            `${draftModel} answered in ${response.ms} ms; the key is valid`,
          ),
        );
      } else if (response.status === 401 || response.status === 403) {
        checks.push(
          check(
            "live gateway call",
            "fail",
            `the gateway rejected the key (${response.status}: ${providerMessage(response.body, "unauthorized")})`,
          ),
        );
      } else if (response.status === 404) {
        checks.push(
          check("live gateway call", "fail", `${draftModel} is not available to this key`),
        );
      } else {
        checks.push(
          check(
            "live gateway call",
            "fail",
            `HTTP ${response.status}: ${providerMessage(response.body, "the model returned no text")}`,
          ),
        );
      }
    } catch (error) {
      checks.push(
        check("live gateway call", "fail", `could not reach the gateway: ${error.message}`),
      );
    }
  } else if (key) {
    checks.push(
      check(
        "live gateway call",
        "skip",
        "not proven: the gateway's model list is public, so only --live proves this key",
      ),
    );
  }

  if (value(env, "OPENROUTER_API_KEY") && key) {
    checks.push(
      check(
        "precedence",
        "warn",
        "both keys are set; OpenRouter is used and this key is ignored until OPENROUTER_API_KEY is removed",
      ),
    );
  }

  return checks;
}

async function describeSupabase(env, fetchImpl) {
  const checks = [];
  const publicUrl = value(env, "VITE_SUPABASE_URL");
  const publicPaste = normalizeSupabaseKeyPaste(value(env, "VITE_SUPABASE_PUBLISHABLE_KEY"));
  const runtimeUrl = value(env, "SUPABASE_URL");
  const runtimePaste = normalizeSupabaseKeyPaste(value(env, "SUPABASE_PUBLISHABLE_KEY"));
  const rawServiceKey = value(env, "SUPABASE_SERVICE_ROLE_KEY");
  const runtimeKeyKind = supabaseKeyKind(runtimePaste.value);
  const servicePaste = normalizeSupabaseKeyPaste(rawServiceKey);
  const publicKey = publicPaste.value;
  const runtimeKey = runtimePaste.value;
  const serviceKey = servicePaste.value;
  // The live checks run on the cleaned key; say so, so a green line cannot be
  // mistaken for the saved value being usable as-is.
  const publicNote = publicPaste.issues.length ? " once the pasted artifact is removed" : "";
  const serviceNote = servicePaste.issues.length ? " once the pasted artifact is removed" : "";

  const publicRef = supabaseProjectRef(publicUrl);
  if (!publicUrl) {
    checks.push(
      check("VITE_SUPABASE_URL", "fail", "not set (build variable; read by the browser)"),
    );
  } else if (!publicRef) {
    checks.push(
      check(
        "VITE_SUPABASE_URL",
        "fail",
        "must be the project base URL (https://<20-character-ref>.supabase.co), not a dashboard or API path",
      ),
    );
  } else {
    checks.push(check("VITE_SUPABASE_URL", "pass", `project ${publicRef}`));
  }

  const publicKind = supabaseKeyKind(publicKey);
  if (publicPaste.issues.length) {
    checks.push(
      pasteArtifactCheck(
        "VITE_SUPABASE_PUBLISHABLE_KEY",
        publicPaste.issues,
        publicKind === "publishable" || publicKind === "legacy-anon"
          ? "a valid publishable key"
          : null,
      ),
    );
  } else if (publicKind === "publishable" || publicKind === "legacy-anon") {
    checks.push(check("VITE_SUPABASE_PUBLISHABLE_KEY", "pass", `${publicKind} key`));
  } else if (publicKind === "missing") {
    checks.push(
      check(
        "VITE_SUPABASE_PUBLISHABLE_KEY",
        "fail",
        `not set (build variable; read by the browser)${
          runtimeKeyKind === "publishable" || runtimeKeyKind === "legacy-anon"
            ? "; set it to the same value as SUPABASE_PUBLISHABLE_KEY"
            : ""
        }`,
      ),
    );
  } else if (publicKind === "secret" || publicKind === "legacy-service-role") {
    checks.push(
      check(
        "VITE_SUPABASE_PUBLISHABLE_KEY",
        "fail",
        "this is a secret/service-role key and would ship to every browser; use the publishable key",
      ),
    );
  } else {
    checks.push(
      check("VITE_SUPABASE_PUBLISHABLE_KEY", "fail", "not a recognizable Supabase publishable key"),
    );
  }

  if (!runtimeUrl) {
    checks.push(
      check(
        "SUPABASE_URL",
        "fail",
        "not set (runtime value; auth-protected server functions read this pair, not the VITE pair)",
      ),
    );
  } else {
    const runtimeRef = supabaseProjectRef(runtimeUrl);
    if (publicRef && runtimeRef && publicRef !== runtimeRef) {
      checks.push(
        check(
          "SUPABASE_URL",
          "fail",
          `points at project ${runtimeRef} while VITE_SUPABASE_URL points at ${publicRef}`,
        ),
      );
    } else if (publicRef && runtimeRef) {
      checks.push(check("SUPABASE_URL", "pass", `same project as the build URL (${runtimeRef})`));
    } else {
      checks.push(
        check(
          "SUPABASE_URL",
          "warn",
          "set, but not a *.supabase.co project URL; confirm it reaches the same project",
        ),
      );
    }
  }

  const runtimeKind = runtimeKeyKind;
  if (runtimePaste.issues.length) {
    checks.push(
      pasteArtifactCheck(
        "SUPABASE_PUBLISHABLE_KEY",
        runtimePaste.issues,
        runtimeKind === "publishable" || runtimeKind === "legacy-anon"
          ? "a valid publishable key"
          : null,
      ),
    );
  } else if (runtimeKind === "publishable" || runtimeKind === "legacy-anon") {
    if (!publicKey) {
      checks.push(
        check(
          "SUPABASE_PUBLISHABLE_KEY",
          "warn",
          "set, but the build key is missing so the pair cannot be compared",
        ),
      );
    } else if (runtimeKey === publicKey) {
      checks.push(check("SUPABASE_PUBLISHABLE_KEY", "pass", "matches the build key"));
    } else {
      checks.push(
        check(
          "SUPABASE_PUBLISHABLE_KEY",
          "warn",
          "differs from the build key; server requests will not switch to SUPABASE_URL",
        ),
      );
    }
  } else if (runtimeKind === "missing") {
    checks.push(
      check(
        "SUPABASE_PUBLISHABLE_KEY",
        "fail",
        "not set (runtime value for authenticated server functions)",
      ),
    );
  } else {
    checks.push(
      check(
        "SUPABASE_PUBLISHABLE_KEY",
        "fail",
        `must be a publishable key, not a ${runtimeKind} key`,
      ),
    );
  }

  // A 200 here proves the URL and the publishable key belong to the same project.
  if (publicRef && (publicKind === "publishable" || publicKind === "legacy-anon")) {
    try {
      const response = await requestJson(
        `${publicUrl.replace(/\/+$/u, "")}/auth/v1/settings`,
        { headers: { apikey: publicKey } },
        fetchImpl,
      );
      if (response.status === 200) {
        const external = response.body?.external ?? {};
        const enabled = Object.entries(external)
          .filter(([, isEnabled]) => isEnabled === true)
          .map(([name]) => name);
        checks.push(
          check(
            "URL and key pair",
            "pass",
            `accepted by project ${publicRef}${publicNote}; sign-in providers: ${enabled.join(", ") || "none reported"}`,
          ),
        );
      } else if (response.status === 401 || response.status === 403) {
        checks.push(
          check(
            "URL and key pair",
            "fail",
            `project ${publicRef} rejected the publishable key (${response.status}); the key and URL are from different projects or the key was rotated`,
          ),
        );
      } else {
        checks.push(
          check("URL and key pair", "fail", `unexpected ${response.status} from /auth/v1/settings`),
        );
      }
    } catch (error) {
      checks.push(check("URL and key pair", "fail", `could not reach Supabase: ${error.message}`));
    }
  } else {
    checks.push(check("URL and key pair", "skip", "needs both the URL and the publishable key"));
  }

  const serviceKind = supabaseKeyKind(serviceKey);
  if (!rawServiceKey) {
    checks.push(
      check(
        "SUPABASE_SERVICE_ROLE_KEY",
        "fail",
        "not set; every AI request reads ai_gateway_state with this key, so AI fails without it",
      ),
    );
  } else if (servicePaste.issues.length) {
    checks.push(
      pasteArtifactCheck(
        "SUPABASE_SERVICE_ROLE_KEY",
        servicePaste.issues,
        serviceKind === "secret" || serviceKind === "legacy-service-role"
          ? "a valid service_role key"
          : null,
      ),
    );
  } else if (serviceKind === "secret" || serviceKind === "legacy-service-role") {
    checks.push(check("SUPABASE_SERVICE_ROLE_KEY", "pass", `${serviceKind} key`));
  } else {
    checks.push(
      check(
        "SUPABASE_SERVICE_ROLE_KEY",
        "fail",
        `this is a ${serviceKind} key, not the service-role key; admin reads and the AI pause table will fail`,
      ),
    );
  }

  const host = (runtimeUrl || publicUrl || "").replace(/\/+$/u, "");
  if (host && (serviceKind === "secret" || serviceKind === "legacy-service-role")) {
    const authHeaders = supabaseAuthHeaders(serviceKey);
    try {
      // Admin-only endpoint: a publishable key cannot reach it, so a 200 proves
      // the value really is the service-role key for this project.
      const admin = await requestJson(
        `${host}/auth/v1/admin/users?page=1&per_page=1`,
        { headers: authHeaders },
        fetchImpl,
      );
      if (admin.status === 200) {
        const count = Array.isArray(admin.body?.users) ? admin.body.users.length : 0;
        checks.push(
          check(
            "service-role access",
            "pass",
            `admin endpoint accepted the key${serviceNote} (${count} user(s) on page 1)`,
          ),
        );
      } else if (admin.status === 401 || admin.status === 403) {
        checks.push(
          check(
            "service-role access",
            "fail",
            `the admin endpoint rejected this key (${admin.status}); it is not the service-role key for this project`,
          ),
        );
      } else {
        checks.push(
          check(
            "service-role access",
            "warn",
            `unexpected ${admin.status} from the admin endpoint`,
          ),
        );
      }
    } catch (error) {
      checks.push(
        check("service-role access", "fail", `could not reach Supabase: ${error.message}`),
      );
    }

    try {
      // AI calls pause themselves by reading this table before every request.
      const table = await requestJson(
        `${host}/rest/v1/ai_gateway_state?select=model_id&limit=1`,
        { headers: authHeaders },
        fetchImpl,
      );
      if (table.status === 200) {
        const rows = Array.isArray(table.body) ? table.body.length : 0;
        checks.push(
          check(
            "ai_gateway_state table",
            "pass",
            `${rows ? `reachable${serviceNote}; ${rows} model pause(s) recorded — each expires 60s after it is written, and deleting a row clears a manual pause` : `reachable${serviceNote}; no AI access pauses recorded`}`,
          ),
        );
      } else if (table.status === 404) {
        checks.push(
          check(
            "ai_gateway_state table",
            "fail",
            "missing from the database; the schema is managed in Lovable Cloud, so restore the table there before expecting AI to answer",
          ),
        );
      } else {
        checks.push(
          check("ai_gateway_state table", "fail", `HTTP ${table.status} reading the table`),
        );
      }
    } catch (error) {
      checks.push(
        check("ai_gateway_state table", "fail", `could not read the table: ${error.message}`),
      );
    }
  } else if (host) {
    checks.push(check("service-role access", "skip", "needs a valid service-role key"));
    checks.push(check("ai_gateway_state table", "skip", "needs a valid service-role key"));
  } else if (serviceKind === "secret" || serviceKind === "legacy-service-role") {
    // A secret key with no project URL used to pass and then silently drop both
    // checks; say what could not be verified instead.
    checks.push(
      check(
        "service-role access",
        "skip",
        "needs SUPABASE_URL or VITE_SUPABASE_URL to reach the project",
      ),
    );
    checks.push(
      check(
        "ai_gateway_state table",
        "skip",
        "needs SUPABASE_URL or VITE_SUPABASE_URL to reach the project",
      ),
    );
  }

  return checks;
}

export async function runCredentialChecks({
  env = {},
  fetchImpl = fetch,
  live = false,
  groups = GROUP_ORDER,
} = {}) {
  const requested = GROUP_ORDER.filter((group) => groups.includes(group));
  const report = [];

  for (const id of requested) {
    if (id === "openrouter") {
      report.push({
        id,
        title: "OpenRouter",
        credential: "OPENROUTER_API_KEY",
        checks: await describeOpenRouterKey(env, fetchImpl, Boolean(live)),
      });
    } else if (id === "lovable") {
      report.push({
        id,
        title: "Lovable AI Gateway",
        credential: "LOVABLE_API_KEY",
        checks: await describeLovableKey(env, fetchImpl, Boolean(live)),
      });
    } else if (id === "supabase") {
      report.push({
        id,
        title: "Supabase",
        credential: "VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY / SUPABASE_SERVICE_ROLE_KEY",
        checks: await describeSupabase(env, fetchImpl),
      });
    }
  }

  const all = report.flatMap((group) => group.checks);
  const publicPasses = all.filter((entry) => entry.status === "pass" && entry.public).length;
  const credentialPasses = all.filter((entry) => entry.status === "pass" && !entry.public).length;
  const summary = {
    // `passed` counts credentials only: a JSON consumer reading this must not
    // see 3 when nothing is configured.
    passed: credentialPasses,
    credentialPassed: credentialPasses,
    publicPassed: publicPasses,
    failed: all.filter((entry) => entry.status === "fail").length,
    warnings: all.filter((entry) => entry.status === "warn").length,
    skipped: all.filter((entry) => entry.status === "skip").length,
  };

  return { groups: report, summary };
}

const STATUS_LABEL = { pass: "ok  ", fail: "FAIL", warn: "warn", skip: "skip" };

export function formatCredentialReport(report, { sources = [] } = {}) {
  const lines = [];
  lines.push(`AutoGrant credential check — ${new Date().toISOString()}`);
  if (sources.length) lines.push(`Values read from: ${sources.join(", ")}`);
  lines.push("");
  report.groups.forEach((group, index) => {
    lines.push(`${index + 1}/${report.groups.length}  ${group.title}  (${group.credential})`);
    for (const entry of group.checks) {
      lines.push(`  ${STATUS_LABEL[entry.status]}  ${entry.name}: ${entry.detail}`);
    }
    lines.push("");
  });
  const { summary } = report;
  const parts = [`${summary.credentialPassed} credential check(s) passed`];
  if (summary.publicPassed > 0)
    parts.push(`${summary.publicPassed} public-catalog check(s) passed`);
  parts.push(`${summary.failed} failed`, `${summary.skipped} skipped`);
  if (summary.warnings > 0) parts.push(`${summary.warnings} warning(s)`);
  lines.push(`Summary: ${parts.join(", ")}.`);
  if (summary.failed > 0) {
    lines.push("");
    lines.push(
      "Set or rotate the failed values where this deployment reads them, then run this again:",
    );
    lines.push("  OpenRouter key: https://openrouter.ai/keys");
    lines.push("  Supabase keys: Project Settings → API Keys (publishable + secret)");
    lines.push("  LOVABLE_API_KEY is issued by Lovable itself and is not available on other hosts");
    lines.push(
      "  Values go in: Lovable → Project → Settings → Secrets | Cloudflare → Worker → Settings → Variables & Secrets",
    );
    lines.push(
      "  Freebuff chat → Settings → Project settings → Secrets (names above, never values in a file)",
    );
  }
  return lines.join("\n");
}

function usage() {
  return [
    "Usage: node scripts/check-credentials.mjs [group ...] [--live] [--json]",
    "",
    "Groups run in this order by default: openrouter lovable supabase",
    "  --live   also make one minimal model call to prove an AI key",
    "  --json   print the report as JSON (no secret values)",
  ].join("\n");
}

async function main(argv) {
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(usage());
    return 0;
  }
  const flags = new Set(argv.filter((argument) => argument.startsWith("-")));
  const unknown = [...flags].filter((flag) => !["--live", "--json"].includes(flag));
  if (unknown.length) {
    console.error(`Unknown flag(s): ${unknown.join(", ")}\n\n${usage()}`);
    return 2;
  }
  const groups = argv.filter((argument) => !argument.startsWith("-"));
  const invalid = groups.filter((group) => !GROUP_ORDER.includes(group));
  if (invalid.length) {
    console.error(`Unknown group(s): ${invalid.join(", ")}. Use ${GROUP_ORDER.join(", ")}.`);
    return 2;
  }

  const env = loadEnv();
  const report = await runCredentialChecks({
    env,
    live: flags.has("--live"),
    ...(groups.length ? { groups } : {}),
  });

  if (flags.has("--json")) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    const sources = [
      ...(existsSync(resolve(".env")) ? [".env"] : []),
      ...(existsSync(resolve(".env.local")) ? [".env.local"] : []),
      "environment",
    ];
    console.log(formatCredentialReport(report, { sources }));
  }

  if (report.summary.failed > 0) return 1;
  return 0;
}

const invokedDirectly =
  process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  main(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((error) => {
      console.error(`Credential check crashed: ${error?.message ?? error}`);
      process.exit(1);
    });
}
