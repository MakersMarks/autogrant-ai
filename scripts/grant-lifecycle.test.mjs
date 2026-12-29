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
  ensureClosedDates,
  formatLongDate,
  futureDeadlineFromHtml,
  grantResearchList,
  livePageDecision,
  removeLongClosedPrograms,
  selectLiveWatchRows,
  snapshotContentChanged,
  statusNeedsWrite,
  upsertSiteGrant,
  watchlistPromotion,
  yearsBefore,
} from "./grant-lifecycle.mjs";
import { judgeRow } from "./check-grant-sources.mjs";
import { CLOSED_FOR_GOOD_REASON, permanentClosureSignals } from "./grant-closure-signals.mjs";
import {
  deleteRemovedSiteGrants,
  deleteRemovedSiteGrantsWithClient,
  filterRemovedGrants,
} from "./removed-grants.mjs";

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

test("a blocked page stays open and asks a person to confirm in a browser", () => {
  const result = applyPageChecks(
    [openRow()],
    { "example-grant": { verdict: "blocked", httpStatus: 403 } },
    { today: TODAY, previousPages: {} },
  );
  assert.equal(result.programs[0].status, "open");
  assert.equal(result.closed.length, 0);
  assert.equal(result.review.length, 1);
  assert.match(result.review[0].reason, /blocked the automated read \(HTTP 403\)/u);
  assert.match(result.review[0].reason, /confirm in a browser/u);
});

