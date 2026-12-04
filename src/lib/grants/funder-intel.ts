/**
 * Free funder intelligence from public IRS filings.
 *
 * Paid grant platforms sell this as "990 data". AutoGrant reads the same public
 * record directly from ProPublica's Nonprofit Explorer API (no key, no cost) and
 * says plainly what a filing can and cannot prove: it is a historical tax
 * return, not an open application, and the recipients it paid appear in the
 * filing itself rather than in this summary.
 */

export type FunderFiling = {
  year: number;
  formType: string;
  assets: number | null;
  expenses: number | null;
  pdfUrl: string | null;
};

export type FunderIntel = {
  name: string;
  ein: string;
  location: string;
  /** "Private foundation (990-PF)", "Public charity (990)", … */
  organizationType: string;
  /** Total assets reported at the end of the latest filing's year. */
  latest: FunderFiling | null;
  filingsCount: number;
  propublicaUrl: string;
  /** What this record cannot tell the applicant. Shown with the numbers. */
  note: string;
};

const FORM_LABELS: Record<number, string> = {
  0: "Form 990",
  1: "Form 990-EZ",
  2: "Form 990-PF",
  3: "Form 990-T",
  4: "Form 990-N",
  5: "Form 990-BL",
  6: "Form 990-PF",
};

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function safePdfUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Read one ProPublica organization payload into the small set of facts the app
 * is willing to show. Unknown shapes return null rather than a half-filled
 * record, because a blank financial table is worse than no table.
 */
export function parseFunderIntel(payload: unknown): FunderIntel | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as { organization?: unknown; filings_with_data?: unknown };
  const organization = record.organization as
    | {
        name?: unknown;
        ein?: unknown;
        city?: unknown;
        state?: unknown;
        subsection_code?: unknown;
        subseccd?: unknown;
        ntee_code?: unknown;
      }
    | undefined;
  if (!organization || typeof organization.name !== "string" || !organization.name.trim()) {
    return null;
  }
  const ein =
    typeof organization.ein === "number"
      ? String(organization.ein)
      : typeof organization.ein === "string"
        ? organization.ein.trim()
        : "";
  if (!/^\d{2}-?\d{7}$|^\d{9}$/u.test(ein)) return null;

  const filings = Array.isArray(record.filings_with_data)
    ? (record.filings_with_data as Array<Record<string, unknown>>)
    : [];
  const parsed: FunderFiling[] = [];
  for (const filing of filings) {
    const year = finiteNumber(filing["tax_prd_yr"]) ?? finiteNumber(filing["tax_yr"]);
    if (year === null) continue;
    const formCode = finiteNumber(filing["formtype"]);
    const formType =
      (formCode !== null ? FORM_LABELS[formCode] : undefined) ??
      (formCode !== null ? `Form ${formCode}` : "Filing");
    parsed.push({
      year,
      formType,
      assets: finiteNumber(filing["totassetsend"]),
      expenses: finiteNumber(filing["totfuncexpns"]),
      pdfUrl: safePdfUrl(filing["pdf_url"]),
    });
  }
  parsed.sort((a, b) => b.year - a.year);

  const city = typeof organization.city === "string" ? organization.city.trim() : "";
  const state = typeof organization.state === "string" ? organization.state.trim() : "";
  const location = [city, state].filter(Boolean).join(", ");
  const latest = parsed[0] ?? null;
  const subsection =
    typeof organization.subsection_code === "number"
      ? organization.subsection_code
      : typeof organization.subseccd === "number"
        ? organization.subseccd
        : null;
  const organizationType = latest
    ? latest.formType === "Form 990-PF"
      ? "Private foundation (files Form 990-PF)"
      : `Tax-exempt organization (files ${latest.formType})`
    : subsection === 3
      ? "Tax-exempt organization (no financial filing indexed yet)"
      : "Tax-exempt organization (no financial filing indexed yet)";

  return {
    name: organization.name.trim(),
    ein,
    location,
    organizationType,
    latest,
    filingsCount: parsed.length,
    propublicaUrl: `https://projects.propublica.org/nonprofits/organizations/${ein.replace(/-/gu, "")}`,
    note: latest
      ? "An IRS filing is a historical return: it shows what this funder held and paid out in that year, not what it is accepting today. The recipients it funded are listed inside the filing itself."
      : "ProPublica has no financial filing indexed for this organization yet, so there is nothing to summarize. The official page remains the source of truth.",
  };
}

/** Rank search hits so an exact name beats a longer organization that contains it. */
export function pickBestFunderMatch(
  payload: unknown,
  wanted: string,
): { ein: string; name: string } | null {
  if (!payload || typeof payload !== "object") return null;
  const organizations = (payload as { organizations?: unknown }).organizations;
  if (!Array.isArray(organizations) || organizations.length === 0) return null;
  const normalize = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, " ")
      .trim();
  const target = normalize(wanted);
  let best: { ein: string; name: string; score: number } | null = null;
  for (const entry of organizations as Array<Record<string, unknown>>) {
    const name = typeof entry["name"] === "string" ? entry["name"] : "";
    const ein =
      typeof entry["ein"] === "number"
        ? String(entry["ein"])
        : typeof entry["ein"] === "string"
          ? entry["ein"]
          : "";
    if (!name.trim() || !ein) continue;
    const normalized = normalize(name);
    let score = 0;
    if (normalized === target) score = 3;
    else if (normalized.startsWith(target) || target.startsWith(normalized)) score = 2;
    else if (normalized.includes(target) || target.includes(normalized)) score = 1;
    if (!best || score > best.score) best = { ein, name, score };
  }
  return best && best.score > 0 ? { ein: best.ein, name: best.name } : null;
}
