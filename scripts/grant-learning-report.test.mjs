import assert from "node:assert/strict";
import test from "node:test";

import { buildLearningReport } from "./grant-learning-report.mjs";

const NOW = new Date("2026-12-23T12:00:00Z");

test("learning report counts applied, won and lost outcomes", () => {
  const report = buildLearningReport({
    now: NOW,
    applications: [
      { grant_id: "g1", name: "Main Street Grant", status: "submitted" },
      { grant_id: "g1", name: "Main Street Grant", status: "awarded" },
      { grant_id: "g2", name: "Rural Grant", status: "not_selected" },
      { grant_id: "g3", name: "Draft Grant", status: "draft::some-confirmation" },
    ],
  });
  assert.equal(report.outcomes.statuses.submitted, 1);
  assert.equal(report.outcomes.statuses.awarded, 1);
  assert.equal(report.outcomes.statuses.not_selected, 1);
  assert.equal(report.outcomes.statuses.draft, 1);
  assert.equal(report.outcomes.applied, 3);
  assert.equal(report.outcomes.won, 1);
  assert.equal(report.outcomes.lost, 1);
  assert.equal(report.outcomes.decided, 2);
  assert.equal(report.outcomes.winRate, 0.5);
  const g1 = report.outcomes.byGrant.find((item) => item.grantId === "g1");
  assert.equal(g1.applied, 2);
  assert.equal(g1.won, 1);
});

test("learning report aggregates interest, fit feedback and demand without personal data", () => {
  const report = buildLearningReport({
    now: NOW,
    events: [
      { event_name: "grant_details_opened", properties: { grantId: "g1", grantName: "Main Street Grant" } },
      { event_name: "grant_details_opened", properties: { grantId: "g1", grantName: "Main Street Grant" } },
      { event_name: "grant_proposal_started", properties: { grantId: "g1", grantName: "Main Street Grant" } },
      { event_name: "grant_saved_toggled", properties: { saved: true } },
      { event_name: "grant_saved_toggled", properties: { saved: false } },
      { event_name: "grant_not_a_fit", properties: { grantId: "g2", grantName: "Rural Grant", reason: "location", sector: "retail" } },
      { event_name: "grant_not_a_fit", properties: { grantId: "g2", grantName: "Rural Grant", reason: "location", sector: "retail" } },
      { event_name: "grant_not_a_fit", properties: { grantId: "g3", grantName: "Big Grant", reason: "amount", sector: "retail" } },
    ],
    profiles: [
      { email: "founder@example.com", state_of_formation: "OH", sector_code: "retail", funding_purpose: "Open a shop" },
      { email: "second@example.com", location: "Columbus, OH", industry: "food", funding_purpose: "Open a shop" },
      { email: "qa.autogrant.20261213@example.com", state_of_formation: "TX", sector_code: "retail", funding_purpose: "test" },
    ],
    ledger: {
      sources: {
        "state:OH": { id: "state:OH", kind: "state", label: "Ohio", state: "OH", status: "active", totalRows: 10, lastRows: 2, cadenceDays: 2 },
        "local:x": { id: "local:x", kind: "local", label: "X", state: "TX", status: "paused", totalRows: 0, lastRows: 0, lastOutcome: "error", consecutiveFailures: 3, lastError: "HTTP 500" },
      },
      states: { OH: { lastScoutAt: NOW.toISOString(), searches: 1, admitted: 1, rejected: 2, lastError: null } },
      rejected: { "https://bad.example/x": { rejectedAt: NOW.toISOString() } },
    },
  });
  assert.equal(report.interest.saves, 1);
  assert.equal(report.interest.openedGrants[0].grantName, "Main Street Grant");
  assert.equal(report.interest.openedGrants[0].count, 2);
  assert.equal(report.fitFeedback.responses, 3);
  assert.equal(report.fitFeedback.reasons[0].key, "location");
  assert.equal(report.fitFeedback.reasons[0].count, 2);
  assert.equal(report.demand.profileCount, 2);
  assert.equal(report.demand.byState.OH, 2);
  assert.equal(report.demand.byState.TX, undefined);
  assert.equal(report.demand.bySector.RETAIL, 1);
  assert.equal(report.sources.paused, 1);
  assert.equal(report.sources.scoutSources, 0);
  assert.ok(report.recommendations.some((line) => /No awarded or not-selected outcomes/u.test(line)));
  assert.ok(report.recommendations.some((line) => /location/u.test(line)));
  const text = JSON.stringify(report);
  assert.equal(/founder@example\.com|second@example\.com|qa\.autogrant/u.test(text), false);
  assert.equal(/"userId"|"sessionId"|"email"/u.test(text), false);
});
