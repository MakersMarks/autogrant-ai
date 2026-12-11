/**
 * Free funder history from public IRS Form 990-PF filings.
 *
 * DataDawn's open 990 database is keyless. It resolves an exact organization
 * name to an EIN from the `returns` table, then returns the paid grant rows for
 * that EIN. Both calls run on the server. If the name is not an exact match,
 * AutoGrant reports that it could not confirm the funder; it never picks a
 * similar name or invents a grant.
 */

import { normalizeOrganizationName, stripEntitySuffix } from "./funder-name";
import type { FunderGrant, FunderHistoryLookup } from "./funder-history";

export { normalizeOrganizationName };

export const DATADAWN_RETURNS_API = "https://data.datadawn.org/990data_public/returns.json";
export const DATADAWN_GRANTS_API = "https://data.datadawn.org/990data_public/grants.json";
const TIMEOUT_MS = 12_000;
const MAX_ROWS = 100;

type JsonRecord = Record<string, unknown>;

export type PublicOrganization = {
  ein: string;
  name: string;
  state: string;
};

export type OrganizationMatch = { organization: PublicOrganization } | { ambiguous: true } | null;

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function finiteAmount(value: unknown): number | null {
  const amount =
    typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

function recordValue(value: unknown): JsonRecord | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : null;
}

function columnIndex(payload: unknown): {
  rows: unknown[][];
  at: (row: unknown[], column: string) => unknown;
} | null {
  const record = recordValue(payload);
  if (!record) return null;
  const columns = record["columns"];
  const rows = record["rows"];
  if (!Array.isArray(columns) || !Array.isArray(rows)) return null;
  const index = new Map<string, number>();
  columns.forEach((column, position) => {
    if (typeof column === "string") index.set(column, position);
  });
  const at = (row: unknown[], column: string): unknown => {
    const position = index.get(column);
    return position === undefined ? undefined : row[position];
  };
  return { rows: rows.filter((row): row is unknown[] => Array.isArray(row)), at };
}

