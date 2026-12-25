#!/usr/bin/env node
/**
 * Daily DoD SBIR/STTR topic ingest.
 *
 * The public SBIR.gov Topics page only shows ten topics at a time and does not
 * carry the DoD cycles. DoD publishes every active topic in its own DSIP API,
 * including the 2 December 2026 releases that were missing from the directory.
 *
 * Rules:
 *  - only active solicitations are read;
 *  - an Open topic is written only when today sits inside its own open and close
 *    dates;
 *  - a Pre-Release topic is written as `upcoming`, with its future open date, so
 *    the calendar can show the day it opens;
 *  - the close date is the topic's own date, never the parent cycle's;
 *  - the quote is the topic title, copied from DSIP;
 *  - no award amount is invented, because the topic list does not publish one;
 *  - a failed or empty read never deletes the previous rows.
 *
 * Flags: --dry-run prints the count and sample rows without writing.
 */
import { isRepayableGrant } from "../supabase/functions/_shared/repayable-policy.mjs";
import {
  deleteRemovedSiteGrants,
  filterRemovedGrants,
  loadRemovedGrantIds,
} from "./removed-grants.mjs";

const SOLICITATIONS_URL = "https://www.dodsbirsttr.mil/topics/api/public/topics/solicitations";
const RELEASES_URL = "https://www.dodsbirsttr.mil/topics/api/public/baa/filter/release";
const TOPICS_URL = "https://www.dodsbirsttr.mil/topics/api/public/topics/search";
const SOURCE_SYSTEM = "dod_sbir_dsip";
const PAGE_SIZE = 100;
const REQUEST_HEADERS = {
  accept: "application/json",
  "user-agent": "AutoGrant/1.0 (+https://github.com/MakersMarks/autogrant-ai)",
};

const dryRun = process.argv.includes("--dry-run");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function isoDay(value) {
  const date = new Date(Number(value));
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : "";
}

function slug(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 80);
}

function clean(value, max = 160) {
  return String(value ?? "")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, max);
}

async function getJson(url, attempts = 3) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: REQUEST_HEADERS,
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await sleep(1_000 * attempt);
    }
  }
  throw new Error(`${url}: ${lastError instanceof Error ? lastError.message : "failed"}`);
}

function topicsUrl(cycleName, release, page) {
  const searchParam = {
    searchText: null,
    components: null,
    programYear: null,
    solicitationCycleNames: [cycleName],
    releaseNumbers: [release],
    // An empty status list returns every status in the release, including the
    // Pre-Release topics that are not open yet.
    topicReleaseStatus: [],
    modernizationPriorities: [],
    sortBy: "finalTopicCode,asc",
    technologyAreaIds: [],
    component: null,
    program: null,
  };
  return `${TOPICS_URL}?searchParam=${encodeURIComponent(JSON.stringify(searchParam))}&size=${PAGE_SIZE}&page=${page}`;
}

/** True only when DSIP says Open and today sits inside the topic's own window. */
export function isOpenTopic(topic, today = new Date().toISOString().slice(0, 10)) {
  if (!topic || topic.topicStatus !== "Open") return false;
  const start = isoDay(topic.topicStartDate);
  const end = isoDay(topic.topicEndDate);
  return Boolean(start && end && start <= today && end >= today);
}

/** True only when DSIP says Pre-Release and its open date is still ahead. */
export function isPreReleaseTopic(topic, today = new Date().toISOString().slice(0, 10)) {
  if (!topic || topic.topicStatus !== "Pre-Release") return false;
  const open = isoDay(topic.topicStartDate);
  return Boolean(open && open > today);
}

/**
 * The release list that holds the topic. The DSIP app ignores `?topic=`, so the
 * filtered release list is the closest page to the topic; the summary names the
 * topic code to find there. The topic search is the fallback when the cycle or
 * release is missing.
 */
export function topicPageUrl(topic, context = {}) {
  const cycleName = clean(context.cycleName ?? topic?.cycleName, 80);
  const release = Number(context.release ?? topic?.releaseNumber);
  if (cycleName && Number.isFinite(release) && release > 0) {
    return `https://www.dodsbirsttr.mil/topics-app/?baa=${encodeURIComponent(cycleName)}&release=${release}`;
  }
  return `https://www.dodsbirsttr.mil/topics-app/?topic=${encodeURIComponent(clean(topic?.topicCode, 60))}`;
}

