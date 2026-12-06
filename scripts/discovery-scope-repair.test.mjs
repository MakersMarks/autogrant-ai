import assert from "node:assert/strict";
import test from "node:test";

import { scopeForRow, scopePatchFor } from "./discovery-scope-repair.mjs";

const base = {
  id: "x",
  states: ["ALL"],
  eligible_states: ["ALL"],
  geographic_restriction: "national",
  geographic_scope: { level: "national", allowedStates: [] },
  pool_tier: "federal",
  grant_tier: "Federal",
};

test("a city page is repaired to that city, and the change is written", () => {
  const row = {
    ...base,
    source_system: "web_discovery",
    portal_url:
      "https://www.cityofmadison.com/dpced/economic-development/funding/facade-improvement-grant-program",
    title: "Facade Improvement Grant Program",
    funder_name: "City of Madison Economic Development",
    summary_text: "Live page checked 2026-12-06: matching grants for facade work by businesses.",
  };
  const patch = scopePatchFor(row);
  assert.ok(patch, "the row is repaired");
  assert.equal(patch.geographic_restriction, "city");
  assert.deepEqual(patch.states, ["WI"]);
  assert.deepEqual(patch.eligible_states, ["WI"]);
  assert.equal(patch.pool_tier, "state_territory");
  assert.equal(patch.grant_tier, "Local");
});

test("a federal award record stays national even when a recipient is a city", () => {
  const row = {
    ...base,
    states: [],
    eligible_states: [],
    source_system: "usaspending_discovery",
    portal_url: "https://www.usaspending.gov/agency/department-of-housing-and-urban-development",
    title: "Public agencies and civic organizations: Department of Housing and Urban Development award record",
    funder_name: "Department of Housing and Urban Development",
    summary_text: "Recipients include CITY OF HOUSTON and CITY OF BALTIMORE.",
  };
  const patch = scopePatchFor(row);
  assert.ok(!patch || !patch.geographic_restriction, "no city restriction is written");
  assert.deepEqual(scopeForRow(row).states, []);
  assert.equal(scopeForRow(row).restriction, "national");
});

test("a foundation filing keeps no state restriction", () => {
  const row = {
    ...base,
    source_system: "propublica_foundations",
    portal_url: "https://projects.propublica.org/nonprofits/organizations/520591859",
    title: "Black and African American founders: Some Family Foundation",
    funder_name: "Some Family Foundation",
    summary_text: "Private grantmaking foundation in Baltimore, MD, matched by name.",
  };
  const patch = scopePatchFor(row);
  assert.equal(patch?.geographic_restriction ?? null, null);
  assert.deepEqual(patch?.states ?? [], []);
  assert.equal(patch?.grant_tier ?? "Foundation", "Foundation");
});
