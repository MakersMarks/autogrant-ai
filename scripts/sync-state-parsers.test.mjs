import assert from "node:assert/strict";
import test from "node:test";
import { gateGrantRow } from "./grant-admission-gate.mjs";
import { toSiteGrant } from "./sync-state-parsers.mjs";

const TN = { code: "TN", name: "Tennessee", portalName: "Tennessee Arts Commission" };

const listing = {
  externalId: "arts-build-communities",
  title: "Arts Build Communities",
  agency: "Tennessee Arts Commission",
  closeDate: "2027-07-01",
  isRolling: false,
  applyUrl: "https://tnartscommission.org/grants/arts-build-communities/",
  awardCeiling: 25000,
  eligibleEntityTypes: ["for_profit", "small_business"],
  eligibilityQuote: "Eligible applicants include Tennessee for-profit businesses.",
};

test("maps a crawled listing to a state row", () => {
  const row = toSiteGrant(listing, TN);
  assert.equal(row.id, "tn-arts-build-communities");
  assert.deepEqual(row.eligible_states, ["TN"]);
  assert.deepEqual(row.geographic_scope.allowedStates, ["TN"]);
  assert.equal(row.status, "open");
  assert.equal(row.close_date, new Date("2027-07-01T00:00:00.000Z").toISOString());
  assert.equal(row.award_ceiling, 25000);
  assert.equal(row.source_system, "state_portal_crawler");
  assert.equal(row.source_external_id, "TN:arts-build-communities");
  assert.equal(
    row.geographic_scope.admission.eligibilityQuote,
    "Eligible applicants include Tennessee for-profit businesses.",
  );
});

test("keeps an unstated deadline as a request to check the portal", () => {
  const row = toSiteGrant({ ...listing, closeDate: null }, TN);
  assert.match(row.deadline, /Tennessee Arts Commission/);
  assert.equal(row.close_date, null);
  assert.equal(row.status, "unknown");
});

test("stores a rolling program as rolling, not as a date", () => {
  const row = toSiteGrant({ ...listing, closeDate: null, isRolling: true }, TN);
  assert.equal(row.is_rolling, true);
  assert.equal(row.deadline, "Rolling");
});

test("marks a closed listing closed without inventing a new date", () => {
  const row = toSiteGrant({ ...listing, status: "closed" }, TN);
  assert.equal(row.status, "closed");
  assert.equal(row.deadline, "Closed / Inactive");
});

test("treats a passed close date as closed", () => {
  const row = toSiteGrant({ ...listing, closeDate: "2020-01-01" }, TN);
  assert.equal(row.status, "closed");
});

test("keeps only the entity types the state published, with no default", () => {
  const row = toSiteGrant(
    { ...listing, eligibleEntityTypes: ["nonprofit_501c3", "individual"] },
    TN,
  );
  assert.deepEqual(row.eligible_entity_types, ["nonprofit_501c3", "individual"]);
  const unstated = toSiteGrant(listing, TN);
  assert.deepEqual(unstated.eligible_entity_types, ["for_profit", "small_business"]);
  const noTypes = toSiteGrant({ ...listing, eligibleEntityTypes: undefined }, TN);
  assert.deepEqual(noTypes.eligible_entity_types, []);
});

test("the strict gate admits a quoted for-profit listing and holds one without a quote", () => {
  const now = new Date("2026-12-27T12:00:00Z");
  const admitted = gateGrantRow(toSiteGrant({ ...listing, closeDate: "2027-07-01" }, TN, { now }), { now });
  assert.equal(admitted.verdict, "admit");

  const noQuote = toSiteGrant({ ...listing, eligibilityQuote: "" }, TN, { now });
  const held = gateGrantRow(noQuote, { now });
  assert.equal(held.verdict, "hold");
  assert.match(held.reasons.join(" "), /not quoted/u);

  const noWindow = toSiteGrant({ ...listing, closeDate: null }, TN, { now });
  const heldWindow = gateGrantRow(noWindow, { now });
  assert.equal(heldWindow.verdict, "hold");
  assert.match(heldWindow.reasons.join(" "), /open or rolling window/u);
});

test("uses a state summary when the parser did not write one", () => {
  const row = toSiteGrant(listing, TN);
  assert.match(row.summary_text, /Tennessee/);
  assert.match(row.summary_text, /Tennessee Arts Commission/);
});
