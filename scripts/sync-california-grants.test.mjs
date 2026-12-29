import { test } from "node:test";
import assert from "node:assert/strict";
import {
  collectCaliforniaGrants,
  csvObjects,
  parseCsv,
  parsePortalDate,
  parseStatedAmount,
  syncCaliforniaGrants,
  toCaliforniaGrant,
} from "./sync-california-grants.mjs";

const NOW = new Date("2026-12-24T13:00:00.000Z");

function portalRow(overrides = {}) {
  return {
    PortalID: "12345",
    Status: "active",
    AgencyDept: "CA Energy Commission",
    Title: "Example Small Business Energy Grant",
    Type: "Grant",
    Purpose: "This program helps small business owners pay for energy upgrades at their own site.",
    Description: "A longer description.",
    ApplicantType: "Business; Nonprofit; Public Agency",
    Geography: "California Statewide",
    MatchingFunds: "Not Required",
    EstAmounts: "Between $25,000.00 and $150,000.00",
    FundingMethod: "Reimbursement(s)",
    OpenDate: "2026-12-01 09:00:00",
    ApplicationDeadline: "2027-03-01 17:00:00",
    GrantURL: "https://example.ca.gov/grant",
    ...overrides,
  };
}

test("parses quoted CSV fields, doubled quotes, embedded newlines and BOM", () => {
  const csv =
    '\uFEFFPortalID,Title,Description\r\n1,"Grant, ""new""","Line one\nLine two"\r\n2,Plain,Text';
  const rows = parseCsv(csv);
  assert.deepEqual(rows[0], ["PortalID", "Title", "Description"]);
  assert.deepEqual(rows[1], ["1", 'Grant, "new"', "Line one\nLine two"]);
  const objects = csvObjects(csv);
  assert.equal(objects.length, 2);
  assert.equal(objects[0].Title, 'Grant, "new"');
  assert.match(objects[0].Description, /Line one\nLine two/u);
});

test("reads only stated amounts and dates", () => {
  assert.deepEqual(parseStatedAmount("Between $250,000.00 and $1,000,000.00"), {
    floor: 250000,
    ceiling: 1000000,
  });
  assert.deepEqual(parseStatedAmount("Up to $75,000"), { floor: 0, ceiling: 75000 });
  assert.deepEqual(parseStatedAmount("$5,000"), { floor: 0, ceiling: 5000 });
  assert.equal(parseStatedAmount("Dependant on number of submissions received"), null);
  assert.equal(parseStatedAmount("See solicitation manual"), null);
  assert.equal(parseStatedAmount(""), null);

  assert.equal(parsePortalDate("2027-02-08 23:59:00"), "2027-02-08");
  assert.equal(parsePortalDate("2027-02-30 23:59:00"), null);
  assert.equal(parsePortalDate("Ongoing"), null);
  assert.equal(parsePortalDate("May 2027"), null);
});

test("maps an active business grant with a stated window", () => {
  const row = toCaliforniaGrant(
    portalRow({ EstAmounts: "Between $25,000.00 and $150,000.00", CloseDate: null }),
    { now: NOW },
  );
  assert.ok(row);
  assert.equal(row.id, "ca-portal-12345");
  assert.equal(row.source_system, "california_grants_portal");
  assert.equal(row.title, "Example Small Business Energy Grant");
  assert.equal(row.funder_name, "CA Energy Commission");
  assert.equal(row.status, "open");
  assert.equal(row.award_floor, 25000);
  assert.equal(row.award_ceiling, 150000);
  assert.equal(row.amount_max, 150000);
  assert.equal(row.close_date.slice(0, 10), "2027-03-01");
  assert.equal(row.open_date.slice(0, 10), "2026-12-01");
  assert.equal(row.is_rolling, false);
  assert.equal(row.directory_only, false);
  assert.deepEqual(row.eligible_states, ["CA"]);
  assert.deepEqual(row.eligible_entity_types, ["for_profit"]);
  assert.equal(row.is_free_to_apply, true);
  assert.deepEqual(row.geographic_scope, {
    level: "state_specific",
    allowedStates: ["CA"],
    admission: {
      eligibilityQuote: "Applicant types: business, nonprofit, public agency",
      checkedAt: NOW.toISOString(),
    },
  });
  assert.match(row.prerequisites.join(" "), /applicant types: business/u);
});