test("a clean same-host redirect fixes the stored link; another host or a weak check never does", () => {
  const base = openRow({ sourceUrl: "https://example.org/old-grant" });
  const fixed = applyPageChecks(
    [base],
    {
      "example-grant": {
        verdict: "ok",
        httpStatus: 200,
        sameHost: true,
        redirectedTo: "https://example.org/programs/new-grant",
      },
    },
    { today: TODAY, previousPages: {} },
  );
  assert.equal(fixed.programs[0].sourceUrl, "https://example.org/programs/new-grant");
  assert.equal(fixed.programs[0].status, "open");
  assert.deepEqual(fixed.redirects, [
    {
      id: "example-grant",
      from: "https://example.org/old-grant",
      to: "https://example.org/programs/new-grant",
    },
  ]);
  assert.equal(fixed.pages["example-grant"].redirectedTo, "https://example.org/programs/new-grant");

  const offHost = applyPageChecks(
    [base],
    {
      "example-grant": {
        verdict: "ok",
        httpStatus: 200,
        sameHost: false,
        redirectedTo: "https://elsewhere.org/new-grant",
      },
    },
    { today: TODAY, previousPages: {} },
  );
  assert.equal(offHost.programs[0].sourceUrl, "https://example.org/old-grant");
  assert.equal(offHost.redirects.length, 0);

  const weak = applyPageChecks(
    [base],
    {
      "example-grant": {
        verdict: "moved",
        httpStatus: 200,
        sameHost: true,
        redirectedTo: "https://example.org/programs/new-grant",
      },
    },
    { today: TODAY, previousPages: {} },
  );
  assert.equal(weak.programs[0].sourceUrl, "https://example.org/old-grant");
  assert.equal(weak.redirects.length, 0);

  const unsafe = applyPageChecks(
    [base],
    {
      "example-grant": {
        verdict: "ok",
        httpStatus: 200,
        sameHost: true,
        redirectedTo: "http://example.org/programs/new-grant",
      },
    },
    { today: TODAY, previousPages: {} },
  );
  assert.equal(unsafe.programs[0].sourceUrl, "https://example.org/old-grant");
  assert.equal(unsafe.redirects.length, 0);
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

test("page check counters stop at two so the status file stops changing", () => {
  const open = openRow({ id: "open" });
  const expired = openRow({
    id: "expired",
    status: "closed",
    closeDate: "2026-12-01",
    closedOn: "2026-12-02",
    closedReason: CLOSED_BY_DATE_REASON,
  });
  const result = applyPageChecks(
    [open, expired],
    {
      open: { verdict: "ok", httpStatus: 200 },
      expired: { verdict: "ok", httpStatus: 200 },
    },
    {
      today: TODAY,
      previousPages: { open: { consecutiveOk: 9 }, expired: { consecutiveOk: 9 } },
    },
  );
  assert.equal(result.pages.open.consecutiveOk, 2);
  assert.equal(result.pages.expired.consecutiveOk, 2);
  assert.equal(result.programs[1].status, "closed");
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

test("status file needs a write only for grants, watchlist results or two-check counters", () => {
  const programs = [
    { id: "open", status: "open" },
    { id: "gone", status: "open" },
    { id: "closed", status: "closed" },
  ];
  const base = {
    syncedAt: "2026-12-24T06:00:00.000Z",
    today: "2026-12-24",
    closedByDate: [],
    closedByPage: [],
    reopened: [],
    reviewItems: [],
    dbClosed: [],
    dbSyncSkipped: false,
    watchlist: { checked: 0, admitted: [], results: [] },
    pages: {
      open: {
        verdict: "ok",
        httpStatus: 200,
        consecutiveGone: 0,
        consecutiveOk: 1,
        checkedAt: "2026-12-24",
      },
      gone: {
        verdict: "ok",
        httpStatus: 200,
        consecutiveGone: 0,
        consecutiveOk: 1,
        checkedAt: "2026-12-24",
      },
      closed: {
        verdict: "ok",
        httpStatus: 200,
        consecutiveGone: 0,
        consecutiveOk: 0,
        checkedAt: "2026-12-24",
      },
    },
  };
  const stampOnly = {
    ...base,
    syncedAt: "2026-12-25T05:15:00.000Z",
    today: "2026-12-25",
    reviewItems: [],
    pages: {
      open: {
        verdict: "ok",
        httpStatus: 200,
        consecutiveGone: 0,
        consecutiveOk: 7,
        checkedAt: "2026-12-25",
      },
      gone: {
        verdict: "ok",
        httpStatus: 200,
        consecutiveGone: 0,
        consecutiveOk: 8,
        checkedAt: "2026-12-25",
      },
      closed: {
        verdict: "ok",
        httpStatus: 200,
        consecutiveGone: 0,
        consecutiveOk: 0,
        checkedAt: "2026-12-25",
      },
    },
  };
  assert.equal(statusNeedsWrite(base, stampOnly, programs), false);
  assert.equal(statusNeedsWrite({}, stampOnly, programs), true);
  assert.equal(
    statusNeedsWrite(
      base,
      {
        ...stampOnly,
        reviewItems: [{ id: "open", reason: "page check: unreachable" }],
      },
      programs,
    ),
    true,
  );
  assert.equal(
    statusNeedsWrite(
      base,
      {
        ...stampOnly,
        pages: { ...stampOnly.pages, open: { ...stampOnly.pages.open, verdict: "unreachable" } },
      },
      programs,
    ),
    true,
  );
  assert.equal(statusNeedsWrite(base, { ...base, closedByPage: ["gone"] }, programs), true);
  assert.equal(statusNeedsWrite(base, { ...base, dbClosed: ["db-row"] }, programs), true);
  assert.equal(
    statusNeedsWrite(
      base,
      { ...base, watchlist: { ...base.watchlist, admitted: [{ id: "w", rowId: "r" }] } },
      programs,
    ),
    true,
  );
  const firstGone = {
    ...base,
    pages: { ...base.pages, gone: { ...base.pages.gone, consecutiveGone: 1 } },
  };
  assert.equal(statusNeedsWrite(base, firstGone, programs), true);
  const firstCleanClosed = {
    ...base,
    pages: { ...base.pages, closed: { ...base.pages.closed, consecutiveOk: 1 } },
  };
  assert.equal(statusNeedsWrite(base, firstCleanClosed, programs), true);
});

test("a page that says the program is closed for good never reopens by itself", () => {
  const html =
    "<html><body><h1>Example Small Business Grant</h1>" +
    "<p>This program has been discontinued.</p></body></html>";
  const judged = judgeRow({ title: "Example Small Business Grant" }, html, 200);
  assert.equal(judged.verdict, "says-closed");
  assert.equal(judged.closedForGood, true);
  assert.ok(judged.permanentClosedWords.includes("discontinued"));
  assert.deepEqual(permanentClosureSignals("Applications are closed for this season."), []);

  const closed = applyPageChecks(
    [openRow()],
    {
      "example-grant": {
        verdict: "says-closed",
        httpStatus: 200,
        closedWords: judged.closedWords,
        permanentClosedWords: judged.permanentClosedWords,
        closedForGood: judged.closedForGood,
      },
    },
    { today: TODAY, previousPages: {} },
  );
  assert.equal(closed.programs[0].status, "closed");
  assert.equal(closed.programs[0].closureType, "permanent");
  assert.match(closed.programs[0].closedReason, new RegExp(CLOSED_FOR_GOOD_REASON, "u"));
  assert.match(closed.programs[0].closedReason, /discontinued/u);
  assert.match(closed.review[0].reason, /removed automatically/u);

  const later = applyPageChecks(
    closed.programs,
    {
      "example-grant": {
        verdict: "ok",
        httpStatus: 200,
        sameHost: true,
        newCloseDate: "2027-06-01",
      },
    },
    { today: "2027-02-01", previousPages: closed.pages },
  );
  assert.equal(later.programs[0].status, "closed");
  assert.equal(later.reopened.length, 0);
});

test("closed rows get a clock, leave after three years, and enter research after one", () => {
  const rows = [
    openRow({ id: "old", status: "closed", closedOn: "2023-01-01", closedReason: "close date passed" }),
    openRow({ id: "mid", status: "closed", closedOn: "2025-01-01", closedReason: "close date passed" }),
    openRow({ id: "fresh", status: "closed", closedOn: "2026-06-01", closedReason: "funder page says applications are closed" }),
    openRow({ id: "permanent", status: "closed", closedOn: "2026-12-01", closedReason: "funder page says the program is closed for good (discontinued)", closureType: "permanent" }),
    openRow({ id: "annual", status: "closed", closedOn: "2020-01-01", openRecursAnnually: true }),
    openRow({ id: "missing", status: "closed" }),
  ];
  const dated = ensureClosedDates(rows, TODAY);
  assert.equal(dated.changed, true);
  assert.equal(dated.programs.find((row) => row.id === "missing").closedOn, TODAY);
  assert.equal(dated.programs.find((row) => row.id === "old").closedOn, "2023-01-01");

  const removed = removeLongClosedPrograms(dated.programs, TODAY);
  assert.deepEqual(
    removed.removed.map((row) => row.id),
    ["old"],
  );
  assert.equal(removed.programs.some((row) => row.id === "annual"), true);
  assert.equal(removed.programs.some((row) => row.id === "mid"), true);

  const research = grantResearchList(removed.programs, TODAY);
  assert.deepEqual(
    research.map((item) => [item.id, item.kind]),
    [
      ["mid", "closed-over-a-year"],
      ["permanent", "closed-for-good"],
    ],
  );
  assert.equal(yearsBefore("2028-02-29", 4), "2024-02-29");
  assert.equal(yearsBefore("2028-02-29", 3), "2025-02-28");
});

test("removed grants are filtered before writes and deleted from the database", async () => {
  const removed = new Set(["removed-one", "removed-two"]);
  assert.deepEqual(
    filterRemovedGrants([{ id: "keep" }, { id: "removed-one" }, { id: "removed-two" }], removed).map(
      (row) => row.id,
    ),
    ["keep"],
  );

  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? "GET" });
    return new Response(JSON.stringify([{ id: "removed-one" }]), { status: 200 });
  };
  const deleted = await deleteRemovedSiteGrants({
    supabaseUrl: "https://example.supabase.co",
    serviceRoleKey: "service-role",
    removedIds: removed,
    fetchImpl,
  });
  assert.deepEqual(deleted.deletedIds, ["removed-one"]);
  assert.equal(calls[0].method, "DELETE");
  assert.match(calls[0].url, /site_grants\?id=in\.\("removed-one","removed-two"\)/u);

  const dryCalls = [];
  const dryRun = await deleteRemovedSiteGrants({
    supabaseUrl: "https://example.supabase.co",
    serviceRoleKey: "service-role",
    removedIds: new Set(["removed-two"]),
    dryRun: true,
    fetchImpl: async (url, init = {}) => {
      dryCalls.push({ url, method: init.method ?? "GET" });
      return new Response(JSON.stringify([{ id: "removed-two" }]), { status: 200 });
    },
  });
  assert.deepEqual(dryRun.deletedIds, ["removed-two"]);
  assert.equal(dryCalls[0].method, "GET");
  assert.match(dryCalls[0].url, /select=id/u);

  const clientIds = [];
  const fakeClient = {
    from(table) {
      assert.equal(table, "site_grants");
      return {
        delete() {
          return {
            in(column, ids) {
              assert.equal(column, "id");
              clientIds.push(...ids);
              return Promise.resolve({ error: null });
            },
          };
        },
      };
    },
  };
  assert.equal(await deleteRemovedSiteGrantsWithClient(fakeClient, removed), 2);
  assert.deepEqual(clientIds, ["removed-one", "removed-two"]);

  const upsertCalls = [];
  await upsertSiteGrant({
    supabaseUrl: "https://example.supabase.co",
    serviceRoleKey: "service-role",
    rows: [{ id: "removed-one", title: "Old" }, { id: "keep", title: "Keep" }],
    removedIds: removed,
    fetchImpl: async (url, init = {}) => {
      upsertCalls.push({ url, body: init.body ? JSON.parse(String(init.body)) : [] });
      return new Response(null, { status: 201 });
    },
  });
  assert.equal(upsertCalls.length, 1);
  assert.deepEqual(upsertCalls[0].body.map((row) => row.id), ["keep"]);
});

test("snapshot content change ignores build timestamps but keeps real rows and rules", () => {
  const snapshot = {
    version: 1,
    generatedAt: "2026-12-24T06:00:00.000Z",
    today: "2026-12-24",
    checkedDate: "2026-12-24",
    rulesHash: "rules-a",
    liveRows: 1235,
    totalOpen: 55,
    rows: [{ id: "one", opportunity_status: "open", checked_on: "2026-12-24" }],
    hubPages: { microgrants: [] },
  };
  assert.equal(
    snapshotContentChanged(snapshot, {
      ...snapshot,
      generatedAt: "2026-12-25T05:20:00.000Z",
      today: "2026-12-25",
      checkedDate: "2026-12-25",
      liveRows: 1223,
      rows: [{ id: "one", opportunity_status: "open", checked_on: "2026-12-25" }],
    }),
    false,
  );
  assert.equal(snapshotContentChanged(null, snapshot), true);
  assert.equal(snapshotContentChanged(snapshot, { ...snapshot, totalOpen: 54 }), true);
  assert.equal(
    snapshotContentChanged(snapshot, {
      ...snapshot,
      rows: [{ id: "one", opportunity_status: "closed", checked_on: "2026-12-24" }],
    }),
    true,
  );
  assert.equal(snapshotContentChanged(snapshot, { ...snapshot, rulesHash: "rules-b" }), true);
  const federal = {
    ...snapshot,
    federal: { rows: [{ id: "federal-1", eligible_entity_types: ["States", "Cities"] }] },
  };
  assert.equal(
    snapshotContentChanged(federal, {
      ...federal,
      federal: { rows: [{ id: "federal-1", eligible_entity_types: ["Cities", "States"] }] },
    }),
    false,
  );
  assert.equal(
    snapshotContentChanged(federal, {
      ...federal,
      federal: { rows: [{ id: "federal-1", eligible_entity_types: ["Cities", "Tribes"] }] },
    }),
    true,
  );
});

test("live row watch picks open page-owned rows oldest-checked first", () => {
  const rows = [
    { id: "a", status: "open", source_system: "state_scout", portal_url: "https://a.gov/grant", updated_at: "2026-12-01" },
    { id: "b", status: "open", source_system: "local_program_crawler", portal_url: "https://b.gov/grant", updated_at: "2026-12-02" },
    { id: "c", status: "closed", source_system: "state_scout", portal_url: "https://c.gov/grant", updated_at: "2026-12-03" },
    { id: "d", status: "open", source_system: "grants.gov-bulk", portal_url: "https://d.gov/grant", updated_at: "2026-12-04" },
    { id: "e", status: "open", source_system: "state_scout", portal_url: "not-a-url", updated_at: "2026-12-05" },
  ];
  const previousPages = {
    a: { checkedAt: "2026-12-20", verdict: "live", consecutiveGone: 0 },
    b: { checkedAt: "2026-12-18", verdict: "live", consecutiveGone: 0 },
  };
  const selected = selectLiveWatchRows(rows, { previousPages, today: "2026-12-27", limit: 2 });
  assert.deepEqual(
    selected.map((row) => row.id),
    ["b", "a"],
  );
  const fresh = selectLiveWatchRows(rows, { previousPages: {}, today: "2026-12-27", limit: 5 });
  assert.deepEqual(
    fresh.map((row) => row.id),
    ["a", "b"],
  );
});

test("live row watch closes only on clear closure or two 404/410 checks", () => {
  const closed = livePageDecision(undefined, { verdict: "says-closed", httpStatus: 200, sameHost: true }, { today: "2026-12-27" });
  assert.equal(closed.close, true);
  assert.equal(closed.page.verdict, "says-closed");

  const offHost = livePageDecision(undefined, { verdict: "says-closed", httpStatus: 200, sameHost: false }, { today: "2026-12-27" });
  assert.equal(offHost.close, false);

  const firstGone = livePageDecision(undefined, { verdict: "gone", httpStatus: 404 }, { today: "2026-12-27" });
  assert.equal(firstGone.close, false);
  assert.equal(firstGone.page.consecutiveGone, 1);

  const secondGone = livePageDecision(firstGone.page, { verdict: "gone", httpStatus: 404 }, { today: "2026-12-28" });
  assert.equal(secondGone.close, true);
  assert.equal(secondGone.page.consecutiveGone, 2);

  const afterReturn = livePageDecision(secondGone.page, { verdict: "live", httpStatus: 200 }, { today: "2026-12-29" });
  assert.equal(afterReturn.close, false);
  assert.equal(afterReturn.page.consecutiveGone, 0);

  const blocked = livePageDecision(undefined, { verdict: "blocked", httpStatus: 403 }, { today: "2026-12-27" });
  assert.equal(blocked.close, false);
  assert.equal(blocked.reason, null);
});
