import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  PROPUBLICA_API,
  funderUnavailableReason,
  funderQueryVariants,
  parseFunderIntel,
  parseFunderPayload,
  pickBestFunderMatch,
  type FunderIntelLookup,
} from "./funder-intel";

export type FunderIntelResult = FunderIntelLookup;

const TIMEOUT_MS = 12_000;

async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`answered ${response.status}`);
  return parseFunderPayload(await response.text());
}

export const NO_MATCH_REASON =
  "No matching tax-exempt organization was found for this funder. Businesses and government agencies do not file these returns.";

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
    for (const query of funderQueryVariants(data.name)) {
      let search: unknown;
      try {
        search = await getJson(`${PROPUBLICA_API}/search.json?q=${encodeURIComponent(query)}`);
      } catch (error) {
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
        const detail = await getJson(`${PROPUBLICA_API}/organizations/${match.ein}.json`);
        const intel = parseFunderIntel(detail);
        if (intel) return { status: "ok", intel };
      } catch (error) {
        console.error(
          "Funder 990 detail failed",
          match.ein,
          error instanceof Error ? error.message : "",
        );
        return { status: "unavailable", reason: funderUnavailableReason(error) };
      }
    }
    return searched
      ? { status: "none", reason: NO_MATCH_REASON }
      : {
          status: "unavailable",
          reason:
            "Public filing data could not be read for this funder. The ProPublica link below still opens the search directly.",
        };
  });