test("keeps an ongoing grant rolling and a no-amount row at zero", () => {
  const rolling = toCaliforniaGrant(
    portalRow({
      ApplicationDeadline: "Ongoing",
      EstAmounts: "Between $200,000.00 and $1,500,000.00",
    }),
    { now: NOW },
  );
  assert.equal(rolling.is_rolling, true);
  assert.equal(rolling.close_date, null);
  assert.equal(rolling.deadline, "Rolling");
  assert.equal(rolling.status, "open");
  assert.equal(rolling.award_ceiling, 1500000);

  const noAmount = toCaliforniaGrant(
    portalRow({ EstAmounts: "Dependant on number of submissions received", MatchingFunds: "25%" }),
    { now: NOW },
  );
  assert.equal(noAmount.award_ceiling, 0);
  assert.equal(noAmount.award_floor, 0);
  assert.equal(noAmount.cost_sharing_required, true);
  assert.equal(noAmount.cost_sharing_percentage, 25);
});

test("drops loans, non-business rows, forecasted rows, past deadlines and unreadable rows", () => {
  const cases = [
    portalRow({ Status: "closed" }),
    portalRow({ Status: "forecasted" }),
    portalRow({ Type: "Loan" }),
    portalRow({ Type: "Grant; Loan" }),
    portalRow({ ApplicantType: "Nonprofit; Public Agency" }),
    portalRow({ ApplicationDeadline: "2026-12-01 17:00:00" }),
    portalRow({ ApplicationDeadline: "" }),
    portalRow({ GrantURL: "not a url" }),
    portalRow({ Purpose: "", Description: "" }),
  ];
  for (const row of cases) {
    assert.equal(toCaliforniaGrant(row, { now: NOW }), null, JSON.stringify(row));
  }
});

test("collects counts from a mixed CSV", () => {
  const header = Object.keys(portalRow()).join(",");
  const csv = [
    header,
    Object.values(portalRow({ PortalID: "1" }))
      .map((value) => `"${String(value).replace(/"/gu, '""')}"`)
      .join(","),
    Object.values(portalRow({ PortalID: "2", Type: "Loan" }))
      .map((value) => `"${String(value).replace(/"/gu, '""')}"`)
      .join(","),
    Object.values(portalRow({ PortalID: "3", Status: "closed" }))
      .map((value) => `"${String(value).replace(/"/gu, '""')}"`)
      .join(","),
  ].join("\n");
  const result = collectCaliforniaGrants(csv, { now: NOW });
  assert.equal(result.totalRows, 3);
  assert.equal(result.activeRows, 2);
  assert.equal(result.eligibleActive, 1);
  assert.equal(result.rows.length, 1);
  assert.equal(result.held.length, 0);
  assert.equal(result.withAmount, 1);
});

test("rejects a school-district row instead of holding it", () => {
  const header = Object.keys(portalRow()).join(",");
  const bad = portalRow({
    PortalID: "9",
    Title: "School District Business Grant",
    ApplicantType: "Business",
  });
  const csv = [
    header,
    Object.values(bad)
      .map((value) => `"${String(value).replace(/"/gu, '""')}"`)
      .join(","),
  ].join("\n");
  const result = collectCaliforniaGrants(csv, { now: NOW });
  assert.equal(result.rows.length, 0);
  assert.equal(result.held.length, 0);
  assert.equal(result.rejected, 1);
  assert.deepEqual(result.rejectedIds, ["ca-portal-9"]);
});

test("stops before closing rows when the download is too small", async () => {
  await assert.rejects(
    syncCaliforniaGrants({
      now: NOW,
      fetchImpl: async () => ({
        ok: true,
        text: async () => "PortalID,Status\n1,active\n",
      }),
    }),
    /safety stop/u,
  );
});