/** One DSIP topic as a site_grants row. Date and quote come from the topic. */
export function topicToSiteGrant(topic, now = new Date(), context = {}) {
  const topicCode = clean(topic?.topicCode, 60);
  const topicId = clean(topic?.topicId, 120);
  const title = clean(topic?.topicTitle, 160);
  if (!topicCode || !topicId || title.length < 8) return null;
  const openDate = isoDay(topic.topicStartDate);
  const closeDate = isoDay(topic.topicEndDate);
  if (!openDate || !closeDate) return null;
  const program = clean(topic.program, 10) || "SBIR";
  const component = clean(topic.component, 40);
  const solicitation = clean(topic.solicitationTitle, 120);
  const nowIso = now.toISOString();
  const preRelease = topic?.topicStatus === "Pre-Release";
  const page = topicPageUrl(topic, context);
  const cycleName = clean(context.cycleName ?? topic?.cycleName, 80);
  const release = Number(context.release ?? topic?.releaseNumber);
  const findNote =
    cycleName && Number.isFinite(release) && release > 0
      ? `Find topic ${topicCode} in the release list.`
      : `Search the DSIP topic list for ${topicCode}.`;
  const summary =
    `Official DoD ${program} topic ${topicCode}: “${title}”. ` +
    (preRelease
      ? `Pre-release; opens ${openDate} and closes ${closeDate}. `
      : `Opened ${openDate} and closes ${closeDate}. `) +
    `${component ? `Component: ${component}. ` : ""}${solicitation ? `Solicitation: ${solicitation}. ` : ""}` +
    `${findNote} Submit through the DoD DSIP portal. The topic list does not publish an award amount; confirm the current topic notice.`;
  return {
    id: `dod-sbir-${slug(topicCode)}`,
    pool_tier: "federal_innovation",
    grant_tier: "Federal",
    title,
    funder_name: component
      ? `U.S. Department of Defense (${component})`
      : "U.S. Department of Defense",
    funder: component ? `U.S. Department of Defense (${component})` : "U.S. Department of Defense",
    funder_type: "government",
    award_floor: 0,
    award_ceiling: 0,
    min_months_in_business: null,
    eligible_states: [],
    states: [],
    application_time_minutes: 240,
    deadline: closeDate,
    open_date: openDate,
    close_date: closeDate,
    is_rolling: false,
    cost_sharing_required: false,
    cost_sharing_percentage: null,
    eligible_entity_types: ["for_profit"],
    demographic_set_asides: [],
    demographic_tags: [],
    requires_strict_demographic: false,
    required_documents: [],
    stage_tags: ["0_plus", "all_stages"],
    geographic_restriction: "national",
    geographic_scope: { level: "national", allowedStates: [] },
    application_method: "online_portal",
    direct_apply_url: page,
    official_application_url: page,
    portal_url: page,
    source_solicitation_url: page,
    is_free_to_apply: true,
    directory_only: false,
    status: preRelease ? "upcoming" : "open",
    summary_text: summary,
    prerequisites: [
      "U.S. small business concern",
      `The proposal must answer DoD ${program} topic ${topicCode}`,
      preRelease
        ? `Pre-release: applications open ${openDate}; confirm the topic is open before applying`
        : "Submit through the DoD DSIP portal",
      "No application fee stated",
    ],
    source_system: SOURCE_SYSTEM,
    source_external_id: topicId,
    last_synced_at: nowIso,
    updated_at: nowIso,
  };
}

function uniqueById(rows) {
  const byId = new Map();
  for (const row of rows) if (row) byId.set(row.id, row);
  return [...byId.values()];
}

