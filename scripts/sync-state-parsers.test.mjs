import assert from "node:assert/strict";
import test from "node:test";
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

test("keeps the entity types the state published", () => {
  const row = toSiteGrant(
    { ...listing, eligibleEntityTypes: ["nonprofit_501c3", "individual"] },
    TN,
  );
  assert.deepEqual(row.eligible_entity_types, ["nonprofit_501c3", "individual"]);
  const fallback = toSiteGrant(listing, TN);
  assert.deepEqual(fallback.eligible_entity_types, [
    "for_profit",
    "small_business",
    "nonprofit_501c3",
  ]);
});

test("uses a state summary when the parser did not write one", () => {
  const row = toSiteGrant(listing, TN);
  assert.match(row.summary_text, /Tennessee/);
  assert.match(row.summary_text, /Tennessee Arts Commission/);
});
