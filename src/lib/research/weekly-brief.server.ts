import {
  buildBriefPrompt,
  compactBrief,
  parseBrief,
  sanitizeBrief,
  sanitizeThemes,
  weeklyQueries,
  type BriefTheme,
  type WeeklyBrief,
} from "./weekly-brief";

/**
 * The weekly research run and its storage.
 *
 * Search: Brave when its key is set, Exa otherwise. Model: the same gateway the
 * product already uses. Storage: the owner's own account metadata, so there is
 * no schema change and no new table.
 *
 * Only server code imports this module. The keys never reach a browser.
 */

const META_KEY = "autogrant_weekly_brief";
const BRAVE_URL = "https://api.search.brave.com/res/v1/web/search";
const EXA_URL = "https://api.exa.ai/search";
const RESULTS_PER_QUERY = 4;
const MAX_SOURCES = 18;
const MAX_SOURCE_CHARS = 700;
const SEARCH_TIMEOUT_MS = 15_000;
// Brave's free plan allows one request a second, so the queries run in order.
const BRAVE_SPACING_MS = 1_100;

type SearchHit = { title: string; url: string; text: string };

type StoredBrief = {
  brief?: WeeklyBrief | null;
  attemptedAt?: string | null;
  themes?: BriefTheme[];
};

/** True when the deployment can search the web at all. */
export function researchConfigured(): boolean {
  return Boolean(process.env["BRAVE_SEARCH_API_KEY"]?.trim() || process.env["EXA_API_KEY"]?.trim());
}

function plainText(value: string): string {
  return value
    .replace(/<[^>]*>/gu, " ")
    .replace(/&quot;/gu, '"')
    .replace(/&#39;|&apos;/gu, "'")
    .replace(/&amp;/gu, "&")
    .replace(/&lt;/gu, "<")
    .replace(/&gt;/gu, ">")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, MAX_SOURCE_CHARS);
}

function cleanHit(value: unknown): SearchHit | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const url = typeof row["url"] === "string" ? row["url"].trim() : "";
  const title = typeof row["title"] === "string" ? row["title"].trim() : "";
  const text = typeof row["text"] === "string" ? row["text"] : row["description"];
  if (!/^https?:\/\//iu.test(url) || typeof text !== "string") return null;
  const clean = plainText(text);
  if (!clean) return null;
  return { title: title.slice(0, 160), url, text: clean };
}

async function braveOnce(query: string, key: string): Promise<SearchHit[]> {
  const url = new URL(BRAVE_URL);
  url.searchParams.set("q", query);
  url.searchParams.set("count", String(RESULTS_PER_QUERY));
  url.searchParams.set("text_decorations", "false");
  const response = await fetch(url, {
    headers: { Accept: "application/json", "X-Subscription-Token": key },
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`The web search answered ${response.status}.`);
  const body = (await response.json()) as { web?: { results?: unknown } };
  const results = Array.isArray(body.web?.results) ? body.web.results : [];
  return results.map(cleanHit).filter((hit): hit is SearchHit => hit !== null);
}

async function exaOnce(query: string, key: string): Promise<SearchHit[]> {
  const response = await fetch(EXA_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": key },
    body: JSON.stringify({
      query,
      numResults: RESULTS_PER_QUERY,
      type: "auto",
      contents: { text: { maxCharacters: MAX_SOURCE_CHARS } },
    }),
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`The web search answered ${response.status}.`);
  const body = (await response.json()) as { results?: unknown };
  const results = Array.isArray(body.results) ? body.results : [];
  return results.map(cleanHit).filter((hit): hit is SearchHit => hit !== null);
}

/** Every query once, merged with one entry per URL. */
export async function searchTheWeek(): Promise<Array<SearchHit & { query: string }>> {
  const brave = process.env["BRAVE_SEARCH_API_KEY"]?.trim();
  const exa = process.env["EXA_API_KEY"]?.trim();
  if (!brave && !exa) throw new Error("Web research is not set up yet.");
  const queries = weeklyQueries();
  const seen = new Set<string>();
  const sources: Array<SearchHit & { query: string }> = [];

  for (const [index, query] of queries.entries()) {
    let hits: SearchHit[] = [];
    try {
      hits = brave ? await braveOnce(query, brave) : await exaOnce(query, exa!);
    } catch {
      // One failed query does not lose the others.
      hits = [];
    }
    for (const hit of hits) {
      if (seen.has(hit.url)) continue;
      seen.add(hit.url);
      sources.push({ ...hit, query });
      if (sources.length >= MAX_SOURCES) return sources;
    }
    if (brave && index < queries.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, BRAVE_SPACING_MS));
    }
  }
  if (!sources.length)
    throw new Error("The web search returned nothing this week. Try again later.");
  return sources;
}

/** One research run. Throws a plain sentence when it cannot finish. */
export async function researchTheWeek(): Promise<WeeklyBrief> {
  const sources = await searchTheWeek();
  const { generateWithGemini } = await import("@/lib/ai/ai.server");
  const { system, prompt } = buildBriefPrompt({
    sources,
    today: new Date().toISOString().slice(0, 10),
  });
  const raw = await generateWithGemini(system, prompt);
  const brief = parseBrief(raw, {
    generatedAt: new Date().toISOString(),
    queries: weeklyQueries(),
    sources,
  });
  if (!brief) throw new Error("The research answer could not be read, so nothing was saved.");
  return compactBrief(brief);
}

type Admin = {
  auth: {
    admin: {
      getUserById: (id: string) => Promise<{
        data?: { user?: { user_metadata?: Record<string, unknown> | null } | null } | null;
      }>;
      updateUserById: (
        id: string,
        input: { user_metadata: Record<string, unknown> },
      ) => Promise<{ error?: unknown }>;
    };
  };
};

async function adminClient(): Promise<Admin> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as Admin;
}

function storedFrom(metadata: Record<string, unknown> | null | undefined): StoredBrief {
  const stored = metadata?.[META_KEY];
  if (!stored || typeof stored !== "object") return {};
  const record = stored as Record<string, unknown>;
  return {
    brief: sanitizeBrief(record["brief"]),
    attemptedAt:
      typeof record["attemptedAt"] === "string" ? (record["attemptedAt"] as string) : null,
    themes: sanitizeThemes(record["themes"]),
  };
}

export async function readStoredBrief(userId: string): Promise<StoredBrief> {
  try {
    const client = await adminClient();
    const { data } = await client.auth.admin.getUserById(userId);
    return storedFrom(data?.user?.user_metadata);
  } catch {
    return {};
  }
}

/**
 * Save the brief on the owner's own account. `attemptedAt` is written before a
 * run so a failed week does not retry on every page open.
 */
export async function saveStoredBrief(
  userId: string,
  input: { brief?: WeeklyBrief | null; attemptedAt: string; themes?: BriefTheme[] },
): Promise<void> {
  const client = await adminClient();
  const { data } = await client.auth.admin.getUserById(userId);
  const metadata = data?.user?.user_metadata ?? {};
  const current = storedFrom(metadata);
  const next: StoredBrief = {
    brief:
      input.brief === undefined
        ? (current.brief ?? null)
        : input.brief === null
          ? null
          : compactBrief(input.brief),
    attemptedAt: input.attemptedAt,
    themes: input.themes ?? current.themes ?? [],
  };
  const { error } = await client.auth.admin.updateUserById(userId, {
    user_metadata: { ...metadata, [META_KEY]: next },
  });
  if (error) throw new Error("The research report could not be saved.");
}
