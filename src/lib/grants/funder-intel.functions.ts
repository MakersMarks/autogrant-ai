import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { parseFunderIntel, pickBestFunderMatch, type FunderIntel } from "./funder-intel";

export type FunderIntelResult =
  | { status: "ok"; intel: FunderIntel }
  | { status: "none"; reason: string }
  | { status: "unavailable"; reason: string };

const API = "https://projects.propublica.org/nonprofits/api/v2";
const TIMEOUT_MS = 12_000;

class NotFound extends Error {}

async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (response.status === 404) throw new NotFound(url);
  if (!response.ok) throw new Error(`ProPublica answered ${response.status}`);
  return (await response.json()) as unknown;
}

/** One retry for a transient timeout or 5xx; a 404 is an answer, not a failure. */
async function getJsonWithRetry(url: string): Promise<unknown> {
  try {
    return await getJson(url);
  } catch (error) {
    if (error instanceof NotFound) throw error;
    return await getJson(url);
  }
}

/**
 * ProPublica's search is word-based and returns nothing for a long, exact name,
 * while a shorter phrase finds the organization. Try the full name first, then
 * progressively less specific versions of it.
 */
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
    let refused: string | null = null;
    for (const query of funderQueryVariants(data.name)) {
      let search: unknown;
      try {
        search = await getJsonWithRetry(`${API}/search.json?q=${encodeURIComponent(query)}`);
      } catch (error) {
        if (error instanceof NotFound) {
          // A 404 for every spelling means the API refused the request itself,
          // not that this funder has no record, so it must not read as a match failure.
          refused = "404";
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
        const detail = await getJsonWithRetry(`${API}/organizations/${match.ein}.json`);
        const intel = parseFunderIntel(detail);
        if (intel) return { status: "ok", intel };
      } catch (error) {
        if (error instanceof NotFound) continue;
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
      reason: `ProPublica's filing search answered ${refused ?? "no response"} for this funder, so its record could not be read. The ProPublica link below still opens the search directly.`,
    };
  });
