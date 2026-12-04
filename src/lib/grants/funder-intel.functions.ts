import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { parseFunderIntel, pickBestFunderMatch, type FunderIntel } from "./funder-intel";

export type FunderIntelResult =
  | { status: "ok"; intel: FunderIntel }
  | { status: "none"; reason: string }
  | { status: "unavailable"; reason: string };

const API = "https://projects.propublica.org/nonprofits/api/v2";
const TIMEOUT_MS = 8_000;

async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`ProPublica answered ${response.status}`);
  return (await response.json()) as unknown;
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
    try {
      const search = await getJson(`${API}/search.json?q=${encodeURIComponent(data.name)}`);
      const match = pickBestFunderMatch(search, data.name);
      if (!match) {
        return {
          status: "none",
          reason:
            "No matching tax-exempt organization was found for this funder. Businesses and government agencies do not file these returns.",
        };
      }
      const detail = await getJson(`${API}/organizations/${match.ein}.json`);
      const intel = parseFunderIntel(detail);
      if (!intel) {
        return {
          status: "none",
          reason:
            "A matching organization exists, but ProPublica has no financial filing to summarize for it.",
        };
      }
      return { status: "ok", intel };
    } catch {
      return {
        status: "unavailable",
        reason:
          "Public filing data is unavailable right now. The ProPublica link below still opens the filings directly.",
      };
    }
  });
