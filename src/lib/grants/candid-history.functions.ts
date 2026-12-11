import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  candidAccessReason,
  candidTransactionsUrl,
  parseCandidTransactions,
  type CandidHistoryLookup,
} from "./candid-history";

const TIMEOUT_MS = 15_000;

/**
 * The only Candid path. The subscription key stays on the server, the applicant
 * never leaves AutoGrant, and no Candid record is typed by hand.
 */
export const lookupCandidHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        funderName: z.string().trim().min(2).max(160),
        funderType: z.string().trim().max(40).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<CandidHistoryLookup> => {
    if ((data.funderType ?? "").toLowerCase() === "government") {
      return {
        status: "not_applicable",
        reason:
          "Candid covers foundations and nonprofits, not government agencies. AutoGrant uses public award data for this funder.",
      };
    }

    const key = process.env["CANDID_API_KEY"]?.trim();
    if (!key) {
      return {
        status: "not_configured",
        reason:
          "Candid grant history is not connected yet. AutoGrant will show it automatically after the owner connects Candid.",
      };
    }

    try {
      const response = await fetch(candidTransactionsUrl(data.funderName), {
        headers: {
          accept: "application/json",
          "Subscription-Key": key,
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) {
        return {
          status: "unavailable",
          reason: candidAccessReason(new Error(`Candid answered ${response.status}`)),
        };
      }
      const parsed = parseCandidTransactions(await response.json(), data.funderName);
      if (!parsed) {
        return {
          status: "unavailable",
          reason: "Candid returned a response AutoGrant could not read. AutoGrant will retry.",
        };
      }
      if (parsed.grants.length === 0) {
        return {
          status: "none",
          reason:
            "Candid has no grant rows under this exact funder name. This does not prove it never gave a grant.",
        };
      }
      return {
        status: "ok",
        grants: parsed.grants,
        totalMatched: parsed.totalMatched,
        checkedOn: new Date().toISOString().slice(0, 10),
      };
    } catch (error) {
      return { status: "unavailable", reason: candidAccessReason(error) };
    }
  });
