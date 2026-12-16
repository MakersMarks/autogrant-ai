import assert from "node:assert/strict";
import test from "node:test";

import { crawlState, extractProgramLinks } from "./index-list.mjs";

const INDEX = "https://example.gov/programs/";
const page = (body) => `<html><body>${body}</body></html>`;

test("keeps same-host program links and drops nav, credits and duplicates", () => {
  const links = extractProgramLinks(
    page(`
      <a href="/programs/rural-grant/">Rural Business Grant Program</a>
      <a href="/programs/tax-credit/">Historic Tax Credit Program</a>
      <a href="/news/">News and Grant Announcements</a>
      <a href="https://other.example.com/programs/thing/">Out of state Grant Program</a>
      <a href="/programs/rural-grant/">Rural Business Grant Program</a>
    `),
    INDEX,
  );
  assert.deepEqual(
    links.map((link) => link.title),
    ["Rural Business Grant Program"],
  );
});

test("reports a stated deadline and award, and never invents either", async () => {
  const pages = {
    [INDEX]: page(`
      <a href="/programs/rural-grant/">Rural Business Grant Program</a>
      <a href="/programs/main-street-fund/">Main Street Improvement Fund</a>`),
    "https://example.gov/programs/rural-grant/": page(`
      <h2>Application Deadline</h2>
      <p>Applications are due by December 18, 2026.</p>
      <p>Awards of up to $50,000 for eligible for-profit businesses.</p>`),
    "https://example.gov/programs/main-street-fund/": page(`
      <h2>Overview</h2><p>For-profit businesses may apply.</p>`),
  };
  const fetchImpl = async (url) => ({
    ok: true,
    status: 200,
    text: async () => pages[url] ?? "",
  });
  const result = await crawlState(
    { code: "EX", name: "Example", portalName: "Example Department", listUrl: INDEX },
    { fetchImpl, pauseMs: 0 },
  );

  const dated = result.listings.find((listing) =>
    listing.externalId.endsWith("programs-rural-grant"),
  );
  assert.ok(dated, "the dated program is listed");
  assert.equal(dated.closeDate, "2026-12-18");
  assert.equal(dated.awardCeiling, 50_000);

  const undated = result.listings.find((listing) =>
    listing.externalId.endsWith("programs-main-street-fund"),
  );
  assert.ok(undated, "the undated program is listed for planning");
  assert.equal(undated.closeDate, null);
  assert.equal(undated.isClosed, false);
});

test("gives each program its own id when every page ends in /Pages/default.aspx", async () => {
  const pages = {
    [INDEX]: page(`
      <a href="/programs/amfccf/Pages/default.aspx">Advanced Manufacturing Funding Program</a>
      <a href="/programs/bead/Pages/default.aspx">Broadband Deployment Grant Program</a>`),
    "https://example.gov/programs/amfccf/Pages/default.aspx": page(
      `<p>For-profit businesses may apply.</p>`,
    ),
    "https://example.gov/programs/bead/Pages/default.aspx": page(
      `<p>For-profit businesses may apply.</p>`,
    ),
  };
  const fetchImpl = async (url) => ({
    ok: true,
    status: 200,
    text: async () => pages[url] ?? "",
  });
  const result = await crawlState(
    { code: "EX", name: "Example", portalName: "Example Department", listUrl: INDEX },
    { fetchImpl, pauseMs: 0 },
  );
  assert.equal(result.listings.length, 2);
  const ids = result.listings.map((listing) => listing.externalId);
  assert.equal(new Set(ids).size, 2, `program ids must be unique, got ${ids.join(", ")}`);
  assert.ok(ids.some((id) => id.endsWith("amfccf")));
  assert.ok(ids.some((id) => id.endsWith("bead")));
  assert.ok(ids.every((id) => !id.includes("default")));
});

test("keeps a closed program closed instead of giving it a date", async () => {
  const pages = {
    [INDEX]: page(`<a href="/programs/old-grant/">Old Business Grant</a>`),
    "https://example.gov/programs/old-grant/": page(`
      <p>This program is closed and is no longer accepting applications.</p>`),
  };
  const fetchImpl = async (url) => ({
    ok: true,
    status: 200,
    text: async () => pages[url] ?? "",
  });
  const result = await crawlState(
    { code: "EX", name: "Example", portalName: "Example Department", listUrl: INDEX },
    { fetchImpl, pauseMs: 0 },
  );
  assert.equal(result.listings.length, 1);
  assert.equal(result.listings[0].isClosed, true);
});
