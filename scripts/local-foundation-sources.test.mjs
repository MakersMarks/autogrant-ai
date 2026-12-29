import assert from "node:assert/strict";
import test from "node:test";

import { LOCAL_FOUNDATION_SOURCES, duplicateSourceProblems } from "./local-foundation-sources.mjs";
import { crawlOneSource, programTitle, toLocalSiteGrant } from "./sync-local-foundation-grants.mjs";
import { admissionProblem } from "../supabase/functions/_shared/funder-discovery.mjs";

const source = {
  id: "wi-madison-facade-improvement",
  funder: "City of Madison Economic Development",
  state: "WI",
  city: "Madison",
  url: "https://www.cityofmadison.com/dpced/economic-development/funding/facade-improvement-grant-program",
  funderType: "government",
  kind: "local",
  note: "test fixture",
};

const NOW = new Date("2026-12-06T00:00:00Z");
const page = (body) =>
  `<html><head><title>Facade Improvement Grant Program | City of Madison</title></head><body>${body}</body></html>`;

test("every registered source is a unique, https, state-fenced page", () => {
  assert.ok(LOCAL_FOUNDATION_SOURCES.length >= 10, "the registry carries real sources");
  assert.deepEqual(duplicateSourceProblems(), []);
  for (const entry of LOCAL_FOUNDATION_SOURCES) {
    assert.match(entry.id, /^[a-z0-9-]+$/u, `${entry.id} is a slug`);
    assert.match(entry.url, /^https:\/\//u, `${entry.id} is https`);
    assert.match(entry.state, /^[A-Z]{2}$/u, `${entry.id} names a state code`);
    assert.ok(entry.city || entry.county, `${entry.id} names the place it serves`);
    assert.ok(
      ["government", "nonprofit", "private_foundation"].includes(entry.funderType),
      `${entry.id} has a funder type`,
    );
    assert.ok(["local", "foundation"].includes(entry.kind), `${entry.id} has a kind`);
  }
});

test("a city program is stored as that city's program, not a national one", () => {
  const result = toLocalSiteGrant({
    source,
    now: NOW,
    html: page(`
      <h1>Facade Improvement Grant Program</h1>
      <p>Applications are due by December 18, 2026. Awards of up to $50,000 for eligible for-profit businesses.</p>
      <p>Required documents: a business plan and a copy of the lease.</p>`),
  });
  assert.ok(result.row, `expected a row, got ${result.skip}`);
  const row = result.row;
  assert.equal(row.geographic_restriction, "city");
  assert.deepEqual(row.states, ["WI"]);
  assert.deepEqual(row.geographic_scope.allowedStates, ["WI"]);
  assert.deepEqual(row.geographic_scope.allowedCities, ["Madison"]);
  assert.equal(row.close_date.slice(0, 10), "2026-12-18");
  assert.equal(row.deadline, "2026-12-18");
  assert.equal(row.award_ceiling, 50_000);
  assert.deepEqual(row.required_documents, ["Business plan", "Copy of the lease"]);
  // The row says where the date and amount came from, so a reader can check it.
  assert.match(row.summary_text, /read from the funder's page on 2026-12-06/u);
  // The gate rejected every earlier version of this row that lost its evidence.
  assert.equal(admissionProblem(result.raw), null);
});

test("a page with no date or amount gets neither, and is still listed", () => {
  const result = toLocalSiteGrant({
    source,
    now: NOW,
    html: page(`<p>A facade improvement grant for for-profit businesses in the city.</p>`),
  });
  assert.ok(result.row, `expected a row, got ${result.skip}`);
  assert.equal(result.row.close_date, null);
  assert.equal(result.row.deadline, "Check Current Cycle");
  assert.equal(result.row.award_ceiling, 0);
});

test("a page that says applications are closed is stored closed, with no date", () => {
  const result = toLocalSiteGrant({
    source,
    now: NOW,
    html: page(
      `<p>The program for for-profit businesses is closed and applications are no longer accepting applications.</p>`,
    ),
  });
  assert.ok(result.row, `expected a row, got ${result.skip}`);
  assert.equal(result.row.status, "closed");
  assert.equal(result.row.close_date, null);
});

test("a past closing date does not become an open opportunity", () => {
  const result = toLocalSiteGrant({
    source,
    now: NOW,
    html: page(`<p>Applications are due by March 1, 2025 for for-profit businesses.</p>`),
  });
  assert.ok(result.row);
  assert.equal(result.row.status, "closed");
  assert.equal(result.row.close_date, null);
});

test("a page with no business language is skipped rather than listed", () => {
  const result = toLocalSiteGrant({
    source,
    now: NOW,
    html: page(`<p>Residential weatherization assistance for homeowners.</p>`),
  });
  assert.ok(result.skip);
});

test("a closing date written as an application window is read", () => {
  const range = toLocalSiteGrant({
    source,
    now: NOW,
    html: page(`
      <h1>Storefront Improvement Grant</h1>
      <p>The current round of applications will be open July 1 – July 15, 2027 for for-profit businesses.</p>`),
  });
  assert.ok(range.row, `expected a row, got ${range.skip}`);
  assert.equal(range.row.deadline, "2027-07-15");

  const openThrough = toLocalSiteGrant({
    source,
    now: NOW,
    html: page(`
      <h1>Storefront Improvement Grant</h1>
      <p>Applications are now open through March 4, 2027 for for-profit businesses.</p>`),
  });
  assert.ok(openThrough.row, `expected a row, got ${openThrough.skip}`);
  assert.equal(openThrough.row.deadline, "2027-03-04");
});

test("a date without a year is not a deadline", () => {
  const result = toLocalSiteGrant({
    source,
    now: NOW,
    html: page(`
      <h1>Storefront Improvement Grant</h1>
      <p>EXTENDED: December 11 at 12:00 PM Applications close for for-profit businesses.</p>`),
  });
  assert.ok(result.row, `expected a row, got ${result.skip}`);
  assert.equal(result.row.close_date, null);
});

test("the title comes from the page heading, not the site name", () => {
  assert.equal(
    programTitle(page("<h1>Facade Improvement Grant Program</h1>")),
    "Facade Improvement Grant Program",
  );
});

test("keeps a real program page whose heading says Application Form", () => {
  const wilmington = {
    ...source,
    id: "nc-wilmington-facade-improvement",
    funder: "Wilmington Downtown, iNC",
    state: "NC",
    city: "Wilmington",
    url: "https://wilmingtondowntown.com/business/apply-for-fig-program",
    funderType: "nonprofit",
    kind: "foundation",
  };
  const result = toLocalSiteGrant({
    source: wilmington,
    now: NOW,
    html: `<html><head><title>Apply for the Facade Improvement Grant (FIG) Program – Wilmington Downtown, iNC</title></head><body><h1>WDI Facade Improvement Grant (FIG) Program Application Form</h1><p>Awards of up to $2,500 for for-profit businesses in Wilmington.</p></body></html>`,
  });
  assert.ok(result.row, `expected a row, got ${result.skip}`);
  assert.equal(result.row.title, "WDI Facade Improvement Grant (FIG) Program Application Form");
});

test("one blocked, skipped or broken source keeps its rows as a review item", async () => {
  const previous = [{ id: "kept-row" }];
  const blocked = await crawlOneSource({
    source,
    previousRows: previous,
    crawl: async () => ({ rows: [], skipped: 0, blocked: 403 }),
  });
  assert.deepEqual(blocked.rows, previous);
  assert.equal(blocked.status, "kept");
  assert.match(blocked.review.reason, /HTTP 403/u);
  assert.equal(blocked.review.keptRows, 1);

  const skipped = await crawlOneSource({
    source,
    previousRows: previous,
    crawl: async () => ({ rows: [], skipped: 1, warning: `${source.id}: admission: privacy page` }),
  });
  assert.deepEqual(skipped.rows, previous);
  assert.equal(skipped.review.keptRows, 1);

  const thrown = await crawlOneSource({
    source,
    previousRows: previous,
    crawl: async () => {
      throw new Error("socket hang up");
    },
  });
  assert.deepEqual(thrown.rows, previous);
  assert.match(thrown.review.reason, /socket hang up/u);

  const good = await crawlOneSource({
    source,
    crawl: async () => ({
      rows: [{ id: "fresh-row" }],
      skipped: 0,
      warning: null,
      status: "dated",
    }),
  });
  assert.deepEqual(good.rows, [{ id: "fresh-row" }]);
  assert.equal(good.review, null);
});
