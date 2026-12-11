/**
 * Candid Grants API reader.
 *
 * Candid is a paid database. The server calls it with one owner-level
 * subscription key, so an applicant never opens Candid, pastes a record or
 * enters a grant by hand. No key means no Candid data; AutoGrant never invents
 * a grant to fill the panel.
 */
export const CANDID_GRANTS_API = "https://api.candid.org/grants/v1";

export type CandidGrant = {
  recipient: string;
  amountUsd: number | null;
  year: string;
  purpose: string;
  funder: string;
};

export type CandidHistoryLookup =
  | {
      status: "ok";
      grants: CandidGrant[];
      totalMatched: number;
      checkedOn: string;
    }
  | { status: "not_configured"; reason: string }
  | { status: "not_applicable"; reason: string }
  | { status: "none"; reason: string }
  | { status: "unavailable"; reason: string };

export function normalizeFunderName(value: string): string {
  return value
    .toLowerCase()
    .replace(/^the\s+/u, "")
    .replace(/[^a-z0-9]+/gu, " ")
    .trim();
}

export function candidTransactionsUrl(funderName: string): string {
  const params = new URLSearchParams({
    query: funderName.trim(),
    include_gov: "no",
    sort_by: "year_issued",
    sort_order: "desc",
    page: "1",
    format: "json",
  });
  return `${CANDID_GRANTS_API}/transactions?${params.toString()}`;
}

function finiteAmount(value: unknown): number | null {
  const amount =
    typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Read only rows that name the requested funder. The Candid query searches
 * many fields, so a row can match on a recipient or a purpose and belong to a
 * different funder. Those rows are dropped rather than shown as this funder's
 * history.
 */
export function parseCandidTransactions(
  payload: unknown,
  wantedFunder: string,
): { grants: CandidGrant[]; totalMatched: number } | null {
  if (!payload || typeof payload !== "object") return null;
  const data = (payload as { data?: unknown }).data;
  if (!data || typeof data !== "object") return null;
  const rows = (data as { rows?: unknown }).rows;
  if (!Array.isArray(rows)) return null;

  const wanted = normalizeFunderName(wantedFunder);
  const grants: CandidGrant[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    const funder = stringValue(record["funder_name"]);
    const recipient = stringValue(record["recip_name"]);
    if (!funder || !recipient || normalizeFunderName(funder) !== wanted) continue;
    const rawYear = record["year_issued"];
    const year =
      typeof rawYear === "string"
        ? rawYear.trim()
        : typeof rawYear === "number"
          ? String(rawYear)
          : "";
    grants.push({
      funder,
      recipient,
      amountUsd: finiteAmount(record["amount_usd"]),
      year,
      purpose: stringValue(record["grant_description"]),
    });
  }

  grants.sort((a, b) => b.year.localeCompare(a.year) || (b.amountUsd ?? 0) - (a.amountUsd ?? 0));
  return { grants, totalMatched: grants.length };
}

/** A plain sentence for a failed Candid call. Never a silent empty panel. */
export function candidAccessReason(error: unknown): string {
  const status = /answered (\d{3})/u.exec(error instanceof Error ? error.message : "")?.[1];
  if (status === "401" || status === "403") {
    return "Candid refused the subscription key. AutoGrant will retry after the connection is fixed.";
  }
  if (status === "429") {
    return "Candid is busy right now. AutoGrant will retry when you reopen this tab.";
  }
  if (status && /^5\d\d$/u.test(status)) {
    return "Candid had a server problem. AutoGrant will retry when you reopen this tab.";
  }
  return "Candid grant history is unavailable right now. AutoGrant will retry when you reopen this tab.";
}
