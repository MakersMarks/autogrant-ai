// Run with Node 22.18+ or Node 24: node --test scripts/grant-lifecycle.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CLOSED_BY_DATE_REASON,
  CLOSED_BY_PAGE_REASON,
  addDays,
  applyPageChecks,
  closeExpiredPrograms,
  closeExpiredSiteGrants,
  formatLongDate,
  futureDeadlineFromHtml,
  upsertSiteGrant,
  watchlistPromotion,
} from "./grant-lifecycle.mjs";

const TODAY = "2027-01-01";

const openRow = (overrides = {}) => ({
  id: "example-grant",
  title: "Example Small Business Grant",
  funderName: "Example Foundation",
  status: "open",
  closeDate: "2026-12-31",
  deadline: "Applications close December 31, 2026",
  isRolling: false,
  checkedOn: "2026-12-14",
  sourceUrl: "https://example.org/grant",
  awardCeiling: 10000,
  ...overrides,
});

test("closes open rows only after their stated close date", () => {
  const programs = [
    openRow({ id: "expired" }),
    openRow({ id: "last-day", closeDate: "2027-01-01" }),
    openRow({ id: "future", closeDate: "2027-02-01" }),
    openRow({ id: "rolling", closeDate: undefined, isRolling: true }),
    openRow({ id: "recurring", closeDate: "2026-10-07", openRecursAnnually: true }),
    openRow({ id: "unknown", status: "unknown", closeDate: "2026-12-01" }),
    openRow({ id: "already-closed", status: "closed", closeDate: "2026-12-01" }),
  ];
  const result = closeExpiredPrograms(programs, TODAY);
  assert.deepEqual(
    result.closed.map((row) => row.id),
    ["expired"],
  );
  assert.equal(result.programs.length, programs.length);
  const expired = result.programs.find((row) => row.id === "expired");
  assert.equal(expired.status, "closed");
  assert.equal(expired.closedOn, TODAY);
  assert.equal(expired.closedReason, CLOSED_BY_DATE_REASON);
  assert.equal(expired.title, "Example Small Business Grant");
  assert.equal(result.programs.find((row) => row.id === "last-day").status, "open");
  assert.equal(result.programs.find((row) => row.id === "future").status, "open");
  assert.equal(result.programs.find((row) => row.id === "rolling").status, "open");
  assert.equal(result.programs.find((row) => row.id === "recurring").status, "open");
  assert.equal(result.programs.find((row) => row.id === "unknown").status, "unknown");
  assert.equal(result.programs.find((row) => row.id === "already-closed").status, "closed");
  // A second run changes nothing.
  assert.equal(closeExpiredPrograms(result.programs, TODAY).closed.length, 0);
});

test("a page that says applications are closed closes an open row", () => {
  const programs = [openRow()];
  const result = applyPageChecks(
    programs,
    {
      "example-grant": {
        verdict: "says-closed",
        httpStatus: 200,
        closedWords: ["applications are closed"],
      },
    },
    { today: TODAY, previousPages: {} },
  );
  assert.equal(result.programs[0].status, "closed");
  assert.equal(result.programs[0].closedReason, CLOSED_BY_PAGE_REASON);
  assert.equal(result.programs[0].closedOn, TODAY);
  assert.deepEqual(
    result.closed.map((row) => row.id),
    ["example-grant"],
  );
  assert.equal(result.review.length, 0);
});

test("an off-host redirect never closes or reopens a row by itself", () => {
  const open = applyPageChecks(
    [openRow()],
    {
      "example-grant": {
        verdict: "says-closed",
        httpStatus: 200,
        sameHost: false,
        closedWords: ["applications are closed"],
      },
    },
    { today: TODAY, previousPages: {} },
  );
  assert.equal(open.programs[0].status, "open");
  assert.equal(open.closed.length, 0);
  assert.match(open.review[0].reason, /another host/u);

  const closedRow = openRow({
    id: "rolled",
    status: "closed",
    isRolling: true,
    closeDate: undefined,
    closedReason: CLOSED_BY_PAGE_REASON,
  });
  const closed = applyPageChecks(
    [closedRow],
    { rolled: { verdict: "ok", httpStatus: 200, sameHost: false } },
    { today: TODAY, previousPages: { rolled: { consecutiveOk: 5 } } },
  );
  assert.equal(closed.programs[0].status, "closed");
  assert.equal(closed.reopened.length, 0);
});

