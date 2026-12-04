import assert from "node:assert/strict";
import test from "node:test";
import {
  crawl,
  findDates,
  parseGrantsIndex,
  parseProgramPage,
  pickDeadlineDate,
  STATE,
} from "./tn.mjs";

const indexHtml = `
<section class="container"><div class="row cards-holder">
  <div class="col-md-4"><div class="card"><div class="card-txt">
    <h3><a href="https://tnartscommission.org/grants/arts-build-communities-grant/">Arts Build Communities</a></h3>
    <p>Locally administered grants for arts projects focusing on community priorities.</p>
  </div></div></div>
  <div class="col-md-4"><div class="card"><div class="card-txt">
    <h3><a href="https://tnartscommission.org/grants/revolving-loan-fund/">Arts Revolving Loan Fund</a></h3>
    <p>A revolving loan fund for arts organizations.</p>
  </div></div></div>
  <div class="col-md-4"><div class="card"><div class="card-txt">
    <h3><a href="https://tnartscommission.org/grants/arts-build-communities-grant/">Arts Build Communities</a></h3>
    <p>Duplicate card.</p>
  </div></div></div>
</div></section>`;

const deadlinePage = `
<div class="content">
  <p>Arts Build Communities is a non-matching grant for Tennessee organizations.</p>
  <h2>Application Deadline</h2>
  <p>Applications must be submitted online by 11:59 p.m. (CT) on July 1, 2026.</p>
  <p>Organizations may request up to $50,000 for the project period.</p>
  <h2>Who May Apply</h2>
  <p>501(c)(3) nonprofit organizations chartered in Tennessee.</p>
</div>`;

const twoDatePage = `
<div class="content">
  <h2>Application Deadline</h2>
  <p>Applications open April 1, 2026 and must be submitted by July 1, 2026 at 11:59 p.m.</p>
  <p>Maximum grant of $25,000.</p>
</div>`;

const rollingPage = `
<div class="content">
  <p>Mini-grants are accepted on a rolling basis throughout the year.</p>
  <p>Requests up to $3,000 are considered monthly.</p>
</div>`;

test("index cards are read, deduplicated and limited to the Commission's own pages", () => {
  const cards = parseGrantsIndex(indexHtml);
  assert.equal(cards.length, 2);
  assert.equal(cards[0].title, "Arts Build Communities");
  assert.match(cards[0].url, /^https:\/\/tnartscommission\.org\/grants\//);
  assert.equal(
    cards[0].summary,
    "Locally administered grants for arts projects focusing on community priorities.",
  );
});

test("an empty or unrelated page yields no cards instead of throwing", () => {
  assert.deepEqual(parseGrantsIndex(""), []);
  assert.deepEqual(parseGrantsIndex("<html><body><p>No grants today.</p></body></html>"), []);
});

test("a single stated deadline becomes an ISO date, and the award cap is read", () => {
  const page = parseProgramPage(deadlinePage);
  assert.equal(page.closeDate, "2026-07-01");
  assert.equal(page.awardCeiling, 50000);
  assert.ok(page.eligibleEntityTypes.includes("nonprofit_501c3"));
  assert.equal(page.eligibleEntityTypes.includes("for_profit"), false);
});

test("an open date and a due date resolve to the one the page calls due", () => {
  const page = parseProgramPage(twoDatePage);
  assert.equal(page.closeDate, "2026-07-01");
  assert.equal(page.awardCeiling, 25000);
});

test("two dates with no wording to tell them apart stay unset rather than guessing", () => {
  const windowText = "Application Deadline March 3, 2027 awards announced June 12, 2027";
  assert.equal(pickDeadlineDate(windowText), null);
});

test("a program the page marks closed is reported closed, without a deadline", () => {
  const closedPage = `
    <div class="content">
      <p>CLOSED. Applications are not being accepted for new projects in FY28.</p>
      <h2>Application Deadline</h2>
      <p>Applications must be submitted by July 1, 2026.</p>
    </div>`;
  const page = parseProgramPage(closedPage);
  assert.equal(page.isClosed, true);
});

test("a rolling program is marked rolling with no invented date", () => {
  const page = parseProgramPage(rollingPage);
  assert.equal(page.isRolling, true);
  assert.equal(page.closeDate, null);
  assert.equal(page.awardCeiling, 3000);
});

test("dates are normalised and impossible dates are dropped", () => {
  assert.deepEqual(findDates("closes Dec. 18, 2026 and reopens Feb 1, 2027"), [
    "2026-12-18",
    "2027-02-01",
  ]);
  assert.deepEqual(findDates("closes February 30, 2026"), []);
});

test("crawl skips loans, never invents a deadline, and keeps the official link", async () => {
  const fetchImpl = async (url) => {
    if (String(url).endsWith("/grants/")) return new Response(indexHtml, { status: 200 });
    return new Response(deadlinePage, { status: 200 });
  };
  const result = await crawl({ fetchImpl, pauseMs: 0 });
  assert.equal(result.skipped, 1);
  assert.equal(result.listings.length, 1);
  const listing = result.listings[0];
  assert.equal(listing.externalId, "arts-arts-build-communities-grant");
  assert.equal(listing.closeDate, "2026-07-01");
  assert.equal(listing.awardCeiling, 50000);
  assert.equal(listing.isClosed, false);
  assert.equal(listing.agency, STATE.portalName);
  assert.match(listing.applyUrl, /^https:\/\//);
});

test("a failed program page keeps the listing with no deadline and records a warning", async () => {
  const fetchImpl = async (url) => {
    if (String(url).endsWith("/grants/")) return new Response(indexHtml, { status: 200 });
    return new Response("nope", { status: 503 });
  };
  const result = await crawl({ fetchImpl, pauseMs: 0 });
  assert.equal(result.listings.length, 1);
  assert.equal(result.listings[0].closeDate, null);
  assert.equal(result.warnings.length, 1);
});

test("an empty live index fails loudly instead of shipping nothing", async () => {
  const fetchImpl = async () =>
    new Response("<html><body>maintenance</body></html>", { status: 200 });
  await assert.rejects(() => crawl({ fetchImpl, pauseMs: 0 }), /no program cards/i);
});
