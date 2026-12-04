import assert from "node:assert/strict";
import test from "node:test";
import {
  fetchWithRetry,
  htmlToLines,
  isUsableStorefrontRow,
  parseAwardAmountRange,
  parseStorefrontList,
} from "./state-portal-crawlers.mjs";

// Trimmed from the live page: cells close with uppercase </TD>.
const FIXTURE = `
<table id="storefrontFO" class="table">
  <thead>
    <tr>
      <th>ID</th><th>Status</th><th>Categorical Area</th><th>Agency</th>
      <th>Program Area</th><th>Title</th><th>Posted Date</th><th>Final-Application Due Date</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td class="text-center">228079</TD>
      <td class="text-center"><span class="label">Posted</span></TD>
      <td>Community Development,Economic Development</TD>
      <td>Economic Development Authority</TD>
      <td>Downtown Resource Center</TD>
      <td><a href="viewStorefrontOpportunity.do?OIDString=1|Opportunity">Community Catalyst Building Remediation</a></TD>
      <td class="text-center">Oct 20, 2026 10:37 AM</TD>
      <td class="text-center">Apr 14, 2027 4:30 PM</TD>
    </tr>
    <tr><td>no anchor here</td></tr>
  </tbody>
</table>
`;

test("reads a storefront row whose cells close with uppercase </TD>", () => {
  const { headers, rows } = parseStorefrontList(FIXTURE);
  assert.equal(headers[0], "ID");
  assert.deepEqual(headers.slice(5, 8), ["Title", "Posted Date", "Final-Application Due Date"]);
  assert.equal(rows.length, 1);
  const row = rows[0];
  assert.equal(row.cells.length, 8);
  assert.equal(row.cells[0], "228079");
  assert.equal(row.cells[3], "Economic Development Authority");
  assert.equal(row.linkText, "Community Catalyst Building Remediation");
  assert.match(row.href, /viewStorefrontOpportunity/);
});

test("a usable row needs an opportunity name and a real record", () => {
  const { rows } = parseStorefrontList(FIXTURE);
  assert.equal(isUsableStorefrontRow(rows[0]), true);
  assert.equal(isUsableStorefrontRow({ cells: [], linkText: "x" }), false);
  assert.equal(
    isUsableStorefrontRow({ cells: ["1", "2", "3", "4"], linkText: "Opportunity Title" }),
    false,
  );
});

test("an unrelated or empty page parses to zero rows instead of throwing", () => {
  assert.deepEqual(parseStorefrontList(""), { headers: [], rows: [] });
  assert.deepEqual(parseStorefrontList("<html><body>maintenance</body></html>"), {
    headers: [],
    rows: [],
  });
});

test("reads the award range from a detail page without inventing one", () => {
  const lines = htmlToLines(
    "<table><tr><td>Award Amount Range</TD><td>$100.00 - $5,000.00</TD></tr></table>",
  ).join("\n");
  assert.deepEqual(parseAwardAmountRange(lines), { floor: 100, ceiling: 5000 });

  const noLimit = "Award Amount Range\nNo Limit - $250,000.00";
  assert.deepEqual(parseAwardAmountRange(noLimit), { floor: 0, ceiling: 250000 });

  const upTo = "Award Amount Range\nUp to $10,000";
  assert.deepEqual(parseAwardAmountRange(upTo), { floor: 0, ceiling: 10000 });

  assert.equal(parseAwardAmountRange("Award Amount Range\nNot Applicable"), null);
  assert.equal(parseAwardAmountRange("Award Amount Range\nVaries by project"), null);
  assert.equal(parseAwardAmountRange("no such label"), null);
});

test("retries a 500 and returns the next successful response", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (calls.length < 3) return new Response("boom", { status: 503 });
    return new Response("<table></table>", { status: 200 });
  };
  const response = await fetchWithRetry("https://example.test/list", {
    fetchImpl,
    wait: async () => {},
  });
  assert.equal(response.status, 200);
  assert.equal(calls.length, 3);
});

test("gives up after the attempt budget and does not retry a 404", async () => {
  let attempts = 0;
  await assert.rejects(
    fetchWithRetry("https://example.test/list", {
      fetchImpl: async () => {
        attempts += 1;
        throw new Error("socket hang up");
      },
      wait: async () => {},
    }),
    /socket hang up/,
  );
  assert.equal(attempts, 3);

  attempts = 0;
  const notFound = await fetchWithRetry("https://example.test/missing", {
    fetchImpl: async () => {
      attempts += 1;
      return new Response("nope", { status: 404 });
    },
    wait: async () => {},
  });
  assert.equal(notFound.status, 404);
  assert.equal(attempts, 1);
});