test("a 404 closes a row only on the second check and an ok page resets it", () => {
  const rows = [openRow({ id: "missing" })];
  const first = applyPageChecks(
    rows,
    { missing: { verdict: "moved", httpStatus: 404 } },
    { today: TODAY, previousPages: {} },
  );
  assert.equal(first.programs[0].status, "open");
  assert.equal(first.closed.length, 0);
  assert.equal(first.review.length, 1);
  assert.equal(first.pages.missing.consecutiveGone, 1);

  const ok = applyPageChecks(
    first.programs,
    { missing: { verdict: "ok", httpStatus: 200 } },
    { today: TODAY, previousPages: first.pages },
  );
  assert.equal(ok.programs[0].status, "open");
  assert.equal(ok.pages.missing.consecutiveGone, 0);

  const second = applyPageChecks(
    first.programs,
    { missing: { verdict: "moved", httpStatus: 404 } },
    { today: TODAY, previousPages: first.pages },
  );
  assert.equal(second.programs[0].status, "closed");
  assert.equal(second.programs[0].closedReason, "funder page returned HTTP 404 on two checks");
  assert.equal(second.closed.length, 1);
  assert.equal(second.review.length, 0);
});

test("an unreachable page keeps the row open as a review item", () => {
  const result = applyPageChecks(
    [openRow()],
    { "example-grant": { verdict: "unreachable", httpStatus: 403 } },
    { today: TODAY, previousPages: {} },
  );
  assert.equal(result.programs[0].status, "open");
  assert.equal(result.closed.length, 0);
  assert.equal(result.review.length, 1);
  assert.match(result.review[0].reason, /unreachable/);
});

test("a page-closed row reopens after two clean reads when its stored window is still valid", () => {
  const rolling = openRow({
    id: "rolling",
    status: "closed",
    closeDate: undefined,
    isRolling: true,
    closedOn: TODAY,
    closedReason: CLOSED_BY_PAGE_REASON,
  });
  const dated = openRow({
    id: "dated",
    status: "closed",
    closeDate: "2027-03-01",
    closedOn: TODAY,
    closedReason: "funder page returned HTTP 404 on two checks",
  });
  const first = applyPageChecks(
    [rolling, dated],
    {
      rolling: { verdict: "ok", httpStatus: 200 },
      dated: { verdict: "ok", httpStatus: 200 },
    },
    { today: TODAY, previousPages: {} },
  );
  assert.deepEqual(
    first.programs.map((row) => row.status),
    ["closed", "closed"],
  );
  assert.equal(first.pages.rolling.consecutiveOk, 1);
  assert.equal(first.pages.dated.consecutiveOk, 1);
  assert.match(first.review[0].reason, /confirming once more/u);

  const result = applyPageChecks(
    first.programs,
    {
      rolling: { verdict: "ok", httpStatus: 200 },
      dated: { verdict: "ok", httpStatus: 200 },
    },
    { today: TODAY, previousPages: first.pages },
  );
  for (const row of result.programs) {
    assert.equal(row.status, "open", row.id);
    assert.equal(row.closedOn, undefined, row.id);
    assert.equal(row.closedReason, undefined, row.id);
    assert.equal(row.checkedOn, TODAY, row.id);
  }
  assert.equal(result.programs.find((row) => row.id === "dated").closeDate, "2027-03-01");
  assert.deepEqual(result.reopened.map((row) => row.id).sort(), ["dated", "rolling"]);
});

