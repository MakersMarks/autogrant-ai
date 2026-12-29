/**
 * Shared web search for the grant discovery scripts.
 *
 * One provider is never enough: a search key can run out of credit (Brave
 * answers 402), and the keyless engine rate-limits (HTTP 202). This module
 * tries each configured provider in order and returns the first non-empty set
 * of clean links, so one provider's refusal does not silently turn a daily
 * discovery run into zero findings.
 *
 * Provider order: Exa (needs EXA_API_KEY), Brave (needs BRAVE_SEARCH_API_KEY),
 * then the keyless DuckDuckGo lite page. A provider that refuses the key
 * (401/402/403) is skipped for the rest of the run so later searches are not
 * wasted on it.
 */
import {
  isArticleUrl,
  isJunkProgramPage,
  isNoiseSearchHost,
  parseSearchLinks,
} from "../supabase/functions/_shared/funder-discovery.mjs";

const EXA_URL = "https://api.exa.ai/search";
const BRAVE_URL = "https://api.search.brave.com/res/v1/web/search";
const DUCKDUCKGO_URL = "https://lite.duckduckgo.com/lite/";
const SEARCH_USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const KEY_REFUSALS = new Set([401, 402, 403]);

/** Providers that already refused this run's key; cleared by resetSearchState. */
const disabledProviders = new Set();

export function resetSearchState() {
  disabledProviders.clear();
}

