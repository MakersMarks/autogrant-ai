/**
 * Pure helpers for the rotating state grant scout. Kept separate from the
 * network script so the rotation and eligibility checks can be unit-tested.
 */
import {
  directoryLeadFromHold,
  eligibilityQuoteFromText,
  gateGrantRow,
} from "./grant-admission-gate.mjs";
import { DAY_MS } from "./grant-source-ledger.mjs";
import { statesInText } from "../supabase/functions/_shared/funder-discovery.mjs";
import { extractRequiredDocuments } from "../supabase/functions/_shared/required-documents.mjs";
import { isRolling } from "./state-parsers/sc.mjs";
import { classifyHeldPage } from "./held-grant-review.mjs";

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

/**
 * The searches run for one state: general for-profit programs, city facade
 * and storefront programs (the largest real local supply), official .gov
 * program pages, and facade programs that state a first-come or rolling window.
 */
export function buildStateQueries(state) {
  return [
    buildStateQuery(state),
    `${state.name} city small business facade improvement grant apply`,
    `${state.name} small business grant application open deadline`,
    `${state.name} economic development small business grant apply online`,
  ];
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
  const scopeLevel = row?.geographic_scope?.level;
  const unstated =
    Array.isArray(row?.geographic_scope?.allowedStates) &&
    row.geographic_scope.allowedStates.length === 0 &&
    (scopeLevel === "national" || scopeLevel === "local_county") &&
    /Geography: (?:no geography named|local (?:city|county) program named on the page, state not stated)/u.test(
      summary,
    );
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
      grant_tier: scopeLevel === "local_county" ? "Local" : "State",
      geographic_restriction: scopeLevel === "local_county" ? "city" : "state",
      geographic_scope: {
        level: scopeLevel === "local_county" ? "local_county" : "state_specific",
        allowedStates: unique,
        ...(row?.geographic_scope?.admission
          ? { admission: row.geographic_scope.admission }
          : {}),
      },
      summary_text: summary.replace(
        /Geography: (?:no geography named|local (?:city|county) program named on the page, state not stated)[^.]*\./u,
        `Geography: page names ${unique.join(", ")}.`,
      ),
    },
  };
}

/**
 * Turn one fetched program page into an admitted scout row.
 *
 * The quote comes from the page's own words. The strict gate then decides:
 * hold when the page does not quote a business-eligible sentence, does not
 * state a place, or (for an actionable page) has no open or rolling window;
 * reject a loan, a past date or a nonprofit/city-only program.
 */
export function prepareScoutRow({
  candidate,
  pageText,
  stateCode,
  now = new Date(),
  nowIso = now.toISOString(),
}) {
  const quote = eligibilityQuoteFromText(pageText) ?? "";
  const scope =
    candidate?.geographic_scope && typeof candidate.geographic_scope === "object"
      ? candidate.geographic_scope
      : {};
  let row = {
    ...candidate,
    geographic_scope: {
      ...scope,
      admission: { eligibilityQuote: quote, checkedAt: nowIso },
    },
  };
  const geo = tightenScoutGeography(row, stateCode, statesInText(pageText));
  if (!geo.ok) return { ok: false, verdict: "reject", reasons: [geo.reason], row: null };
  row = geo.row;
  // Documents come from the page's own words when the row is admitted.
  row = { ...row, required_documents: extractRequiredDocuments(pageText) };
  // A page that says applications are first-come or accepted year-round has an
  // open window; keep that fact instead of holding the row for a missing date.
  if (!row.close_date && row.is_rolling !== true && isRolling(String(pageText).split(/\n+/u))) {
    row = {
      ...row,
      is_rolling: true,
      deadline: "Rolling",
      summary_text: `${String(row.summary_text ?? "").trim()} Applications are processed on a rolling or first-come basis.`.trim(),
    };
  }
  // The same page review that settles held rows also screens new scout
  // candidates: press releases, hubs, forms, aggregators, loan pages and
  // generic "Apply" pages never reach the gate as a program.
  const screen = classifyHeldPage({
    entry: {
      id: row.id,
      title: row.title,
      url: row.portal_url ?? row.direct_apply_url ?? candidate?.portal_url ?? "",
      state: String(stateCode ?? "").toUpperCase(),
      source: "state_scout",
      funder: row.funder_name ?? row.funder ?? "",
    },
    text: pageText,
    now,
  });
  if (screen.action === "reject") {
    return { ok: false, verdict: "reject", reasons: [screen.reason], row: null };
  }
  const gate = gateGrantRow(row, { now });
  if (gate.admitted) return { ok: true, row, quote };
  // A proven business program whose page prints no window is a useful lead, not
  // a lost row. It stays directory-only so it is never counted as open supply.
  const lead = directoryLeadFromHold(row, gate, { now });
  if (lead) {
    const leadGate = gateGrantRow(lead, { now });
    if (leadGate.admitted) return { ok: true, row: lead, quote, lead: true };
  }
  return { ok: false, verdict: gate.verdict, reasons: gate.reasons, row };
}

/** The stable row id for a scout source, matching programPageToSiteGrant. */
export function scoutRowId(situationKey, host, url) {
  const slug = String(`${host}${url}`)
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 200)
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 70);
  return `web-${situationKey}-${slug}`;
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
