import assert from "node:assert/strict";
import test from "node:test";

import {
  buildGrantTargets,
  isNationalRow,
  isOpenForProfitSupply,
  placesOfRow,
} from "./build-grant-targets.mjs";

const NOW = new Date("2026-12-27T12:00:00Z");

function row(overrides = {}) {
  return {
    id: "row-1",
    title: "Small Business Equipment Grant",
    status: "open",
    close_date: "2027-03-01T00:00:00.000Z",
    is_rolling: false,
    directory_only: false,
    eligible_entity_types: ["for_profit", "small_business"],
    eligible_states: ["IA"],
    geographic_scope: { level: "state_specific", allowedStates: ["IA"] },
    ...overrides,
  };
}

test("places and national flags come from the stored scope", () => {
  assert.deepEqual(placesOfRow(row()), ["IA"]);
  assert.equal(isNationalRow(row()), false);
  assert.equal(isNationalRow(row({ geographic_scope: { level: "national", allowedStates: [] }, eligible_states: ["ALL"] })), true);
  assert.equal(isNationalRow(row({ geographic_scope: { allowedStates: [] }, eligible_states: [] })), true);
});

test("supply excludes directory leads, closed rows, past dates and nonprofit-only rows", () => {
  assert.equal(isOpenForProfitSupply(row(), { today: "2026-12-27" }), true);
  assert.equal(isOpenForProfitSupply(row({ is_rolling: true, close_date: null }), { today: "2026-12-27" }), true);
  assert.equal(isOpenForProfitSupply(row({ directory_only: true }), { today: "2026-12-27" }), false);
  assert.equal(isOpenForProfitSupply(row({ status: "closed" }), { today: "2026-12-27" }), false);
  assert.equal(isOpenForProfitSupply(row({ status: "unknown" }), { today: "2026-12-27" }), false);
  assert.equal(
    isOpenForProfitSupply(row({ close_date: "2026-12-01T00:00:00.000Z" }), { today: "2026-12-27" }),
    false,
  );
  assert.equal(
    isOpenForProfitSupply(row({ eligible_entity_types: ["nonprofit_501c3"] }), { today: "2026-12-27" }),
    false,
  );
  assert.equal(isOpenForProfitSupply(row({ title: "Business Revolving Loan Fund" }), { today: "2026-12-27" }), false);
});

test("builds state gaps against founder demand and counts national supply once", () => {
  const rows = [
    row({ id: "ia-1" }),
    row({ id: "ia-2", is_rolling: true, close_date: null }),
    row({ id: "ia-nonprofit", eligible_entity_types: ["nonprofit_501c3"] }),
    row({ id: "ia-directory", directory_only: true }),
    row({ id: "mn-local", eligible_states: ["MN"], geographic_scope: { level: "local_county", allowedStates: ["MN"] } }),
    row({
      id: "national-1",
      eligible_states: ["ALL"],
      geographic_scope: { level: "national", allowedStates: [] },
    }),
    row({
      id: "national-2",
      eligible_states: ["ALL"],
      geographic_scope: { level: "national", allowedStates: [] },
    }),
    row({ id: "removed", close_date: "2027-03-01T00:00:00.000Z" }),
  ];
  const targets = buildGrantTargets({
    now: NOW,
    rows,
    removedIds: new Set(["removed"]),
    demand: {
      profileCount: 6,
      byState: { IA: 3, MN: 1, SC: 1, TN: 1 },
      bySector: { RETAIL: 2 },
      topFundingPurposes: ["equipment & machinery"],
    },
    minimumPerState: 10,
    nationalTarget: 5,
  });

  assert.equal(targets.supply.openForProfit, 5);
  assert.equal(targets.supply.stateSpecificOpenForProfit, 3);
  assert.equal(targets.supply.nationalOpenForProfit, 2);
  assert.deepEqual(targets.supply.statesWithSupply, ["IA", "MN"]);

  const byState = Object.fromEntries(targets.states.map((state) => [state.state, state]));
  assert.equal(byState.IA.current, 2);
  assert.equal(byState.IA.gap, 8);
  assert.equal(byState.IA.founders, 3);
  assert.equal(byState.MN.current, 1);
  assert.equal(byState.MN.gap, 9);
  assert.equal(byState.SC.current, 0);
  assert.equal(byState.SC.gap, 10);
  assert.equal(targets.coverage.statesWithDemand, 4);
  assert.equal(targets.coverage.statesInGap, 4);
  assert.equal(targets.national.current, 2);
  assert.equal(targets.national.gap, 3);
  assert.equal(targets.national.met, false);

  // Highest priority gap first: IA has 3 founders and a gap of 8.
  assert.equal(targets.gaps[0].state, "IA");
  assert.equal(targets.gaps[0].need, 8);
  assert.equal(targets.gaps.some((gap) => gap.area === "national" && gap.need === 3), true);
  assert.deepEqual(targets.demand.topFundingPurposes, ["equipment & machinery"]);
});

test("a state that reaches its target is marked met and leaves the gap queue", () => {
  const rows = Array.from({ length: 10 }, (_, index) => row({ id: `ia-${index}` }));
  const targets = buildGrantTargets({
    now: NOW,
    rows,
    demand: { profileCount: 1, byState: { IA: 1 } },
  });
  assert.equal(targets.states[0].current, 10);
  assert.equal(targets.states[0].gap, 0);
  assert.equal(targets.states[0].met, true);
  assert.equal(targets.coverage.statesMet, 1);
  assert.equal(targets.coverage.statesInGap, 0);
  assert.equal(targets.gaps.some((gap) => gap.area === "state"), false);
});

test("no founder demand yields no state targets instead of invented ones", () => {
  const targets = buildGrantTargets({ now: NOW, rows: [row()], demand: {} });
  assert.equal(targets.states.length, 0);
  assert.equal(targets.coverage.statesWithDemand, 0);
  assert.equal(targets.national.current, 0);
});
