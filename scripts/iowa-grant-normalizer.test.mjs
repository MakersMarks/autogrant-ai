import assert from "node:assert/strict";
import test from "node:test";
import {
  deadlineHasPassed,
  normalizeGrantRecord,
  parseIowaGrantRow,
  toTimestampOrNull,
} from "./iowa-grant-normalizer.mjs";

test("uses opportunity title and agency instead of Status or Category columns", () => {
  const row = parseIowaGrantRow({
    headers: [
      "ID",
      "Status",
      "Categorical Area",
      "Agency",
      "Program Area",
      "Title",
      "Posted Date",
      "Final-Application Due Date",
    ],
    cells: [
      "228079",
      "Posted",
      "Community Development",
      "Economic Development Authority",
      "Downtown Resource Center",
      "Community Catalyst Building Remediation",
      "Oct 20, 2026 10:37 AM",
      "Apr 14, 2027 4:30 PM",
    ],
    href: "/viewStorefrontOpportunity.do?OIDString=1505139540371%7COpportunity",
    linkText: "Community Catalyst Building Remediation",
  });

  assert.deepEqual(
    {
      rawId: row.rawId,
      title: row.title,
      agency: row.agency,
      deadline: row.deadline,
      applyUrl: row.applyUrl,
    },
    {
      rawId: "228079",
      title: "Community Catalyst Building Remediation",
      agency: "Economic Development Authority",
      deadline: "Apr 14, 2027 4:30 PM",
      applyUrl:
        "https://www.iowagrants.gov/viewStorefrontOpportunity.do?OIDString=1505139540371%7COpportunity",
    },
  );
});

test("does not label missing or not-applicable deadlines open", () => {
  const now = new Date("2026-11-26T00:00:00.000Z");
  const base = { id: "sample", title: "Sample Grant" };

  assert.equal(
    normalizeGrantRecord({ ...base, deadline: "Not Applicable" }, { now }).status,
    "unknown",
  );
  assert.equal(
    normalizeGrantRecord({ ...base, deadline: "Check Current Cycle" }, { now }).status,
    "unknown",
  );
  assert.equal(
    normalizeGrantRecord(
      { ...base, deadline: "Jan 29, 2027", open_date: "Jan 4, 2027", status: "open" },
      { now },
    ).status,
    "unknown",
  );
  assert.equal(
    normalizeGrantRecord(
      { ...base, deadline: "Jan 29, 2027", open_date: "Jan 4, 2027", status: "open" },
      { now: new Date("2027-01-05T00:00:00.000Z") },
    ).status,
    "open",
  );
  assert.equal(
    normalizeGrantRecord({ ...base, deadline: "Apr 14, 2027 4:30 PM" }, { now }).status,
    "open",
  );
  assert.equal(
    normalizeGrantRecord({ ...base, deadline: "Apr 14, 2024" }, { now }).status,
    "closed",
  );
  assert.equal(
    normalizeGrantRecord({ ...base, deadline: "Rolling", is_rolling: true }, { now }).status,
    "open",
  );
  assert.equal(deadlineHasPassed("Apr 14, 2024", now), true);
});

test("turns non-date scraped text into null so timestamptz columns accept the row", () => {
  const base = { id: "sample", title: "Sample Grant" };
  const record = normalizeGrantRecord({
    ...base,
    open_date: "Not Applicable",
    close_date: "Check IowaGrants.gov",
  });
  assert.equal(record.open_date, null);
  assert.equal(record.close_date, null);
  assert.equal(toTimestampOrNull(""), null);
  assert.equal(toTimestampOrNull(undefined), null);
  assert.equal(toTimestampOrNull("Closed"), null);
});

test("keeps real dates as ISO timestamps", () => {
  const record = normalizeGrantRecord({
    id: "sample",
    title: "Sample Grant",
    open_date: "Jan 4, 2027",
    close_date: "01/29/2027",
  });
  assert.match(record.open_date, /^2027-01-0[34]T/);
  assert.equal(record.close_date, "2027-01-29T00:00:00.000Z");
});
