/**
 * The grant source ledger: one tracked record per source page or state feed.
 *
 * The crawl schedule is no longer fixed. A source that returns several valid
 * rows is checked daily. A source with one or two rows slows to every other
 * day. A source with no rows backs off up to two weeks. Three failures in a row
 * pause it for 30 days. The daily job commits this file so the schedule changes
 * are visible in git history.
 *
 * The ledger is plain JSON and holds no personal data. Learning demand counts
 * live under `demand`; state scout rotation state lives under `states`.
 */
import fs from "node:fs";
import path from "node:path";

export const LEDGER_PATH = path.resolve(process.cwd(), ".github/grant-source-ledger.json");
export const DAY_MS = 86_400_000;
export const MAX_CADENCE_DAYS = 14;
export const PAUSE_DAYS = 30;

export function defaultLedger(now = new Date()) {
  return {
    version: 1,
    updatedAt: now.toISOString(),
    sources: {},
    rejected: {},
    states: {},
    demand: { updatedAt: null, byState: {}, bySector: {}, topFundingPurposes: [] },
  };
}

/** Read the ledger; a missing or damaged file starts a fresh one instead of failing. */
export function readLedger(filePath = LEDGER_PATH) {
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (!parsed || typeof parsed !== "object") return defaultLedger();
    const base = defaultLedger();
    return {
      ...base,
      ...parsed,
      version: 1,
      sources: parsed.sources && typeof parsed.sources === "object" ? parsed.sources : {},
      rejected: parsed.rejected && typeof parsed.rejected === "object" ? parsed.rejected : {},
      states: parsed.states && typeof parsed.states === "object" ? parsed.states : {},
      demand: {
        ...base.demand,
        ...(parsed.demand && typeof parsed.demand === "object" ? parsed.demand : {}),
      },
    };
  } catch {
    return defaultLedger();
  }
}

