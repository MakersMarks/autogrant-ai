import { candidTransactionsUrl, parseCandidTransactions } from "./candid-history";
import { lookupFreeFunderHistory } from "./funder-990";
import type { FunderHistoryLookup } from "./funder-history";

const CANDID_TIMEOUT_MS = 15_000;

export type FunderHistoryInput = {
  funderName: string;
  funderType?: string | undefined;
};

type LookupOptions = {
  candidKey?: string | undefined;
  fetchImpl?: typeof fetch;
  freeLookup?: (input: FunderHistoryInput) => Promise<FunderHistoryLookup>;
};

/**
 * Funder history with no applicant work. Candid is optional: a missing key,
 * refused key, busy service, server error, or empty result all run the free
 * IRS 990-PF path. No failure can leave the panel blocked behind Candid.
 */
export async function lookupFunderHistoryWithFallback(
  input: FunderHistoryInput,
  options: LookupOptions = {},
): Promise<FunderHistoryLookup> {
  const funderType = (input.funderType ?? "").toLowerCase();
  if (funderType === "government") {
    return {
      status: "not_applicable",
      reason:
        "This is a government program, not a private foundation. Government agencies do not file IRS Form 990-PF private-foundation returns, so there is no 990-PF grant list to show. This is a legal difference, not a failed search. Use the public award data on the grant card.",
    };
  }
  if (funderType === "corporate") {
    return {
      status: "not_applicable",
      reason:
        "This is a corporate program, not a private foundation. Companies do not file IRS Form 990-PF private-foundation returns, so there is no 990-PF grant list to show. This is a legal difference, not a failed search. Check the company's own program page for past winners.",
    };
  }

  const key = options.candidKey?.trim();
  const freeLookup = options.freeLookup ?? lookupFreeFunderHistory;
  if (!key) return freeLookup(input);

  const fetchImpl = options.fetchImpl ?? fetch;
  let candid: FunderHistoryLookup | null = null;
  try {
    const response = await fetchImpl(candidTransactionsUrl(input.funderName), {
      headers: {
        accept: "application/json",
        "Subscription-Key": key,
      },
      signal: AbortSignal.timeout(CANDID_TIMEOUT_MS),
    });
    // A stale key (401/403), a rate limit (429), or a server fault must not
    // hide the free public record. Every Candid failure uses the free path.
    if (response.ok) {
      const parsed = parseCandidTransactions(await response.json(), input.funderName);
      if (parsed?.grants.length) {
        candid = {
          status: "ok",
          grants: parsed.grants,
          totalMatched: parsed.totalMatched,
          checkedOn: new Date().toISOString().slice(0, 10),
          source: "candid",
          funderName: input.funderName,
        };
      }
    }
  } catch {
    candid = null;
  }

  // Candid can miss a small foundation, and its failures must not block the
  // free filing. One free call covers every missing or unusable Candid result.
  return candid ?? freeLookup(input);
}
