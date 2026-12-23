/**
 * Pure helpers for the rotating state grant scout. Kept separate from the
 * network script so the rotation and eligibility checks can be unit-tested.
 */
import { DAY_MS } from "./grant-source-ledger.mjs";

/**
 * Pick the states to search today. States with more founder demand get a boost,
 * and states that waited longest come first. The rotation is deterministic for
 * a given ledger, so a rerun on the same day chooses the same states.
 */
export function selectScoutStates({
  states,
  perDay,
  demandByState = {},
  stateLedger = {},
  now = new Date(),
}) {
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(String(now));
  const score = (state) => {
    const last = Date.parse(String(stateLedger[state.code]?.lastScoutAt ?? ""));
    const days = Number.isFinite(last) ? Math.max(0, (nowMs - last) / DAY_MS) : 30;
    const demand = Math.max(0, Number(demandByState[state.code] ?? 0));
    return (days + 1) * (1 + Math.min(demand, 10) * 0.25);
  };
  const limit = Math.max(0, Math.floor(Number(perDay) || 0));
  return [...states]
    .sort((a, b) => {
      const diff = score(b) - score(a);
      if (Math.abs(diff) > 1e-9) return diff;
      return a.code.localeCompare(b.code);
    })
    .slice(0, limit);
}

/** The search phrase sent for one state. It asks for for-profit small business money. */
export function buildStateQuery(state) {
  return `${state.name} small business grant program for profit`;
}

/** Accept a discovered page only when its own scope names the state being searched. */
export function scoutRowMatchesState(row, stateCode) {
  const code = String(stateCode ?? "").toUpperCase();
  if (!/^[A-Z]{2}$/u.test(code)) return false;
  const states = [
    ...(Array.isArray(row?.states) ? row.states : []),
    ...(Array.isArray(row?.eligible_states) ? row.eligible_states : []),
    ...(Array.isArray(row?.geographic_scope?.allowedStates) ? row.geographic_scope.allowedStates : []),
  ].map((value) => String(value).toUpperCase());
  return states.includes(code);
}

/**
 * Strict geography check for one scout page.
 *
 * A normal pass needs the page's derived scope to name the searched state.
 * The shared derivation leaves a state program "unstated" when it lives on a
 * non-.gov domain and never writes "State of Ohio". For that case only, accept
 * the page when it explicitly names the searched state and names no more than
 * three states in total, then tighten the row to those named states. A page
 * that explicitly states national scope is never widened or narrowed here.
 */
export function tightenScoutGeography(row, stateCode, namedStates = []) {
  const code = String(stateCode ?? "").toUpperCase();
  if (scoutRowMatchesState(row, code)) return { ok: true, row };
  const summary = String(row?.summary_text ?? "");
  const unstated =
    row?.geographic_scope?.level === "national" && /Geography: no geography named/u.test(summary);
  const unique = [
    ...new Set(
      (Array.isArray(namedStates) ? namedStates : [])
        .map((value) => String(value ?? "").toUpperCase())
        .filter((value) => /^[A-Z]{2}$/u.test(value)),
    ),
  ];
  if (!unstated || unique.length < 1 || unique.length > 3 || !unique.includes(code)) {
    return { ok: false, reason: `geography does not name ${code}` };
  }
  return {
    ok: true,
    row: {
      ...row,
      states: unique,
      eligible_states: unique,
      pool_tier: "state_territory",
      grant_tier: "State",
      geographic_restriction: "state",
      geographic_scope: { level: "state_specific", allowedStates: unique },
      summary_text: summary.replace(
        /Geography: no geography named[^.]*\./u,
        `Geography: page names ${unique.join(", ")}.`,
      ),
    },
  };
}

export function slugForId(value, max = 60) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/^https?:\/\//u, "")
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, max)
    .replace(/-+$/gu, "");
}