export function writeLedger(ledger, filePath = LEDGER_PATH) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(ledger, null, 2)}\n`, "utf8");
}

/**
 * Keep cached runtime state (schedule counters, rejected cooldowns and scout
 * rotation) but use the committed demand block when it is newer than the
 * cached copy. The weekly learning job can commit new demand weights while the
 * daily runtime state stays in the Actions cache.
 */
export function mergeLedgerRuntime(committed, runtime) {
  if (!runtime || typeof runtime !== "object") return committed ?? defaultLedger();
  const merged = { ...runtime };
  if (committed && typeof committed === "object") {
    const committedDemandAt = Date.parse(String(committed.demand?.updatedAt ?? ""));
    const runtimeDemandAt = Date.parse(String(runtime.demand?.updatedAt ?? ""));
    if (
      Number.isFinite(committedDemandAt) &&
      (!Number.isFinite(runtimeDemandAt) || committedDemandAt > runtimeDemandAt)
    ) {
      merged.demand = committed.demand;
    }
  }
  return merged;
}

/**
 * A source is due when it has never run, its pause has ended, or its own
 * cadence has elapsed. `force` is for a manual run of one source.
 */
export function isSourceDue(entry, now = new Date(), { force = false } = {}) {
  if (force) return true;
  if (!entry) return true;
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(String(now));
  if (!Number.isFinite(nowMs)) return true;
  if (entry.pausedUntil) {
    const pausedUntil = Date.parse(entry.pausedUntil);
    if (Number.isFinite(pausedUntil) && nowMs < pausedUntil) return false;
  }
  if (!entry.lastCheckedAt) return true;
  const last = Date.parse(entry.lastCheckedAt);
  if (!Number.isFinite(last)) return true;
  const cadence = Number.isFinite(entry.cadenceDays) && entry.cadenceDays > 0 ? entry.cadenceDays : 1;
  return nowMs >= last + cadence * DAY_MS;
}

/** The next cadence and pause state for one outcome. Pure and deterministic. */
export function nextSchedule(entry, outcome, now = new Date()) {
  const previous = entry ?? {};
  const previousCadence =
    Number.isFinite(previous.cadenceDays) && previous.cadenceDays > 0 ? previous.cadenceDays : 1;
  const rows = Number.isFinite(outcome?.rowsAdmitted)
    ? outcome.rowsAdmitted
    : Number.isFinite(outcome?.rowsFound)
      ? outcome.rowsFound
      : 0;
  if (outcome?.status === "ok") {
    const cadenceDays = rows >= 3 ? 1 : rows >= 1 ? 2 : Math.min(MAX_CADENCE_DAYS, Math.max(2, previousCadence * 2));
    return {
      status: "active",
      cadenceDays,
      consecutiveFailures: 0,
      emptyRuns: rows > 0 ? 0 : (Number(previous.emptyRuns) || 0) + 1,
      pausedUntil: null,
    };
  }
  const failures = (Number(previous.consecutiveFailures) || 0) + 1;
  const cadenceDays = Math.min(MAX_CADENCE_DAYS, Math.max(1, previousCadence * 2));
  const pausedUntil =
    failures >= 3 ? new Date(now.getTime() + PAUSE_DAYS * DAY_MS).toISOString() : null;
  return {
    status: pausedUntil ? "paused" : "active",
    cadenceDays,
    consecutiveFailures: failures,
    emptyRuns: Number(previous.emptyRuns) || 0,
    pausedUntil,
  };
}

/**
 * Record one run and update the source's own schedule. Mutates the ledger and
 * returns the updated entry.
 */
export function recordSourceRun(
  ledger,
  { id, kind, label, state, url, host, situationKey, search, now = new Date(), outcome },
) {
  if (!ledger.sources || typeof ledger.sources !== "object") ledger.sources = {};
  const at = now instanceof Date ? now : new Date(now);
  const previous = ledger.sources[id] ?? {
    id,
    kind,
    label,
    state: state ?? null,
    url: url ?? "",
    host: host ?? null,
    createdAt: at.toISOString(),
    cadenceDays: 1,
    totalRuns: 0,
    totalRows: 0,
    consecutiveFailures: 0,
    emptyRuns: 0,
  };
  const schedule = nextSchedule(previous, outcome, at);
  const rows = Number.isFinite(outcome?.rowsAdmitted)
    ? outcome.rowsAdmitted
    : Number.isFinite(outcome?.rowsFound)
      ? outcome.rowsFound
      : 0;
  const next = {
    ...previous,
    kind: kind ?? previous.kind,
    label: label ?? previous.label ?? id,
    state: state ?? previous.state ?? null,
    url: url ?? previous.url ?? "",
    host: host ?? previous.host ?? null,
    ...(situationKey ? { situationKey } : {}),
    ...(search ? { search } : {}),
    ...schedule,
    lastOutcome: outcome?.status ?? "error",
    lastRows: rows,
    lastError: outcome?.message ? String(outcome.message).slice(0, 300) : null,
    lastCheckedAt: at.toISOString(),
    totalRuns: (Number(previous.totalRuns) || 0) + 1,
    totalRows: (Number(previous.totalRows) || 0) + rows,
    updatedAt: at.toISOString(),
  };
  ledger.sources[id] = next;
  ledger.updatedAt = at.toISOString();
  return next;
}

/** Entries that are due now, optionally limited to one kind. */
export function dueSourceEntries(ledger, now = new Date(), { force = false, kind } = {}) {
  return Object.values(ledger?.sources ?? {})
    .filter((entry) => entry && (!kind || entry.kind === kind))
    .filter((entry) => isSourceDue(entry, now, { force }));
}

/**
 * A rejected candidate URL is remembered for a cooldown so the scout does not
 * re-read the same bad page every week. Old rejections are pruned.
 */
export function noteRejectedCandidate(ledger, { url, host, state, reason, now = new Date() }) {
  if (!ledger.rejected || typeof ledger.rejected !== "object") ledger.rejected = {};
  ledger.rejected[url] = {
    url,
    host: host ?? null,
    state: state ?? null,
    reason: String(reason ?? "rejected").slice(0, 200),
    rejectedAt: now.toISOString(),
  };
  const cutoff = now.getTime() - 60 * DAY_MS;
  for (const [key, entry] of Object.entries(ledger.rejected)) {
    const at = Date.parse(String(entry?.rejectedAt ?? ""));
    if (!Number.isFinite(at) || at < cutoff) delete ledger.rejected[key];
  }
  ledger.updatedAt = now.toISOString();
}

export function wasRecentlyRejected(ledger, url, now = new Date(), cooldownDays = 14) {
  const entry = ledger?.rejected?.[url];
  if (!entry) return null;
  const at = Date.parse(String(entry.rejectedAt ?? ""));
  if (!Number.isFinite(at)) return entry;
  return now.getTime() - at < cooldownDays * DAY_MS ? entry : null;
}
