import assert from "node:assert/strict";
import test from "node:test";

import { SCOUT_STATES } from "./scout-states.mjs";
import {
  buildStateQuery,
  scoutRowMatchesState,
  selectScoutStates,
  slugForId,
  tightenScoutGeography,
} from "./scout-helpers.mjs";

test("scout state list has 51 unique states and DC", () => {
  assert.equal(SCOUT_STATES.length, 51);
  assert.equal(new Set(SCOUT_STATES.map((state) => state.code)).size, 51);
  assert.ok(SCOUT_STATES.some((state) => state.code === "DC"));
});

test("scout rotation starts with never-checked states and spreads checks", () => {
  const now = new Date("2026-12-23T12:00:00Z");
  const batch = selectScoutStates({ states: SCOUT_STATES, perDay: 7, now });
  assert.equal(batch.length, 7);
  const stateLedger = Object.fromEntries(batch.map((state) => [state.code, { lastScoutAt: now.toISOString() }]));
  const next = selectScoutStates({ states: SCOUT_STATES, perDay: 7, stateLedger, now: new Date(now.getTime() + 86400000) });
  assert.equal(next.length, 7);
  assert.equal(next.some((state) => batch.some((picked) => picked.code === state.code)), false);
});

test("founder demand raises a state in the rotation", () => {
  const now = new Date("2026-12-23T12:00:00Z");
  const stateLedger = Object.fromEntries(SCOUT_STATES.map((state) => [state.code, { lastScoutAt: now.toISOString() }]));
  const picked = selectScoutStates({
    states: SCOUT_STATES,
    perDay: 1,
    stateLedger,
    demandByState: { OH: 5 },
    now: new Date(now.getTime() + 2 * 86400000),
  });
  assert.equal(picked[0].code, "OH");
});

test("a scout row must name the searched state", () => {
  assert.equal(scoutRowMatchesState({ states: ["OH"] }, "OH"), true);
  assert.equal(scoutRowMatchesState({ geographic_scope: { allowedStates: ["TX"] } }, "TX"), true);
  assert.equal(scoutRowMatchesState({ states: ["TX"] }, "OH"), false);
  assert.equal(scoutRowMatchesState({ states: [] }, "OH"), false);
  assert.equal(scoutRowMatchesState({ states: ["OH"] }, "oh"), true);
});

test("scout tightens an unstated page to the state its text names", () => {
  const row = {
    states: [],
    eligible_states: [],
    pool_tier: "foundation",
    grant_tier: "Foundation",
    geographic_restriction: null,
    geographic_scope: { level: "national", allowedStates: [] },
    summary_text: "Live page checked 2026-12-23. Geography: no geography named; open to all states until the funder says otherwise. The rest.",
  };
  const result = tightenScoutGeography(row, "OH", ["OH"]);
  assert.equal(result.ok, true);
  assert.deepEqual(result.row.states, ["OH"]);
  assert.deepEqual(result.row.eligible_states, ["OH"]);
  assert.equal(result.row.pool_tier, "state_territory");
  assert.equal(result.row.grant_tier, "State");
  assert.equal(result.row.geographic_scope.level, "state_specific");
  assert.match(result.row.summary_text, /Geography: page names OH\./u);
});

test("scout does not widen explicit national scope or accept another state", () => {
  const explicitNational = {
    states: [],
    geographic_scope: { level: "national", allowedStates: [] },
    summary_text: "Geography: national scope stated on the page.",
  };
  assert.equal(tightenScoutGeography(explicitNational, "OH", ["OH"]).ok, false);
  const unstated = {
    states: [],
    geographic_scope: { level: "national", allowedStates: [] },
    summary_text: "Geography: no geography named; open to all states.",
  };
  assert.equal(tightenScoutGeography(unstated, "OH", ["TX"]).ok, false);
  assert.equal(tightenScoutGeography(unstated, "OH", ["OH", "TX", "MI", "IN"]).ok, false);
});

test("state query and id slugs are deterministic", () => {
  assert.match(buildStateQuery({ name: "Ohio" }), /Ohio small business grant program for profit/u);
  assert.equal(slugForId("https://Example.gov/a b?x=1"), "example-gov-a-b-x-1");
});
