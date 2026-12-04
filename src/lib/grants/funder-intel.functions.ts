import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { parseFunderIntel, pickBestFunderMatch, type FunderIntel } from "./funder-intel";

export type FunderIntelResult =
  | { status: "ok"; intel: FunderIntel }
  | { status: "none"; reason: string }
  | { status: "unavailable"; reason: string };

const API = "https://projects.propublica.org/nonprofits/api/v2";
/** Keyless reader relay. Public records only, and only a fallback. */
const RELAY = "https://r.jina.ai/";
const TIMEOUT_MS = 12_000;

class Refused extends Error {}

/**
 * ProPublica answers JSON directly, but the reader relay wraps the same bytes in
 * a short Markdown envelope ("Title:", "URL Source:", "Markdown Content:").
 */
export function parseFunderPayload(text: string): unknown {
  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return JSON.parse(trimmed);
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error("No JSON payload in the response");
  return JSON.parse(trimmed.slice(start, end + 1));
}

async function getDirect(url: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // A refusal, not a missing organization: the same URL answers elsewhere.
  if (response.status === 403 || response.status === 404)
    throw new Refused(`answered ${response.status}`);
  if (!response.ok) throw new Error(`ProPublica answered ${response.status}`);
  return parseFunderPayload(await response.text());
}

async function getRelayed(url: string): Promise<unknown> {
  const response = await fetch(`${RELAY}${url}`, {
    headers: { accept: "text/plain" },
    signal: AbortSignal.timeout(TIMEOUT_MS + 6_000),
  });
  if (!response.ok) throw new Error(`Filing relay answered ${response.status}`);
  return parseFunderPayload(await response.text());
}

/**
 * Some origins refuse requests that come from the hosting platform's own edge,
 * so a direct read can fail where a reader relay succeeds. The relay is tried
 * second and only for these public records.
 */
async function getJson(url: string): Promise<unknown> {
  try {
    return await getDirect(url);
  } catch (directError) {
    try {
      return await getRelayed(url);
    } catch {
      throw directError;
    }
  }
}

/**
 * A plain sentence for a failed lookup. The provider's HTTP status is included
 * because it is the difference between "busy" and "blocked", and neither the
 * applicant nor support can tell those apart from a generic message.
 */
export function funderUnavailableReason(error: unknown): string {
  const status = /answered (\d{3})/u.exec(error instanceof Error ? error.message : "")?.[1];
  return status
    ? `Public filing data is unavailable right now (ProPublica answered ${status}). The ProPublica link below still opens the filings directly.`
    : "Public filing data is unavailable right now. The ProPublica link below still opens the filings directly.";
}

/**
 * ProPublica's search is word-based and returns nothing for a long, exact name,
 * while a shorter phrase finds the organization. Try the full name first, then
 * progressively less specific versions of it.
 */
export function funderQueryVariants(name: string): string[] {
  const words = name
    .replace(/[^\p{L}\p{N}\s&'-]/gu, " ")
    .split(/\s+/u)
    .filter(Boolean)
    .filter((word) => !/^(the|of|and|for|a|an)$/iu.test(word));
  const variants = [name];
  for (const length of [4, 3, 2]) {
    if (words.length > length) variants.push(words.slice(0, length).join(" "));
  }
  return [...new Set(variants)].slice(0, 4);
}

/**
 * Look up a funder's public IRS record. Runs on the server so the applicant's
 * browser never depends on ProPublica's CORS behavior, and every failure is a
 * plain sentence rather than an empty panel.
 */
export const lookupFunderIntel = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ name: z.string().trim().min(2).max(160) }).parse(input),
  )
  .handler(async ({ data }): Promise<FunderIntelResult> => {
    let searched = false;
    let refusal: string | null = null;
    for (const query of funderQueryVariants(data.name)) {
      let search: unknown;
      try {
        search = await getJson(`${API}/search.json?q=${encodeURIComponent(query)}`);
      } catch (error) {
        if (error instanceof Refused) {
          refusal = error.message;
          continue;
        }
        console.error(
          "Funder 990 search failed",
          query,
          error instanceof Error ? error.message : "",
        );
        return { status: "unavailable", reason: funderUnavailableReason(error) };
      }
      searched = true;
      const match = pickBestFunderMatch(search, data.name);
      if (!match) continue;
      try {
        const detail = await getJson(`${API}/organizations/${match.ein}.json`);
        const intel = parseFunderIntel(detail);
        if (intel) return { status: "ok", intel };
      } catch (error) {
        if (error instanceof Refused) {
          refusal = error.message;
          continue;
        }
        console.error(
          "Funder 990 detail failed",
          match.ein,
          error instanceof Error ? error.message : "",
        );
        return { status: "unavailable", reason: funderUnavailableReason(error) };
      }
    }
    if (searched) {
      return {
        status: "none",
        reason:
          "No matching tax-exempt organization was found for this funder. Businesses and government agencies do not file these returns.",
      };
    }
    return {
      status: "unavailable",
      reason: `Public filing data could not be read for this funder${refusal ? ` (the filing source ${refusal})` : ""}. The ProPublica link below still opens the search directly.`,
    };
  });