test("a closed row reopens only when its page states a new future window", () => {
  const expired = openRow({
    id: "expired",
    status: "closed",
    closedOn: "2027-01-01",
    closedReason: CLOSED_BY_DATE_REASON,
  });
  const noWindow = applyPageChecks(
    [expired],
    { expired: { verdict: "ok", httpStatus: 200, newCloseDate: null } },
    { today: TODAY, previousPages: {} },
  );
  assert.equal(noWindow.programs[0].status, "closed");
  assert.equal(noWindow.reopened.length, 0);

  const pastDate = applyPageChecks(
    [expired],
    { expired: { verdict: "ok", httpStatus: 200, newCloseDate: "2026-12-20" } },
    { today: TODAY, previousPages: {} },
  );
  assert.equal(pastDate.programs[0].status, "closed");

  const opened = applyPageChecks(
    [expired],
    { expired: { verdict: "ok", httpStatus: 200, newCloseDate: "2027-03-15" } },
    { today: TODAY, previousPages: { expired: { consecutiveOk: 1 } } },
  );
  const row = opened.programs[0];
  assert.equal(row.status, "open");
  assert.equal(row.closeDate, "2027-03-15");
  assert.equal(row.deadline, "Applications close March 15, 2027");
  assert.equal(row.isRolling, false);
  assert.equal(row.checkedOn, TODAY);
  assert.equal(row.closedReason, undefined);
  assert.equal(opened.reopened.length, 1);

  const rolling = applyPageChecks(
    [expired],
    { expired: { verdict: "ok", httpStatus: 200, newCloseDate: null, rolling: true } },
    { today: TODAY, previousPages: { expired: { consecutiveOk: 1 } } },
  );
  assert.equal(rolling.programs[0].status, "open");
  assert.equal(rolling.programs[0].isRolling, true);
  assert.equal(rolling.programs[0].closeDate, undefined);
  assert.equal(rolling.programs[0].deadline, "Rolling");
});

test("kalamazoo-style closed rows and held rows never reopen from a weak check", () => {
  const held = openRow({
    id: "held",
    status: "closed",
    closedReason: CLOSED_BY_DATE_REASON,
    reviewReason: "Needs confirmation",
  });
  const recurring = openRow({
    id: "annual",
    status: "closed",
    openRecursAnnually: true,
    closeDate: "2026-10-07",
  });
  const result = applyPageChecks(
    [held, recurring],
    {
      held: { verdict: "ok", httpStatus: 200, newCloseDate: "2027-05-01" },
      annual: { verdict: "ok", httpStatus: 200, newCloseDate: "2027-10-01" },
    },
    { today: TODAY, previousPages: { held: { consecutiveOk: 5 }, annual: { consecutiveOk: 5 } } },
  );
  assert.equal(result.programs[0].status, "closed");
  assert.equal(result.programs[1].status, "closed");
  assert.equal(result.reopened.length, 0);
});

test("reads only a labelled future deadline from a page", () => {
  const html =
    "<html><body><p>Grant awards of up to $10,000 for small businesses.</p>" +
    "<p>Applications are due March 15, 2027 at 5 p.m.</p></body></html>";
  assert.equal(futureDeadlineFromHtml(html, "2026-12-24T12:00:00.000Z"), "2027-03-15");
  assert.equal(futureDeadlineFromHtml(html, "2027-03-16T12:00:00.000Z"), null);
  assert.equal(
    futureDeadlineFromHtml(
      "<p>The city council meets March 15, 2027.</p>",
      "2026-12-24T12:00:00.000Z",
    ),
    null,
  );
});

test("helpers format dates and add days in UTC", () => {
  assert.equal(formatLongDate("2027-03-01"), "March 1, 2027");
  assert.equal(addDays("2026-12-24", 30), "2027-01-23");
  assert.equal(addDays("2027-01-31", 1), "2027-02-01");
});

