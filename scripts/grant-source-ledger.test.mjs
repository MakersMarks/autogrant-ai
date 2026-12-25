import assert from "node:assert/strict";
import test from "node:test";

import {
  defaultLedger,
  isSourceDue,
  mergeLedgerRuntime,
  nextSchedule,
  noteRejectedCandidate,
  recordSourceRun,
  wasRecentlyRejected,
  DAY_MS,
} from "./grant-source-ledger.mjs";

const NOW = new Date("2026-12-23T12:00:00Z");

test("a new source is due and a good-yield source moves to daily", () => {
  assert.equal(isSourceDue(undefined, NOW), true);
  const schedule = nextSchedule(undefined, { status: "ok", rowsAdmitted: 3 }, NOW);
  assert.equal(schedule.cadenceDays, 1);
  assert.equal(schedule.status, "active");
  const entry = { lastCheckedAt: NOW.toISOString(), cadenceDays: 1 };
  assert.equal(isSourceDue(entry, new Date(NOW.getTime() + 12 * 60 * 60 * 1000)), false);
  assert.equal(isSourceDue(entry, new Date(NOW.getTime() + DAY_MS)), true);
});

test("zero rows slow a source down, capped at two weeks", () => {
  let entry = { cadenceDays: 1 };
  const seen = [];
  for (let i = 0; i < 6; i += 1) {
    const next = nextSchedule(entry, { status: "ok", rowsAdmitted: 0 }, NOW);
    seen.push(next.cadenceDays);
    entry = next;
  }
  assert.deepEqual(seen, [2, 4, 8, 14, 14, 14]);
  assert.equal(entry.emptyRuns, 6);
});

test("one or two rows keep a source every other day", () => {
  assert.equal(nextSchedule({ cadenceDays: 14 }, { status: "ok", rowsAdmitted: 2 }, NOW).cadenceDays, 2);
});

test("three failures pause a source for 30 days and force still runs it", () => {
  let entry = recordSourceRun(defaultLedger(NOW), {
    id: "local:test",
    kind: "local",
    label: "Test",
    url: "https://example.gov/grants",
    now: NOW,
    outcome: { status: "error", rowsFound: 0, message: "HTTP 500" },
  });
  const ledger = defaultLedger(NOW);
  for (let i = 0; i < 3; i += 1) {
    entry = recordSourceRun(ledger, {
      id: "local:test",
      kind: "local",
      label: "Test",
      url: "https://example.gov/grants",
      now: NOW,
      outcome: { status: "error", rowsFound: 0, message: "HTTP 500" },
    });
  }
  assert.equal(entry.consecutiveFailures, 3);
  assert.equal(entry.status, "paused");
  assert.ok(Date.parse(entry.pausedUntil) > NOW.getTime());
  assert.equal(isSourceDue(entry, new Date(NOW.getTime() + DAY_MS)), false);
  assert.equal(isSourceDue(entry, new Date(NOW.getTime() + DAY_MS), { force: true }), true);
  assert.equal(isSourceDue(entry, new Date(NOW.getTime() + 31 * DAY_MS)), true);
});

test("a success resets failures and totals add up", () => {
  const ledger = defaultLedger(NOW);
  for (let i = 0; i < 2; i += 1) {
    recordSourceRun(ledger, {
      id: "state:XX",
      kind: "state",
      label: "Example",
      now: NOW,
      outcome: { status: "error", rowsFound: 0, message: "boom" },
    });
  }
  const entry = recordSourceRun(ledger, {
    id: "state:XX",
    kind: "state",
    label: "Example",
    now: NOW,
    outcome: { status: "ok", rowsAdmitted: 4 },
  });
  assert.equal(entry.consecutiveFailures, 0);
  assert.equal(entry.status, "active");
  assert.equal(entry.cadenceDays, 1);
  assert.equal(entry.totalRuns, 3);
  assert.equal(entry.totalRows, 4);
});

test("cached runtime state keeps newer committed demand weights", () => {
  const committed = defaultLedger(NOW);
  committed.demand = {
    updatedAt: "2026-12-22T13:45:00.000Z",
    byState: { OH: 5 },
    bySector: { software: 2 },
    topFundingPurposes: ["growth"],
  };
  const runtime = defaultLedger(NOW);
  runtime.demand = {
    updatedAt: "2026-12-15T13:45:00.000Z",
    byState: { OH: 1 },
    bySector: {},
    topFundingPurposes: [],
  };
  runtime.updatedAt = "2026-12-23T16:40:00.000Z";
  runtime.states = { OH: { lastScoutAt: NOW.toISOString(), searches: 1 } };
  runtime.sources["state:OH"] = { id: "state:OH", totalRuns: 4, lastCheckedAt: NOW.toISOString() };
  const merged = mergeLedgerRuntime(committed, runtime);
  assert.deepEqual(merged.demand, committed.demand);
  assert.equal(merged.updatedAt, runtime.updatedAt);
  assert.equal(merged.sources["state:OH"].totalRuns, 4);
  assert.equal(merged.states.OH.searches, 1);
  assert.equal(mergeLedgerRuntime(committed, null), committed);
});

test("rejected candidates cool down and old ones are pruned", () => {
  const ledger = defaultLedger(NOW);
  noteRejectedCandidate(ledger, {
    url: "https://example.gov/blog/grant",
    host: "example.gov",
    state: "OH",
    reason: "article path",
    now: NOW,
  });
  assert.ok(wasRecentlyRejected(ledger, "https://example.gov/blog/grant", NOW));
  assert.equal(
    wasRecentlyRejected(ledger, "https://example.gov/blog/grant", new Date(NOW.getTime() + 15 * DAY_MS)),
    null,
  );
  noteRejectedCandidate(ledger, {
    url: "https://old.example.gov/x",
    state: "OH",
    reason: "x",
    now: new Date(NOW.getTime() - 61 * DAY_MS),
  });
  noteRejectedCandidate(ledger, {
    url: "https://fresh.example.gov/x",
    state: "OH",
    reason: "x",
    now: NOW,
  });
  assert.equal(ledger.rejected["https://old.example.gov/x"], undefined);
});
