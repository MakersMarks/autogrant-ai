import assert from "node:assert/strict";
import test from "node:test";

import { repairDiscoveryScope, scopeForRow, scopePatchFor } from "./discovery-scope-repair.mjs";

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
    title:
      "Public agencies and civic organizations: Department of Housing and Urban Development award record",
    funder_name: "Department of Housing and Urban Development",
    summary_text: "Recipients include CITY OF HOUSTON and CITY OF BALTIMORE.",
  };
  const patch = scopePatchFor(row);
  assert.ok(!patch || !patch.geographic_restriction, "no city restriction is written");
  assert.deepEqual(scopeForRow(row).states, []);
  assert.equal(scopeForRow(row).restriction, "national");
});

/** A minimal stand-in for the Supabase client: records updates and any delete. */
function stubClient(rows) {
  const state = { deletes: [], updates: [] };
  const client = {
    from() {
      const builder = {
        select() {
          return builder;
        },
        in() {
          return builder;
        },
        limit: async () => ({ data: rows, error: null }),
        update(patch) {
          return {
            eq: async (column, value) => {
              state.updates.push({ column, value, patch });
              return { error: null };
            },
          };
        },
        delete() {
          return {
            in: async (column, ids) => {
              state.deletes.push({ column, ids });
              return { error: null };
            },
          };
        },
      };
      return builder;
    },
  };
  return { client, state };
}

test("the repair updates geography and never deletes a row", async () => {
  const cityRow = {
    ...base,
    id: "web-main-street-cityofmadison-comhttps-www-cityofmadison-com-dpced-economic-developmen",
    source_system: "web_discovery",
    portal_url:
      "https://www.cityofmadison.com/dpced/economic-development/funding/facade-improvement-grant-program",
    title: "Facade Improvement Grant Program",
    funder_name: "City of Madison Economic Development",
    summary_text: "Live page checked 2026-12-06: matching grants for facade work by businesses.",
  };
  // A sign-up page used to be deleted by this pass. It must survive untouched
  // apart from its geography fields, and be reported for a person to review.
  const signupRow = {
    ...base,
    id: "web-main-street-example-orghttps-example-org-sign-up",
    source_system: "web_discovery",
    portal_url: "https://example.org/sign-up",
    title: "Create your account",
    funder_name: "Example",
    summary_text: "Live page checked 2026-12-06: sign up for grants.",
  };
  const { client, state } = stubClient([cityRow, signupRow]);
  const result = await repairDiscoveryScope(client);

  assert.deepEqual(state.deletes, [], "the repair never deletes");
  assert.equal(result.updated, 2);
  const cityPatch = state.updates.find((entry) => entry.value === cityRow.id);
  assert.equal(cityPatch.patch.geographic_restriction, "city");
  assert.deepEqual(cityPatch.patch.states, ["WI"]);
  assert.deepEqual(
    result.nonProgram.map((entry) => entry.id),
    [signupRow.id],
  );
  assert.ok(!("removed" in result), "no removed count is reported");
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
