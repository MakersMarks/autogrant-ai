/**
 * The owner's review list for IRS 990 grant candidates.
 *
 * A candidate reaches this file only when its filing showed real grants and the
 * funder's own page said the programme is open to a for-profit business, with an
 * amount and a deadline or rolling intake. The scrub writes the file; the owner
 * page reads it. A founder never sees an unreviewed row.
 */

export type FoundationCandidate = {
  id: string;
  ein: string;
  /** The foundation that filed the 990. */
  funder: string;
  /** The programme name from the funder's page. */
  title: string;
  /** One plain sentence for a founder. */
  summary: string;
  amountMin: number | null;
  amountMax: number | null;
  /** An ISO date, or "Rolling". */
  deadline: string;
  isRolling: boolean;
  applyUrl: string;
  sourceUrl: string;
  /** The sentence from the funder's page that proves the facts. */
  quote: string;
  eligibility: string;
  checkedOn: string;
  state: string;
  /** "private_foundation" or "nonprofit", from the form that was filed. */
  funderType?: string;
};

export type FoundationDecision = "approved" | "skipped";

const MAX_TEXT = 400;

function text(value: unknown, limit = MAX_TEXT): string {
  return typeof value === "string" ? value.replace(/\s+/gu, " ").trim().slice(0, limit) : "";
}

function money(value: unknown): number | null {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? Math.round(amount) : null;
}

function httpsUrl(value: unknown): string {
  const raw = text(value, 500);
  if (!/^https:\/\/[^\s]+$/u.test(raw)) return "";
  try {
    return new URL(raw).toString();
  } catch {
    return "";
  }
}

/** One row, or null when a fact the order needs is missing. */
export function parseCandidate(value: unknown): FoundationCandidate | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const id = text(row["id"], 90);
  const funder = text(row["funder"], 160);
  const title = text(row["title"], 160);
  const sourceUrl = httpsUrl(row["sourceUrl"]);
  const applyUrl = httpsUrl(row["applyUrl"]);
  const quote = text(row["quote"], 300);
  const rawState = text(row["state"], 10);
  if (!/^[A-Za-z]{2}$/u.test(rawState)) return null;
  const state = rawState.toUpperCase();
  const checkedOn = text(row["checkedOn"], 10);
  const amountMax = money(row["amountMax"]);
  if (!id || !funder || !title || !sourceUrl || !applyUrl || !quote) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(checkedOn)) return null;
  if (amountMax === null) return null;
  return {
    id,
    ein: text(row["ein"], 10),
    funder,
    title,
    summary: text(row["summary"], 300),
    amountMin: money(row["amountMin"]),
    amountMax,
    deadline: text(row["deadline"], 40),
    isRolling: row["isRolling"] === true,
    applyUrl,
    sourceUrl,
    quote,
    eligibility: text(row["eligibility"], 200),
    checkedOn,
    state,
    funderType: row["funderType"] === "nonprofit" ? "nonprofit" : "private_foundation",
  };
}

/** Every valid row in a stored file. */
export function readCandidates(raw: unknown): FoundationCandidate[] {
  const rows = raw && typeof raw === "object" ? (raw as Record<string, unknown>)["rows"] : [];
  if (!Array.isArray(rows)) return [];
  const seen = new Set<string>();
  const out: FoundationCandidate[] = [];
  for (const value of rows) {
    const row = parseCandidate(value);
    if (!row || seen.has(row.id)) continue;
    seen.add(row.id);
    out.push(row);
  }
  return out;
}

/**
 * The row written to `site_grants` when the owner says yes. It is built here,
 * not copied from the stored file, so a hand-edited file cannot write arbitrary
 * columns. A row without a verified amount or link is refused.
 */
export function buildSiteGrantRow(candidate: FoundationCandidate): Record<string, unknown> | null {
  const amountMax = money(candidate.amountMax);
  if (amountMax === null) return null;
  const applyUrl = httpsUrl(candidate.applyUrl);
  const sourceUrl = httpsUrl(candidate.sourceUrl);
  if (!applyUrl || !sourceUrl) return null;
  const rolling = candidate.isRolling;
  const closeDate =
    !rolling && /^\d{4}-\d{2}-\d{2}$/u.test(candidate.deadline) ? candidate.deadline : null;
  return {
    id: candidate.id,
    title: candidate.title,
    funder: candidate.funder,
    funder_name: candidate.funder,
    funder_type: candidate.funderType === "nonprofit" ? "nonprofit" : "private_foundation",
    pool_tier: "foundation",
    grant_tier: "Foundation",
    amount_min: money(candidate.amountMin) ?? 0,
    amount_max: amountMax,
    award_floor: money(candidate.amountMin) ?? 0,
    award_ceiling: amountMax,
    status: "open",
    deadline: rolling ? "Rolling" : candidate.deadline,
    close_date: closeDate,
    is_rolling: rolling,
    eligible_entity_types: ["for_profit"],
    eligible_states: [candidate.state],
    states: [candidate.state],
    directory_only: false,
    summary_text: candidate.summary,
    direct_apply_url: applyUrl,
    portal_url: applyUrl,
    source_solicitation_url: sourceUrl,
    geographic_scope: { level: "state_specific", allowedStates: [candidate.state] },
    geographic_restriction: "state",
    application_method: "online_portal",
    is_free_to_apply: true,
  };
}

/** Rows the owner has not decided yet. */
export function pendingCandidates(
  candidates: readonly FoundationCandidate[],
  decisions: Readonly<Record<string, FoundationDecision>>,
): FoundationCandidate[] {
  return candidates.filter((candidate) => !decisions[candidate.id]);
}
