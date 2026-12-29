import assert from "node:assert/strict";
import test from "node:test";

import { SCOUT_STATES } from "./scout-states.mjs";
import { programTextToSiteGrant } from "../supabase/functions/_shared/funder-discovery.mjs";
import {
  buildStateQueries,
  buildStateQuery,
  prepareScoutRow,
  scoutRowId,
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
  const queries = buildStateQueries({ name: "Ohio" });
  assert.equal(queries.length, 4);
  assert.match(queries[1], /Ohio city small business facade improvement grant apply/u);
  assert.match(queries[2], /Ohio small business grant application open deadline/u);
  assert.match(queries[3], /Ohio economic development small business grant apply online/u);
  assert.equal(
    scoutRowId("scout-oh", "example.org", "https://example.org/grant"),
    "web-scout-oh-example-orghttps-example-org-grant",
  );
});

function scoutCandidate(overrides = {}) {
  return {
    id: "web-scout-oh-example-orghttps-example-org-grant",
    title: "Example Facade Grant",
    funder_name: "City of Example",
    funder: "City of Example",
    funder_type: "government",
    award_floor: 0,
    award_ceiling: 5000,
    deadline: "2027-03-01",
    close_date: "2027-03-01",
    is_rolling: false,
    eligible_entity_types: ["for_profit"],
    eligible_states: ["OH"],
    states: ["OH"],
    pool_tier: "state_territory",
    grant_tier: "State",
    geographic_restriction: "state",
    geographic_scope: { level: "state_specific", allowedStates: ["OH"] },
    status: "open",
    directory_only: false,
    direct_apply_url: "https://example.org/grant",
    portal_url: "https://example.org/grant",
    is_free_to_apply: true,
    summary_text: "Live page checked 2026-12-27. Geography: page names OH.",
    prerequisites: ["Confirm the current cycle"],
    source_system: "state_scout",
    ...overrides,
  };
}

test("a scout page is admitted only with a quoted business sentence", () => {
  const now = new Date("2026-12-27T12:00:00Z");
  const quote = "Eligible applicants: Ohio for-profit small businesses and companies.";
  const admitted = prepareScoutRow({
    candidate: scoutCandidate(),
    pageText: `City of Example facade grant\n${quote}\nApply by March 1, 2027.\nRequired documents:\n- Business plan\n- Copy of your lease`,
    stateCode: "OH",
    now,
  });
  assert.equal(admitted.ok, true);
  assert.equal(admitted.row.geographic_scope.admission.eligibilityQuote, quote);
  assert.deepEqual(admitted.row.required_documents, ["Business plan", "Copy of your lease"]);

  const held = prepareScoutRow({
    candidate: scoutCandidate(),
    pageText: "City of Example facade grant\nApply by March 1, 2027.",
    stateCode: "OH",
    now,
  });
  assert.equal(held.ok, false);
  assert.equal(held.verdict, "hold");
  assert.match(held.reasons.join(" "), /not quoted/u);
  assert.deepEqual(held.row.required_documents, []);
});

test("a scout page with no stated place or window is held, and a nonprofit-only page is rejected", () => {
  const now = new Date("2026-12-27T12:00:00Z");
  const quote = "Eligible applicants: for-profit small businesses in the city.";
  const noPlace = prepareScoutRow({
    candidate: scoutCandidate({
      eligible_states: [],
      states: [],
      geographic_scope: { level: "national", allowedStates: [] },
      summary_text: "Live page checked 2026-12-27. Geography: no geography named; open to all states.",
    }),
    pageText: quote,
    stateCode: "OH",
    now,
  });
  assert.equal(noPlace.ok, false);
  assert.match(noPlace.reasons.join(" "), /geography does not name OH/u);

  // A proven business program with no printed window is kept as a lead, not an
  // open row: directory_only is true and the lead reason is recorded.
  const noWindow = prepareScoutRow({
    candidate: scoutCandidate({ close_date: null, deadline: "Check Current Cycle", is_rolling: false }),
    pageText: `${quote}\n${quote.replace("city", "city of Ohio")}`,
    stateCode: "OH",
    now,
  });
  assert.equal(noWindow.ok, true);
  assert.equal(noWindow.row.directory_only, true);
  assert.equal(noWindow.row.status, "unknown");
  assert.match(noWindow.row.geographic_scope.admission.leadReason, /no closing window/u);

  const nonprofitOnly = prepareScoutRow({
    candidate: scoutCandidate(),
    pageText: "Eligible applicants: 501(c)(3) nonprofits only. Ohio.",
    stateCode: "OH",
    now,
  });
  assert.equal(nonprofitOnly.ok, false);
  assert.equal(nonprofitOnly.verdict, "hold");
});

test("a first-come page is rolling and applicants-must-be wording proves a business may apply", () => {
  const now = new Date("2026-12-27T12:00:00Z");
  const text =
    "Applicants must be a Tennessee entity (i.e. agriculture, food, or forestry business, farmer). Applications are processed on a first-come, first-served basis, subject to funding availability. Nashville, TN.";
  const prepared = prepareScoutRow({
    candidate: scoutCandidate({
      close_date: null,
      deadline: "Check Current Cycle",
      eligible_states: ["TN"],
      states: ["TN"],
      geographic_scope: { level: "state_specific", allowedStates: ["TN"] },
    }),
    pageText: text,
    stateCode: "TN",
    now,
  });
  assert.equal(prepared.ok, true);
  assert.equal(prepared.row.is_rolling, true);
  assert.equal(prepared.row.deadline, "Rolling");

  const nonprofit = prepareScoutRow({
    candidate: scoutCandidate({
      close_date: null,
      deadline: "Check Current Cycle",
      eligible_states: ["TN"],
      states: ["TN"],
      geographic_scope: { level: "state_specific", allowedStates: ["TN"] },
    }),
    pageText: "Applicants must be a 501(c)(3) nonprofit organization. Nashville, TN.",
    stateCode: "TN",
    now,
  });
  assert.equal(nonprofit.ok, false);
  assert.equal(nonprofit.verdict, "hold");
});

test("a reader-text page becomes a row with its title, quote and place", () => {
  const nowIso = "2026-12-27T12:00:00.000Z";
  const text =
    "The City of North St. Paul offers the Facade Improvement Grant Program for commercial buildings. " +
    "Grant applications are accepted year-round on a rolling basis. " +
    "Eligible applicants: for-profit businesses and commercial property owners in North St. Paul, Minnesota. " +
    "The program supports exterior building improvements such as brick and window repair, storefronts, awnings, visible roof repairs, and other eligible exterior upgrades. " +
    "Up to $5,000 per project. Apply online at https://northstpaul.org/facade-application.";
  const row = programTextToSiteGrant({
    text,
    title: "Facade Improvement Program | City of North St. Paul",
    url: "https://northstpaul.org/1382/Facade-Improvement-Program",
    host: "northstpaul.org",
    situation: {
      key: "scout-mn",
      search: "Minnesota city small business facade improvement grant apply",
    },
    nowIso,
  });
  assert.ok(row);
  assert.equal(row.title, "Facade Improvement Program");
  assert.equal(row.geographic_scope.allowedStates[0], "MN");
  assert.match(row.funder_name, /North St\. Paul/u);
  assert.equal(row.directory_only, false);
});