export function normalizeSearchUrl(value) {
  return String(value ?? "")
    .trim()
    .replace(/[?#].*$/u, "")
    .replace(/\/+$/u, "");
}

/**
 * Keep only clean results: https, real hosts, no article or directory pages,
 * one entry per normalised URL.
 */
export function cleanSearchLinks(rawLinks, limit = 8) {
  const seen = new Set();
  const links = [];
  for (const item of Array.isArray(rawLinks) ? rawLinks : []) {
    const rawUrl = typeof item === "string" ? item : item?.url;
    const url = normalizeSearchUrl(rawUrl);
    if (!/^https:\/\//u.test(url)) continue;
    let host = "";
    try {
      host = new URL(url).hostname.toLowerCase().replace(/^www\./u, "");
    } catch {
      continue;
    }
    if (!host || isNoiseSearchHost(host) || isArticleUrl(url) || isJunkProgramPage(url)) continue;
    const key = url.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const title = typeof item?.title === "string" ? item.title.replace(/\s+/gu, " ").trim() : "";
    links.push({ url, host, ...(title ? { title: title.slice(0, 160) } : {}) });
    if (links.length >= Math.max(1, limit)) break;
  }
  return links;
}

async function exaSearch({ query, limit, key, fetchImpl, timeoutMs, contents = false }) {
  const body = {
    query,
    numResults: Math.min(Math.max(limit, 5), 10),
    type: "auto",
  };
  // Page text lets the scout judge official pages that block a plain fetch.
  if (contents) body.contents = { text: { maxCharacters: 6000 } };
  const response = await fetchImpl(EXA_URL, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    const error = new Error(`Exa answered HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  const payload = await response.json();
  return Array.isArray(payload?.results)
    ? payload.results.map((row) => ({
        url: row?.url,
        title: row?.title,
        ...(typeof row?.text === "string" && row.text.trim() ? { text: row.text } : {}),
      }))
    : [];
}

async function braveSearch({ query, limit, key, fetchImpl, timeoutMs }) {
  const url = `${BRAVE_URL}?q=${encodeURIComponent(query)}&count=${Math.min(Math.max(limit, 5), 10)}`;
  const response = await fetchImpl(url, {
    headers: { accept: "application/json", "X-Subscription-Token": key },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    const error = new Error(`Brave answered HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  const payload = await response.json();
  const results = Array.isArray(payload?.web?.results) ? payload.web.results : [];
  return results.map((row) => ({ url: row?.url, title: row?.title }));
}

async function duckDuckGoSearch({ query, limit, fetchImpl, timeoutMs }) {
  const response = await fetchImpl(`${DUCKDUCKGO_URL}?q=${encodeURIComponent(query)}`, {
    headers: {
      accept: "text/html",
      "accept-language": "en-US,en;q=0.9",
      "user-agent": SEARCH_USER_AGENT,
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (response.status === 202 || response.status === 429 || response.status >= 500) {
    throw new Error(`keyless search answered HTTP ${response.status}`);
  }
  if (!response.ok) throw new Error(`keyless search answered HTTP ${response.status}`);
  const html = (await response.text()).slice(0, 600_000);
  return parseSearchLinks(html, limit);
}

/** The providers this process can try, in order. */
export function searchProviders(env = process.env) {
  const providers = [];
  if (String(env.EXA_API_KEY ?? "").trim()) providers.push("exa");
  if (String(env.BRAVE_SEARCH_API_KEY ?? "").trim()) providers.push("brave");
  providers.push("duckduckgo");
  return providers;
}

/**
 * Search the web once and return clean links.
 *
 * Returns { provider, links, failures }. Throws only when every provider
 * failed or returned nothing usable, so a caller never mistakes a blocked
 * search for an empty answer. With `contents: true`, Exa also returns page
 * text on each link; other providers return links only.
 */
export async function searchWeb({
  query,
  limit = 8,
  env = process.env,
  fetchImpl = fetch,
  timeoutMs = 20_000,
  providers = null,
  contents = false,
} = {}) {
  const text = String(query ?? "").trim();
  if (!text) throw new Error("search query is empty");
  const order = (providers ?? searchProviders(env)).filter((name) => !disabledProviders.has(name));
  const failures = [];
  for (const provider of order) {
    try {
      let raw;
      if (provider === "exa") {
        raw = await exaSearch({
          query: text,
          limit,
          key: String(env.EXA_API_KEY ?? "").trim(),
          fetchImpl,
          timeoutMs,
          contents,
        });
      } else if (provider === "brave") {
        raw = await braveSearch({
          query: text,
          limit,
          key: String(env.BRAVE_SEARCH_API_KEY ?? "").trim(),
          fetchImpl,
          timeoutMs,
        });
      } else if (provider === "duckduckgo") {
        raw = await duckDuckGoSearch({ query: text, limit, fetchImpl, timeoutMs });
      } else {
        failures.push({ provider, error: "unknown provider" });
        continue;
      }
      const links = cleanSearchLinks(raw, limit);
      if (contents) {
        const textByUrl = new Map();
        for (const item of Array.isArray(raw) ? raw : []) {
          if (typeof item === "object" && typeof item?.text === "string" && item.text.trim()) {
            textByUrl.set(normalizeSearchUrl(item.url), item.text.slice(0, 8000));
          }
        }
        for (const link of links) {
          const pageText = textByUrl.get(normalizeSearchUrl(link.url));
          if (pageText) link.text = pageText;
        }
      }
      if (links.length > 0) return { provider, links, failures };
      failures.push({ provider, error: "no usable links" });
    } catch (error) {
      const status = Number(error?.status) || 0;
      if (KEY_REFUSALS.has(status)) disabledProviders.add(provider);
      failures.push({ provider, error: error instanceof Error ? error.message : String(error) });
    }
  }
  const detail = failures.map((item) => `${item.provider}: ${item.error}`).join("; ");
  throw new Error(`web search failed (${detail || "no providers configured"})`);
}

/**
 * Read the text of one page through Exa's reader, for pages that block a plain
 * fetch. Returns an empty string when no Exa key is set or the read fails, so
 * the caller can keep its existing failure path.
 */
export async function fetchContentText({
  url,
  env = process.env,
  fetchImpl = fetch,
  timeoutMs = 20_000,
} = {}) {
  const key = String(env.EXA_API_KEY ?? "").trim();
  if (!key || !/^https:\/\//u.test(String(url ?? ""))) return "";
  try {
    const response = await fetchImpl("https://api.exa.ai/contents", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key },
      body: JSON.stringify({ urls: [url], text: { maxCharacters: 6000 } }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return "";
    const payload = await response.json();
    const first = Array.isArray(payload?.results) ? payload.results[0] : null;
    return typeof first?.text === "string" ? first.text.slice(0, 8000) : "";
  } catch {
    return "";
  }
}
