#!/usr/bin/env node
/**
 * Weekly learning report.
 *
 * Reads aggregate product signals and writes an aggregate-only report. It
 * learns:
 *  - which sectors, states and funding purposes founders ask for (profiles),
 *  - which grants get opened, saved and turned into proposals (analytics),
 *  - why people say a grant is not a fit (analytics),
 *  - which applications are submitted, under review, awarded or not selected
 *    (applications table; this is the applied/won/lost outcome data),
 *  - which sources yield rows and which ones fail (source ledger).
 *
 * It writes the report to .github/grant-learning-report.json and saves the
 * demand counts into the source ledger so the scout searches high-demand states
 * first. No emails, user IDs or session IDs are written to either file.
 *
 * Flags: --dry-run prints the report without writing files.
 */
import fs from "node:fs";
import path from "node:path";
import { readLedger, writeLedger } from "./grant-source-ledger.mjs";
import { SCOUT_STATES } from "./scout-states.mjs";

export const REPORT_PATH = path.resolve(process.cwd(), ".github/grant-learning-report.json");
const WINDOW_DAYS = 90;
const EVENT_NAMES = [
  "grant_details_opened",
  "grant_proposal_started",
  "grant_saved_toggled",
  "grant_not_a_fit",
  "application_package_exported",
];
const STATUS_KEYS = ["draft", "submission_ready", "submitted", "under_review", "awarded", "not_selected"];
const TEST_EMAIL_PATTERNS = [
  /^qa[._-]/u,
  /^audit/u,
  /^autogrant\./u,
  /^buffy[._-]/u,
  /^live[._-]/u,
  /^iowa[._-]/u,
  /@autogrant\.(ai|org|test)$/u,
  /@autogrant-live\./u,
  /@autogrant-test\./u,
];

function isTestEmail(email) {
  const value = String(email ?? "").trim().toLowerCase();
  return Boolean(value) && TEST_EMAIL_PATTERNS.some((pattern) => pattern.test(value));
}

function stateFromProfile(profile) {
  const direct = String(profile?.state_of_formation ?? "").trim();
  const codes = new Set(SCOUT_STATES.map((state) => state.code));
  const nameMap = new Map(SCOUT_STATES.map((state) => [state.name.toLowerCase(), state.code]));
  if (codes.has(direct.toUpperCase())) return direct.toUpperCase();
  if (nameMap.has(direct.toLowerCase())) return nameMap.get(direct.toLowerCase());
  const location = String(profile?.location ?? "");
  const codeMatch = /(?:,\s*|\b)([A-Z]{2})\b\s*$/u.exec(location.trim());
  if (codeMatch && codes.has(codeMatch[1])) return codeMatch[1];
  const lower = location.toLowerCase();
  for (const [name, code] of nameMap) {
    if (lower.includes(name)) return code;
  }
  return null;
}

function countInto(target, key, amount = 1) {
  if (!key) return;
  target[key] = (target[key] ?? 0) + amount;
}

function topEntries(object, limit = 10) {
  return Object.entries(object)
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
    .slice(0, limit);
}