/** Read every open topic in every active DoD cycle. */
export async function readOpenTopics(now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  const solicitations = await getJson(SOLICITATIONS_URL);
  const active = Array.isArray(solicitations?.active) ? solicitations.active : [];
  const rows = [];
  const failures = [];
  const cycles = [];
  for (const cycle of active) {
    const cycleName = clean(cycle?.cycleName, 80);
    if (!cycleName) continue;
    let releases = [];
    try {
      releases = await getJson(
        `${RELEASES_URL}?solicitationIds=${encodeURIComponent(cycleName)}&valueAsNumber=Y&searchByCycleName=Y`,
      );
    } catch (error) {
      failures.push({ cycleName, problem: error.message });
      continue;
    }
    for (const release of Array.isArray(releases) ? releases : []) {
      let page = 0;
      let open = 0;
      let upcoming = 0;
      while (page < 20) {
        let payload;
        try {
          payload = await getJson(topicsUrl(cycleName, release.key, page));
        } catch (error) {
          failures.push({ cycleName, release: release.key, problem: error.message });
          break;
        }
        const topics = Array.isArray(payload?.data) ? payload.data : [];
        for (const topic of topics) {
          const isOpen = isOpenTopic(topic, today);
          const isUpcoming = !isOpen && isPreReleaseTopic(topic, today);
          if (!isOpen && !isUpcoming) continue;
          const row = topicToSiteGrant(topic, now, { cycleName, release: release.key });
          if (
            row &&
            !isRepayableGrant({ id: row.id, title: row.title, summaryText: row.summary_text })
          ) {
            rows.push(row);
            if (isOpen) open += 1;
            else upcoming += 1;
          }
        }
        const total = Number(payload?.total ?? 0);
        if (topics.length < PAGE_SIZE || (page + 1) * PAGE_SIZE >= total) break;
        page += 1;
      }
      cycles.push({ cycleName, release: release.key, open, upcoming });
      await sleep(250);
    }
  }
  return { rows: uniqueById(rows), failures, cycles };
}

async function main() {
  const now = new Date();
  const { rows: fetchedRows, failures, cycles } = await readOpenTopics(now);
  const removedIds = loadRemovedGrantIds();
  const rows = filterRemovedGrants(fetchedRows, removedIds);
  const summary = {
    cycles: cycles.length,
    openTopics: rows.filter((row) => row.status === "open").length,
    upcomingTopics: rows.filter((row) => row.status === "upcoming").length,
    failures: failures.length,
  };
  if (failures.length) console.error(JSON.stringify({ failures: failures.slice(0, 5) }, null, 2));
  if (rows.length === 0) {
    console.error(JSON.stringify({ ok: false, ...summary }, null, 2));
    process.exitCode = 1;
    return;
  }
  if (dryRun) {
    console.log(
      JSON.stringify({ ok: true, dryRun: true, ...summary, rows: rows.slice(0, 3) }, null, 2),
    );
    return;
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    console.log(JSON.stringify({ ok: true, ...summary, dbSyncSkipped: "no Supabase credentials" }));
    return;
  }

  const base = supabaseUrl.replace(/\/+$/u, "");
  const headers = {
    apikey: serviceRoleKey,
    authorization: `Bearer ${serviceRoleKey}`,
    "content-type": "application/json",
  };
  for (let index = 0; index < rows.length; index += 200) {
    const response = await fetch(`${base}/rest/v1/site_grants?on_conflict=id`, {
      method: "POST",
      headers: { ...headers, prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(rows.slice(index, index + 200)),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`DoD SBIR upsert failed: ${response.status} ${detail.slice(0, 300)}`);
    }
  }

  // Remove topics that closed or left the active set. This runs only after a
  // successful read with rows, so a failed API call cannot empty the list.
  const desired = new Set(rows.map((row) => row.id));
  const listed = await fetch(
    `${base}/rest/v1/site_grants?select=id&source_system=eq.${encodeURIComponent(SOURCE_SYSTEM)}`,
    { headers },
  );
  if (!listed.ok) throw new Error(`DoD SBIR cleanup read failed: HTTP ${listed.status}`);
  const existing = await listed.json();
  const stale = (Array.isArray(existing) ? existing : [])
    .map((row) => String(row?.id ?? ""))
    .filter((id) => id && !desired.has(id));
  for (let index = 0; index < stale.length; index += 100) {
    const chunk = stale.slice(index, index + 100);
    const filter = `id=in.(${chunk.map((id) => `"${id}"`).join(",")})`;
    const response = await fetch(`${base}/rest/v1/site_grants?${filter}`, {
      method: "DELETE",
      headers: { ...headers, prefer: "return=minimal" },
    });
    if (!response.ok) throw new Error(`DoD SBIR cleanup failed: HTTP ${response.status}`);
  }
  await deleteRemovedSiteGrants({ supabaseUrl, serviceRoleKey, removedIds });
  console.log(JSON.stringify({ ok: true, ...summary, removedStale: stale.length }));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(`[dod-sbir] FAILED: ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  });
}