/** The name to search, without a leading article or trailing punctuation. */
export function funderSearchName(funderName: string): string {
  return stripEntitySuffix(
    funderName.replace(/^the\s+/iu, "").replace(/[^\p{L}\p{N}\s&'-]+/gu, " "),
  )
    .replace(/\s+/gu, " ")
    .trim();
}

export function dataDawnReturnsUrl(funderName: string): string {
  const params = new URLSearchParams({
    org_name__contains: funderSearchName(funderName),
    _size: String(MAX_ROWS),
    _sort_desc: "tax_year",
  });
  return `${DATADAWN_RETURNS_API}?${params.toString()}`;
}

export function dataDawnGrantsUrl(ein: string): string {
  const params = new URLSearchParams({
    ein,
    grant_type: "paid",
    _size: String(MAX_ROWS),
    _sort_desc: "tax_year",
  });
  return `${DATADAWN_GRANTS_API}?${params.toString()}`;
}

/**
 * Read the 990-PF organizations Datasette returns. A missing or non-990-PF
 * return is not a usable match, and one EIN is kept once even when it filed
 * several years.
 */
export function parseDataDawnOrganizations(payload: unknown): PublicOrganization[] | null {
  const table = columnIndex(payload);
  if (!table) return null;
  const found = new Map<string, PublicOrganization>();
  for (const row of table.rows) {
    if (stringValue(table.at(row, "return_type")).toUpperCase() !== "990PF") continue;
    const name = stringValue(table.at(row, "org_name"));
    const rawEin = table.at(row, "ein");
    const ein = (typeof rawEin === "number" ? String(rawEin) : stringValue(rawEin)).replace(
      /\D/gu,
      "",
    );
    if (!name || !/^\d{9}$/u.test(ein)) continue;
    if (!found.has(ein)) {
      found.set(ein, {
        ein,
        name,
        state: stringValue(table.at(row, "state")),
      });
    }
  }
  return [...found.values()];
}

/**
 * An exact normalized name is the only safe match. A partial name could point
 * at a different family foundation, so AutoGrant stops instead.
 */
export function matchDataDawnOrganizations(
  organizations: PublicOrganization[],
  wantedName: string,
): OrganizationMatch {
  const wanted = normalizeOrganizationName(wantedName);
  if (!wanted) return null;
  const matches = organizations.filter(
    (organization) => normalizeOrganizationName(organization.name) === wanted,
  );
  if (matches.length === 1) return { organization: matches[0]! };
  if (matches.length > 1) return { ambiguous: true };
  return null;
}

export function matchDataDawnOrganization(payload: unknown, wantedName: string): OrganizationMatch {
  const organizations = parseDataDawnOrganizations(payload);
  if (!organizations) return null;
  return matchDataDawnOrganizations(organizations, wantedName);
}

/** True when the name exists in the index but may file a form other than 990-PF. */
export function hasExactDataDawnName(payload: unknown, wantedName: string): boolean {
  const table = columnIndex(payload);
  const wanted = normalizeOrganizationName(wantedName);
  if (!table || !wanted) return false;
  return table.rows.some(
    (row) => normalizeOrganizationName(stringValue(table.at(row, "org_name"))) === wanted,
  );
}

/**
 * Read the grant rows Datasette returns. Column names are used, not fixed
 * positions, so a schema addition cannot silently move a recipient into an
 * amount. Only paid rows with a recipient are kept.
 */
export function parseDataDawnGrants(
  payload: unknown,
  expectedEin?: string,
): { grants: FunderGrant[]; totalMatched: number } | null {
  const table = columnIndex(payload);
  if (!table) return null;

  const seen = new Set<string>();
  const grants: FunderGrant[] = [];
  for (const row of table.rows) {
    if (table.at(row, "repeats_earlier_line") === 1) continue;
    const recipient = stringValue(table.at(row, "recipient_name"));
    if (!recipient) continue;
    // The query asks for paid rows, but the parser enforces it too. A missing
    // type is not proof of a paid grant, so the row is dropped.
    if (stringValue(table.at(row, "grant_type")).toLowerCase() !== "paid") continue;
    if (expectedEin) {
      const rawEin = table.at(row, "ein");
      const rowEin = (typeof rawEin === "number" ? String(rawEin) : stringValue(rawEin)).replace(
        /\D/gu,
        "",
      );
      if (rowEin !== expectedEin) continue;
    }

    const amountUsd = finiteAmount(table.at(row, "amount"));
    const yearValue = table.at(row, "tax_year");
    const year =
      typeof yearValue === "number" || typeof yearValue === "string"
        ? String(yearValue).trim()
        : "";
    const purpose = stringValue(table.at(row, "purpose"));
    const location = [
      stringValue(table.at(row, "recipient_city")),
      stringValue(table.at(row, "recipient_state")),
    ]
      .filter(Boolean)
      .join(", ");
    const key = `${recipient.toLowerCase()}|${purpose.toLowerCase()}|${amountUsd ?? ""}|${year}`;
    if (seen.has(key)) continue;
    seen.add(key);
    grants.push({
      recipient,
      ...(location ? { recipientLocation: location } : {}),
      amountUsd,
      year,
      purpose,
      funder: "",
    });
  }

  grants.sort(
    (left, right) =>
      right.year.localeCompare(left.year) || (right.amountUsd ?? 0) - (left.amountUsd ?? 0),
  );
  return { grants, totalMatched: grants.length };
}

/** A plain sentence for a failed free-source call. */
export function freeGrantAccessReason(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  const status = /answered (\d{3})/u.exec(message)?.[1];
  if (status === "429") {
    return "The free public record service is busy right now. AutoGrant will retry when you reopen this tab.";
  }
  if (status === "404") {
    return "The free public record service did not find that filing. AutoGrant will retry when you reopen this tab.";
  }
  if (status && /^5\d\d$/u.test(status)) {
    return "The free public record service had a problem. AutoGrant will retry when you reopen this tab.";
  }
  return "Free IRS 990-PF history is unavailable right now. AutoGrant will retry when you reopen this tab.";
}

async function jsonFrom(url: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`The public record service answered ${response.status}.`);
  return response.json();
}

/**
 * The free lookup: exact name, EIN, then paid 990-PF grant rows. No key, no
 * account, and no request from the applicant.
 */
export async function lookupFreeFunderHistory(input: {
  funderName: string;
  funderType?: string | undefined;
}): Promise<FunderHistoryLookup> {
  const wantedName = input.funderName.trim();
  if (!wantedName) {
    return {
      status: "none",
      source: "irs_990pf",
      reason: "This grant does not name a funder, so there is no public record to check.",
    };
  }

  try {
    const organizationPayload = await jsonFrom(dataDawnReturnsUrl(wantedName));
    const organizations = parseDataDawnOrganizations(organizationPayload);
    if (!organizations) {
      return {
        status: "unavailable",
        source: "irs_990pf",
        reason: "The free IRS 990-PF index was returned in a form AutoGrant could not read.",
      };
    }
    const match = matchDataDawnOrganizations(organizations, wantedName);
    if (!match) {
      return {
        status: "none",
        source: "irs_990pf",
        reason: hasExactDataDawnName(organizationPayload, wantedName)
          ? "The free IRS index has this name, but not as a 990-PF filer. It may file a different IRS form, so there is no private-foundation grant list to show."
          : "The free IRS index has no organization with this exact name. AutoGrant will not guess a similar funder or show another funder's grants.",
      };
    }
    if ("ambiguous" in match) {
      return {
        status: "none",
        source: "irs_990pf",
        reason:
          "More than one organization has this exact name, so AutoGrant cannot confirm which one is the funder. It will not show another funder's grants.",
      };
    }

    const organization = match.organization;
    const parsed = parseDataDawnGrants(
      await jsonFrom(dataDawnGrantsUrl(organization.ein)),
      organization.ein,
    );
    if (!parsed) {
      return {
        status: "unavailable",
        source: "irs_990pf",
        reason: "The free IRS 990-PF record was returned in a form AutoGrant could not read.",
      };
    }
    if (!parsed.grants.length) {
      return {
        status: "none",
        source: "irs_990pf",
        reason: `${organization.name} has no paid grant rows in the free IRS 990-PF record. It may not be a private foundation, or this filing may not itemize grants.`,
      };
    }

    return {
      status: "ok",
      grants: parsed.grants.map((grant) => ({
        ...grant,
        funder: organization.name,
      })),
      totalMatched: parsed.totalMatched,
      checkedOn: new Date().toISOString().slice(0, 10),
      source: "irs_990pf",
      funderName: organization.name,
    };
  } catch (error) {
    return {
      status: "unavailable",
      source: "irs_990pf",
      reason: freeGrantAccessReason(error),
    };
  }
}