/** Pure aggregation over already-fetched rows. No network or file access. */
export function buildLearningReport({
  events = [],
  applications = [],
  profiles = [],
  ledger = { sources: {}, states: {} },
  now = new Date(),
}) {
  const statusCounts = Object.fromEntries(STATUS_KEYS.map((key) => [key, 0]));
  const applicationGrants = new Map();
  for (const row of applications) {
    const status = String(row?.status ?? "").split("::")[0].trim();
    if (!(status in statusCounts)) statusCounts[status] = 0;
    statusCounts[status] += 1;
    const grantId = String(row?.grant_id ?? "").trim();
    const grantName = String(row?.name ?? "").trim() || grantId || "Untitled grant";
    const key = grantId || grantName;
    const current = applicationGrants.get(key) ?? {
      grantId: grantId || null,
      grantName,
      total: 0,
      applied: 0,
      won: 0,
      lost: 0,
    };
    current.total += 1;
    if (["submitted", "under_review", "awarded", "not_selected"].includes(status)) current.applied += 1;
    if (status === "awarded") current.won += 1;
    if (status === "not_selected") current.lost += 1;
    applicationGrants.set(key, current);
  }
  const applied = statusCounts.submitted + statusCounts.under_review + statusCounts.awarded + statusCounts.not_selected;
  const won = statusCounts.awarded;
  const lost = statusCounts.not_selected;
  const decided = won + lost;

  const opened = new Map();
  const proposals = new Map();
  const fitReasons = {};
  const fitGrants = new Map();
  const fitSectors = {};
  let savedCount = 0;
  let exportedCount = 0;
  let fitResponses = 0;
  let eventCount = 0;

  for (const event of events) {
    const name = String(event?.event_name ?? event?.eventName ?? "");
    const props = event?.properties && typeof event.properties === "object" ? event.properties : {};
    eventCount += 1;
    const grantId = String(props.grantId ?? "").trim();
    const grantName = String(props.grantName ?? "").trim() || grantId;
    const grantKey = grantId || grantName;
    if (name === "grant_details_opened") {
      if (grantKey) {
        const item = opened.get(grantKey) ?? { grantId: grantId || null, grantName, count: 0 };
        item.count += 1;
        opened.set(grantKey, item);
      }
    } else if (name === "grant_proposal_started") {
      if (grantKey) {
        const item = proposals.get(grantKey) ?? { grantId: grantId || null, grantName, count: 0 };
        item.count += 1;
        proposals.set(grantKey, item);
      }
    } else if (name === "grant_saved_toggled") {
      if (props.saved === true) savedCount += 1;
    } else if (name === "application_package_exported") {
      exportedCount += 1;
    } else if (name === "grant_not_a_fit") {
      const reason = String(props.reason ?? "").trim();
      if (!reason) continue;
      fitResponses += 1;
      countInto(fitReasons, reason);
      const sector = String(props.sector ?? "").trim().toUpperCase();
      if (sector) countInto(fitSectors, sector);
      if (grantKey) {
        const item = fitGrants.get(grantKey) ?? { grantId: grantId || null, grantName, count: 0, reasons: {} };
        item.count += 1;
        countInto(item.reasons, reason);
        fitGrants.set(grantKey, item);
      }
    }
  }

  const byState = {};
  const bySector = {};
  const byFundingPurpose = {};
  let profileCount = 0;
  for (const profile of profiles) {
    if (isTestEmail(profile?.email)) continue;
    profileCount += 1;
    countInto(byState, stateFromProfile(profile));
    countInto(bySector, String(profile?.sector_code || profile?.industry || "").trim().toUpperCase());
    countInto(byFundingPurpose, String(profile?.funding_purpose ?? "").trim().toLowerCase().slice(0, 80));
  }

  const sources = Object.values(ledger?.sources ?? {}).filter(Boolean);
  const sourceSummary = {
    total: sources.length,
    active: sources.filter((entry) => entry.status === "active").length,
    paused: sources.filter((entry) => entry.status === "paused").length,
    scoutSources: sources.filter((entry) => entry.kind === "scout").length,
    rejectedCandidates: Object.keys(ledger?.rejected ?? {}).length,
    topYield: [...sources]
      .filter((entry) => (Number(entry.totalRows) || 0) > 0)
      .sort((a, b) => (Number(b.totalRows) || 0) - (Number(a.totalRows) || 0))
      .slice(0, 8)
      .map((entry) => ({
        id: entry.id,
        label: entry.label,
        state: entry.state ?? null,
        kind: entry.kind,
        cadenceDays: entry.cadenceDays,
        totalRows: Number(entry.totalRows) || 0,
        lastRows: Number(entry.lastRows) || 0,
      })),
    failures: sources
      .filter((entry) => entry.lastOutcome === "error" || entry.lastOutcome === "blocked")
      .slice(0, 10)
      .map((entry) => ({
        id: entry.id,
        label: entry.label,
        failures: Number(entry.consecutiveFailures) || 0,
        pausedUntil: entry.pausedUntil ?? null,
        lastError: entry.lastError ?? null,
      })),
  };

  const coveredStates = new Set(
    sources
      .filter((entry) => entry.kind !== "scout" && entry.status === "active" && entry.state)
      .map((entry) => String(entry.state).toUpperCase()),
  );
  const demandStates = Object.entries(byState).sort((a, b) => b[1] - a[1]);
  const uncoveredDemandStates = demandStates
    .filter(([code]) => !coveredStates.has(code))
    .map(([code, count]) => ({ state: code, founders: count }));

  const applicationGrantIds = new Set(
    [...applicationGrants.values()].map((item) => item.grantId).filter(Boolean),
  );
  const proposalsWithoutApplication = [...proposals.values()]
    .filter((item) => item.grantId && !applicationGrantIds.has(item.grantId))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  const recommendations = [];
  if (decided === 0) {
    recommendations.push(
      "No awarded or not-selected outcomes are recorded yet. Win rates wait for an application to be marked awarded or not selected.",
    );
  } else {
    recommendations.push(
      `${won} awarded and ${lost} not selected so far; overall win rate is ${Math.round((won / decided) * 100)}% across ${decided} decided applications.`,
    );
  }
  const topReason = topEntries(fitReasons, 1)[0];
  if (topReason) {
    recommendations.push(`Most common "not a fit" reason: ${topReason.key} (${topReason.count}).`);
  }
  if (uncoveredDemandStates.length > 0) {
    recommendations.push(
      `Founder demand has no active curated source in: ${uncoveredDemandStates.map((item) => `${item.state} (${item.founders})`).join(", ")}. The state scout uses demand when it picks tomorrow's batch.`,
    );
  }
  if (proposalsWithoutApplication.length > 0) {
    recommendations.push(
      `${proposalsWithoutApplication.length} grant(s) had a proposal started but no tracked application yet; remind founders to record outcomes so win rates improve.`,
    );
  }

  return {
    generatedAt: now.toISOString(),
    windowDays: WINDOW_DAYS,
    eventCount,
    outcomes: {
      statuses: statusCounts,
      applied,
      won,
      lost,
      decided,
      winRate: decided > 0 ? Math.round((won / decided) * 1000) / 1000 : null,
      byGrant: [...applicationGrants.values()].sort((a, b) => b.total - a.total || a.grantName.localeCompare(b.grantName)),
    },
    interest: {
      detailsOpened: topEntries(Object.fromEntries([...opened].map(([key, item]) => [key, item.count])), 10),
      openedGrants: [...opened.values()].sort((a, b) => b.count - a.count).slice(0, 10),
      proposalStarts: [...proposals.values()].sort((a, b) => b.count - a.count).slice(0, 10),
      saves: savedCount,
      packagesExported: exportedCount,
      proposalsWithoutApplication,
    },
    fitFeedback: {
      responses: fitResponses,
      reasons: topEntries(fitReasons),
      sectors: topEntries(fitSectors),
      grants: [...fitGrants.values()]
        .map((item) => ({
          ...item,
          topReason: Object.entries(item.reasons).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null,
        }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 10),
    },
    demand: {
      profileCount,
      byState,
      topStates: topEntries(byState, 15),
      bySector,
      topSectors: topEntries(bySector, 10),
      topFundingPurposes: topEntries(byFundingPurpose, 10),
    },
    sources: {
      ...sourceSummary,
      scoutStates: Object.fromEntries(
        Object.entries(ledger?.states ?? {}).map(([code, item]) => [
          code,
          {
            lastScoutAt: item?.lastScoutAt ?? null,
            searches: Number(item?.searches) || 0,
            admitted: Number(item?.admitted) || 0,
            rejected: Number(item?.rejected) || 0,
            lastError: item?.lastError ?? null,
          },
        ]),
      ),
    },
    recommendations,
  };
}

async function fetchAll(config, table, select, configure = (query) => query, maxRows = 10_000) {
  const rows = [];
  for (let offset = 0; offset < maxRows; offset += 1000) {
    let query = `${config.url}/rest/v1/${table}?select=${encodeURIComponent(select)}&limit=1000&offset=${offset}`;
    const extra = configure("");
    if (extra) query += `&${extra}`;
    const response = await fetch(query, { headers: config.headers });
    if (!response.ok) throw new Error(`${table} read failed: HTTP ${response.status}`);
    const page = await response.json();
    if (!Array.isArray(page)) break;
    rows.push(...page);
    if (page.length < 1000) break;
  }
  return rows;
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const now = new Date();
  const url = (process.env.SUPABASE_URL ?? "").replace(/\/+$/u, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) {
    console.log(JSON.stringify({ ok: true, reportSkipped: "SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set" }));
    return;
  }
  const config = {
    url,
    headers: {
      apikey: key,
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
  };
  const since = new Date(now.getTime() - WINDOW_DAYS * 86_400_000).toISOString();
  const events = await fetchAll(
    config,
    "analytics_events",
    "event_name,properties,created_at",
    (rest) =>
      [
        `event_name=in.(${EVENT_NAMES.join(",")})`,
        `created_at=gte.${encodeURIComponent(since)}`,
        "order=created_at.desc",
        rest,
      ]
        .filter(Boolean)
        .join("&"),
    5000,
  );
  const applications = await fetchAll(config, "applications", "grant_id,name,status,created_at");
  const profiles = await fetchAll(
    config,
    "profiles",
    "email,state_of_formation,location,sector_code,industry,funding_purpose",
  );
  const ledger = readLedger();
  const report = buildLearningReport({ events, applications, profiles, ledger, now });

  ledger.demand = {
    updatedAt: now.toISOString(),
    byState: report.demand.byState,
    bySector: report.demand.bySector,
    topFundingPurposes: report.demand.topFundingPurposes.map((item) => item.key),
    profileCount: report.demand.profileCount,
  };
  ledger.updatedAt = now.toISOString();

  if (dryRun) {
    console.log(JSON.stringify({ ok: true, dryRun: true, report, demandUpdate: ledger.demand }, null, 2));
    return;
  }
  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  writeLedger(ledger);
  console.log(
    JSON.stringify({
      ok: true,
      reportPath: path.relative(process.cwd(), REPORT_PATH),
      outcomes: report.outcomes.statuses,
      decided: report.outcomes.decided,
      winRate: report.outcomes.winRate,
      fitResponses: report.fitFeedback.responses,
      topStates: report.demand.topStates.slice(0, 3),
      activeSources: report.sources.active,
      pausedSources: report.sources.paused,
    }),
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(`::error::Grant learning report failed: ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  });
}
