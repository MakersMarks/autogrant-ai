/**
 * Repair the geography on discovered rows that were already written.
 *
 * Every discovered row used to be stored as `geographic_restriction: "national"`
 * with `states: ["ALL"]`, whatever the page said. Fixing the writer only helps the
 * next crawl, and the web pass rotates through situations, so rows written before
 * the fix would keep claiming the whole country for weeks. This pass reads the
 * rows back and re-derives geography from the evidence stored beside them (the
 * page URL, its title, the funder name and the checked-page summary), then
 * rewrites only the fields that changed.
 *
 * It never invents geography: a page with no place named becomes unstated, and a
 * row whose check summary says a state is the foundation's filing address keeps
 * no restriction. Non-program rows (aggregator sign-up pages) are removed, since
 * a login page is not a grant.
 */
import { deriveGeographicScope, isNoiseSearchHost } from "../supabase/functions/_shared/funder-discovery.mjs";

export const DISCOVERY_SYSTEMS = Object.freeze([
  "web_discovery",
  "propublica_foundations",
  "usaspending_discovery",
]);

const COLUMNS = [
  "id",
  "title",
  "funder_name",
  "funder",
  "portal_url",
  "states",
  "eligible_states",
  "geographic_restriction",
  "geographic_scope",
  "summary_text",
  "source_system",
  "pool_tier",
  "grant_tier",
].join(",");

/** A page that only asks you to sign up is not a program. */
const NON_PROGRAM_PATH = /\/(?:sign-?up|log-?in|subscribe|newsletter|register)(?:\/|$)/iu;

function hostOf(url) {
  try {
    return new URL(String(url ?? "")).hostname.toLowerCase().replace(/^www\./u, "");
  } catch {
    return "";
  }
}

function sameList(a, b) {
  const left = Array.isArray(a) ? [...a].sort() : [];
  const right = Array.isArray(b) ? [...b].sort() : [];
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function sameScope(a, b) {
  if (!a || !b) return a === b;
  return (
    a.level === b.level &&
    sameList(a.allowedStates, b.allowedStates) &&
    sameList(a.allowedCities, b.allowedCities) &&
    sameList(a.allowedCounties, b.allowedCounties)
  );
}

/**
 * The geography a row's *source* can support. A federal award record is national
 * because it is a closed award by a federal agency — its recipient list can name
 * "City of Houston" without making it a Houston program. A ProPublica row is a
 * tax filing, whose address is not an eligibility rule. Only a fetched web page
 * is re-read, because that is the only source whose text is the program's own.
 */
export function scopeForRow(row) {
  if (row?.source_system === "usaspending_discovery") {
    return {
      restriction: "national",
      states: [],
      scope: { level: "national", allowedStates: [] },
    };
  }
  if (row?.source_system === "propublica_foundations") {
    return {
      restriction: null,
      states: [],
      scope: { level: "national", allowedStates: [] },
    };
  }
  return deriveGeographicScope({
    url: String(row?.portal_url ?? ""),
    title: row?.title ?? "",
    funder: row?.funder_name ?? row?.funder ?? "",
    text: row?.summary_text ?? "",
  });
}

/** The row fields geography changes, or null when the row needs no repair. */
export function scopePatchFor(row) {
  const derived = scopeForRow(row);
  const states = derived.states;
  const patch = {};
  if (!sameList(row?.states, states)) patch.states = states;
  if (!sameList(row?.eligible_states, states)) patch.eligible_states = states;
  if ((row?.geographic_restriction ?? null) !== derived.restriction) {
    patch.geographic_restriction = derived.restriction;
  }
  if (!sameScope(row?.geographic_scope ?? null, derived.scope)) {
    patch.geographic_scope = derived.scope;
  }
  const tier = tierFor(derived, row);
  if (row?.pool_tier && row.pool_tier !== tier.poolTier) patch.pool_tier = tier.poolTier;
  if (row?.grant_tier && row.grant_tier !== tier.grantTier) patch.grant_tier = tier.grantTier;
  return Object.keys(patch).length ? patch : null;
}

function tierFor(scope, row) {
  if (scope.restriction === "city" || scope.restriction === "county") {
    return { poolTier: "state_territory", grantTier: "Local" };
  }
  if (scope.restriction === "state") {
    return { poolTier: "state_territory", grantTier: "State" };
  }
  if (row?.source_system === "propublica_foundations") {
    return { poolTier: "foundation", grantTier: "Foundation" };
  }
  return {
    poolTier: row?.pool_tier ?? "federal",
    grantTier: row?.grant_tier ?? "Federal",
  };
}

/**
 * Re-derive geography for every discovered row and write back the differences.
 * Returns counts and a sample so a nightly log can show what moved.
 */
export async function repairDiscoveryScope(supabase, { dryRun = false, sampleSize = 10 } = {}) {
  const { data, error } = await supabase
    .from("site_grants")
    .select(COLUMNS)
    .in("source_system", DISCOVERY_SYSTEMS)
    .limit(2000);
  if (error) throw new Error(`Could not read discovered rows: ${error.message}`);

  const rows = Array.isArray(data) ? data : [];
  const updates = [];
  const removals = [];
  const sample = [];

  for (const row of rows) {
    const host = hostOf(row.portal_url);
    // Only the web pass can find a non-program page: its search results include
    // aggregators and sign-up pages. Award rows link to usaspending.gov and
    // foundation rows to ProPublica by design, so those are never removed here.
    const nonProgram =
      row.source_system === "web_discovery" &&
      (isNoiseSearchHost(host) || NON_PROGRAM_PATH.test(String(row.portal_url ?? "")));
    if (nonProgram) {
      removals.push(row.id);
      if (sample.length < sampleSize) {
        sample.push({ id: row.id, action: "remove", reason: "not a program page" });
      }
      continue;
    }
    const patch = scopePatchFor(row);
    if (!patch) continue;
    updates.push({ id: row.id, ...patch });
    if (sample.length < sampleSize) {
      sample.push({
        id: row.id,
        action: "update",
        from: {
          restriction: row.geographic_restriction,
          states: row.states,
        },
        to: {
          restriction: patch.geographic_restriction ?? row.geographic_restriction,
          states: patch.states ?? row.states,
        },
      });
    }
  }

  if (!dryRun) {
    for (const update of updates) {
      const { id, ...patch } = update;
      const { error: patchError } = await supabase.from("site_grants").update(patch).eq("id", id);
      if (patchError) throw new Error(`Could not repair ${id}: ${patchError.message}`);
    }
    for (let index = 0; index < removals.length; index += 100) {
      const chunk = removals.slice(index, index + 100);
      const { error: deleteError } = await supabase.from("site_grants").delete().in("id", chunk);
      if (deleteError) throw new Error(`Could not remove non-program rows: ${deleteError.message}`);
    }
  }

  return {
    scanned: rows.length,
    updated: updates.length,
    removed: removals.length,
    dryRun,
    sample,
  };
}
