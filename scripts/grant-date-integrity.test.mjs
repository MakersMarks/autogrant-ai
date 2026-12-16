// Run with Node 22.18+ or Node 24: node --test scripts/grant-date-integrity.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  windowFor,
  parseBulkXml,
  isSmallBusinessOpportunity,
  toSiteGrant,
} from "./grants-gov-bulk.mjs";
import { buildSiteGrantPlan } from "../src/lib/grants/site-grants-query.ts";

function notice(fields, kind = "Synopsis") {
  const element = "Opportunity" + kind + "Detail_1_0";
  return parseBulkXml(
    "<" +
      element +
      ">" +
      "<OpportunityID>42</OpportunityID><OpportunityTitle>Small business award</OpportunityTitle>" +
      "<EligibleApplicants>23</EligibleApplicants>" +
      fields +
      "</" +
      element +
      ">",
  )[0];
}
const eligible = (record) => isSmallBusinessOpportunity(record, "2026-12-16");

for (const value of ["12162026", "12/16/2026", "2026-12-16", "20261216", "2026-12-16T00:00:00Z"]) {
  test("keeps closing day inclusive: " + value, () => {
    const record = notice("<PostDate>12012026</PostDate><CloseDate>" + value + "</CloseDate>");
    assert.equal(eligible(record), true);
    const row = toSiteGrant(record);
    assert.equal(row.open_date, "2026-12-01");
    assert.equal(row.close_date, "2026-12-16");
    assert.equal(row.is_rolling, false);
  });
}
for (const [name, fields] of [
  ["expired", "<CloseDate>12152026</CloseDate>"],
  ["undated", ""],
  ["invalid leap day", "<CloseDate>02292027</CloseDate>"],
  ["impossible date", "<CloseDate>2027-04-31</CloseDate>"],
  ["malformed", "<CloseDate>TBD</CloseDate>"],
  ["future posting", "<PostDate>12172026</PostDate><CloseDate>01012027</CloseDate>"],
  ["archived", "<ArchiveDate>12152026</ArchiveDate><CloseDate>01012027</CloseDate>"],
  ["bad posting", "<PostDate>invalid</PostDate><CloseDate>01012027</CloseDate>"],
  ["conflicting tags", "<CloseDate>12152026</CloseDate><ClosingDate>01012027</ClosingDate>"],
]) {
  test("excludes " + name, () => assert.equal(eligible(notice(fields)), false));
}
test("forecast cannot replace a synopsis", () => {
  assert.equal(eligible(notice("<CloseDate>01012027</CloseDate>", "Forecast")), false);
});
test("legacy date fields and leap years", () => {
  assert.equal(eligible(notice("<ClosingDate>2028-02-29</ClosingDate>")), true);
  assert.equal(eligible(notice("<ResponseDate>2027-02-01</ResponseDate>")), true);
});
test("exclude undated bulk rows before pagination, without hiding other sources", () => {
  const { predicates } = buildSiteGrantPlan({ today: "2026-12-16" });
  const index = predicates.findIndex(
    (p) =>
      p.op === "or" &&
      p.value ===
        "source_system.is.null,source_system.neq.grants.gov-bulk,and(status.eq.open,directory_only.eq.false,or(close_date.not.is.null,is_rolling.eq.true))",
  );
  assert.ok(index >= 0 && index < predicates.findIndex((p) => p.op === "range"));
});

test("forecasts have estimated dates but cannot be drafted", () => {
  const r = notice(
    "<EstimatedSynopsisPostDate>01012027</EstimatedSynopsisPostDate>" +
      "<EstimatedSynopsisCloseDate>02012027</EstimatedSynopsisCloseDate>",
    "Forecast",
  );
  const row = toSiteGrant(r, "2026-12-16T00:00:00Z");
  assert.equal(row.status, "upcoming");
  assert.equal(row.open_date, "2027-01-01");
  assert.equal(row.directory_only, true);
  assert.equal(eligible(r), false);
  assert.equal(windowFor(r, "2027-01-02"), "review");
});
test("only reviewed rolling evidence is actionable", () => {
  const r = notice("<CloseDateExplanation>Proposals accepted anytime</CloseDateExplanation>");
  assert.equal(windowFor(r, "2026-12-16"), "review");
  r.id = "362062";
  assert.equal(eligible(r), true);
  assert.equal(toSiteGrant(r).is_rolling, true);
  r.closingNote = "";
  assert.equal(eligible(r), false);
});
test("ambiguous dates stay available for review without becoming rolling", () => {
  const row = toSiteGrant(notice(""));
  assert.equal(row.status, "unknown");
  assert.equal(row.directory_only, true);
  assert.equal(row.is_rolling, false);
});

import { judgeRow } from "./check-grant-sources.mjs";
import directory from "../src/data/grant-directory.json" with { type: "json" };
import { isUnifiedGrantOpen } from "../src/lib/grants.ts";

test("source review separates access errors and closures from readable pages", () => {
  const row = { title: "Example Foundation Grant" };
  const html = "<h1>Example Foundation</h1>";
  assert.equal(judgeRow(row, html, 404).verdict, "moved");
  assert.equal(judgeRow(row, html, 403).verdict, "unreachable");
  assert.equal(judgeRow(row, html + " Applications are now closed").verdict, "says-closed");
  assert.equal(judgeRow(row, html).verdict, "ok");
  assert.equal(judgeRow(row, "<script>Example Foundation</script>").verdict, "check");
  assert.equal(judgeRow({ title: "ABC Grant" }, html).verdict, "check");
});

test("a district schedule is not year-round intake and dated cycles expire", () => {
  const get = (id) => directory.programs.find((row) => row.id === id);
  const chicago = get("chicago-sbif");
  assert.equal(chicago.directoryOnly, true);
  assert.equal(isUnifiedGrantOpen(chicago, new Date("2026-12-16")), false);
  const tn = get("tn-taep");
  assert.equal(tn.openRecursAnnually, true);
  assert.equal(isUnifiedGrantOpen(tn, new Date("2026-10-08")), false);
  const seattle = get("seattle-storefront-security-fund");
  assert.equal(isUnifiedGrantOpen(seattle, new Date("2027-12-31")), true);
  assert.equal(isUnifiedGrantOpen(seattle, new Date("2028-01-01")), false);
});