test("closes expired database rows and leaves rolling, closed and future rows alone", async () => {
  const calls = [];
  const rows = [
    {
      id: "expired-open",
      close_date: "2026-12-08T16:00:00+00:00",
      status: "open",
      is_rolling: false,
    },
    { id: "expired-unknown", close_date: "2026-12-16", status: "unknown", is_rolling: false },
    { id: "rolling", close_date: "2026-12-01", status: "open", is_rolling: true },
    { id: "already-closed", close_date: "2026-12-01", status: "closed", is_rolling: false },
    { id: "future", close_date: "2027-02-01", status: "open", is_rolling: false },
  ];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, init });
    if (!init.method || init.method === "GET") {
      return { ok: true, status: 200, json: async () => rows };
    }
    return { ok: true, status: 204, json: async () => ({}) };
  };
  const dry = await closeExpiredSiteGrants({
    supabaseUrl: "https://example.supabase.co",
    serviceRoleKey: "service-key",
    today: TODAY,
    nowIso: "2027-01-01T05:15:00.000Z",
    fetchImpl,
    dryRun: true,
  });
  assert.deepEqual(dry.closedIds.sort(), ["expired-open", "expired-unknown"]);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /close_date=lt\.2027-01-01/u);
  assert.match(calls[0].url, /status=neq\.closed/u);
  assert.match(calls[0].url, /or=\(is_rolling\.is\.null,is_rolling\.eq\.false\)/u);

  calls.length = 0;
  const result = await closeExpiredSiteGrants({
    supabaseUrl: "https://example.supabase.co",
    serviceRoleKey: "service-key",
    today: TODAY,
    nowIso: "2027-01-01T05:15:00.000Z",
    fetchImpl,
  });
  assert.deepEqual(result.closedIds.sort(), ["expired-open", "expired-unknown"]);
  const patch = calls.find((call) => call.init.method === "PATCH");
  assert.ok(patch);
  assert.match(patch.url, /id=in\.\(expired-open,expired-unknown\)/u);
  assert.deepEqual(JSON.parse(patch.init.body), {
    status: "closed",
    updated_at: "2027-01-01T05:15:00.000Z",
  });
});

test("watchlist promotion needs the funder's own page with an award, deadline and route", async () => {
  const filler =
    "This page explains who may apply, what the money can be used for, and how the review works. ".repeat(
      6,
    );
  const page = `<html><head><title>Community Impact Grant</title><meta property="og:site_name" content="Cedar Foundation"></head>
<body><h1>Community Impact Grant</h1><p>Our foundation awards grant funding to small businesses and nonprofits nationwide. ${filler}</p>
<p>Grant awards of up to $10,000 are open to for-profit businesses.</p>
<p>Applications are due March 15, 2027.</p><a href="/apply">Apply now</a></body></html>`;
  const entry = {
    id: "community-impact-grant",
    title: "Community Impact Grant",
    sourceUrl: "https://cedarfoundation.org/grant",
  };
  const ok = watchlistPromotion({
    entry,
    html: page,
    url: entry.sourceUrl,
    nowIso: "2026-12-24T12:00:00.000Z",
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.row.award_ceiling, 10000);
  assert.equal(ok.row.close_date, "2027-03-15");
  assert.equal(ok.row.status, "open");
  assert.equal(ok.row.directory_only, false);
  assert.equal(ok.row.source_system, "watchlist_recheck");

  const noAmount = watchlistPromotion({
    entry,
    html: page.replace("Grant awards of up to $10,000 are open to for-profit businesses.", ""),
    url: entry.sourceUrl,
    nowIso: "2026-12-24T12:00:00.000Z",
  });
  assert.equal(noAmount.ok, false);
  assert.match(noAmount.reason, /no award amount/u);

  const aggregator = watchlistPromotion({
    entry: { ...entry, sourceUrl: "https://grantcompass.co/grants/community-impact" },
    html: page,
    url: "https://grantcompass.co/grants/community-impact",
    nowIso: "2026-12-24T12:00:00.000Z",
  });
  assert.equal(aggregator.ok, false);
  assert.match(aggregator.reason, /funder's own site/u);

  const noPlace = watchlistPromotion({
    entry,
    html: page.replace("nationwide", "in the region"),
    url: entry.sourceUrl,
    nowIso: "2026-12-24T12:00:00.000Z",
  });
  assert.equal(noPlace.ok, false);
  assert.match(noPlace.reason, /does not state where/u);

  const nonprofitOnly = watchlistPromotion({
    entry,
    html: page.replace("open to for-profit businesses", "open only to nonprofit organizations"),
    url: entry.sourceUrl,
    nowIso: "2026-12-24T12:00:00.000Z",
  });
  assert.equal(nonprofitOnly.ok, false);
  assert.match(nonprofitOnly.reason, /nonprofit organizations/u);

  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, init });
    return { ok: true, status: 201, json: async () => ({}) };
  };
  await upsertSiteGrant({
    supabaseUrl: "https://example.supabase.co",
    serviceRoleKey: "service-key",
    rows: [ok.row],
    fetchImpl,
  });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /on_conflict=id/u);
  assert.equal(calls[0].init.method, "POST");
  assert.match(calls[0].init.headers.prefer, /resolution=merge-duplicates/u);
});
