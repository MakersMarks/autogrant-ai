import assert from "node:assert/strict";
import test from "node:test";
import {
  businessEligible,
  crawl,
  extractLinks,
  findDeadline,
  firstParagraph,
  isRolling,
  parseAcrePrograms,
  parseAward,
  parseStatedDate,
  programLinks,
  statusOf,
} from "./sc.mjs";

const COMMERCE_INDEX = "https://www.sccommerce.com/incentives-grants/grants";
const AG_INDEX = "https://agriculture.sc.gov/farm-and-business-support/grants/";
const ACRE = "https://acre-sc.com/programs/";

function page(title, body) {
  return `<!doctype html><html><head><title>${title} | South Carolina</title></head><body>${body}</body></html>`;
}

test("reads only the dates the state actually wrote", () => {
  assert.equal(parseStatedDate("Applications are due by 5 p.m. ET Sept. 30, 2026."), "2026-09-30");
  assert.equal(parseStatedDate("Application Deadline: 5:00 pm EST October 16, 2026"), "2026-10-16");
  assert.equal(parseStatedDate("accepted through 09/30/2026"), "2026-09-30");
  // No year on the page means no deadline we can stand behind.
  assert.equal(parseStatedDate("Applications close October 16"), null);
  assert.equal(parseStatedDate("no dates here"), null);
});

test("finds a deadline sentence and ignores prose without a date", () => {
  const withDate = findDeadline([
    "Relentless Challenge",
    "Applications will be accepted electronically from Sept. 1 through Sept. 30, 2026.",
    "Submit the complete application electronically by the deadline.",
  ]);
  assert.equal(withDate?.date, "2026-09-30");
  assert.match(withDate?.sentence ?? "", /accepted electronically/);

  assert.equal(
    findDeadline(["Applications are reviewed on a rolling basis while funding remains."]),
    null,
  );
});

test("emits one award only when it is unambiguous", () => {
  assert.deepEqual(parseAward(["Awards: up to $25,000 in grant funding"]), {
    floor: 0,
    ceiling: 25000,
  });
  assert.deepEqual(parseAward(["Grant awards up to $1 million per project"]), {
    floor: 0,
    ceiling: 1000000,
  });
  assert.equal(
    parseAward([
      "Up to $50,000 Traditional Small Business track",
      "Up to $75,000 Innovation track",
    ]),
    null,
  );
  assert.equal(parseAward(["Awarded Projects", "Total Grant Award: $2,288,588.00"]), null);
});

test("status comes from the page, then from its own date", () => {
  assert.equal(statusOf(["Applications are now open"], null), "open");
  assert.equal(statusOf(["The application period closed on July 11, 2026"], null), "closed");
  assert.equal(statusOf(["Contact the program office."], "2020-01-01"), "closed");
  assert.equal(statusOf(["Contact the program office."], null), "unknown");
});

test("rolling language is kept as stated", () => {
  assert.equal(
    isRolling(["Applications are reviewed on a rolling basis while funding remains."]),
    true,
  );
  assert.equal(isRolling(["Applications are due by Sept. 30, 2026."]), false);
});

test("index links drop navigation, translations and paperwork", () => {
  const html = `
    <a href="/incentives-grants/grants/relentless-challenge-grant-program">Relentless Challenge Grant</a>
    <a href="/de/incentives-grants/grants/community-development-block-grant/how-apply">Antrag</a>
    <a href="/incentives-grants/grants/community-development-block-grant-cdbg/program-documents-resources/forms-library">Forms</a>
    <a href="https://example.com/grants/elsewhere">Elsewhere</a>`;
  assert.deepEqual(programLinks(html, COMMERCE_INDEX), [
    "https://www.sccommerce.com/incentives-grants/grants/relentless-challenge-grant-program",
  ]);
  assert.equal(extractLinks(html, COMMERCE_INDEX).length, 4);
});

test("the agriculture index keeps root-level program pages and drops its navigation", () => {
  const html = `
    <a href="/market-news/">Market News Reports</a>
    <a href="/about/">About Agriculture in SC</a>
    <a href="/increased-processing-capacity-and-efficiency-grant-program/">Increased Processing Capacity &amp; Efficiency</a>
    <a href="/helene/">SC Disaster Relief Block Grant for Helene</a>`;
  assert.deepEqual(programLinks(html, AG_INDEX, "agriculture"), [
    "https://agriculture.sc.gov/increased-processing-capacity-and-efficiency-grant-program",
    "https://agriculture.sc.gov/helene",
  ]);
});

test("a page that only public entities can use is not a business listing", () => {
  assert.equal(
    businessEligible([
      "The Rural Development Initiative provides competitive grants to eligible county and municipal governments.",
    ]),
    false,
  );
  assert.equal(
    businessEligible([
      "South Carolina companies may apply for up to $75,000 to support applied research projects.",
    ]),
    true,
  );
});

test("the first paragraph skips navigation and cookie boilerplate", () => {
  assert.equal(
    firstParagraph([
      "Skip to main content",
      "This site uses cookies to improve your experience.",
      "South Carolina companies may apply for matching funds that help move a product from prototype to production.",
    ]),
    "South Carolina companies may apply for matching funds that help move a product from prototype to production.",
  );
});

test("ACRE's two business programs are separate listings with their stated award", () => {
  const html = page(
    "Programs &#8211; SC ACRE",
    `<h2>Advanced Entrepreneurship Program (Spring)</h2>
     <p>Our advanced entrepreneurship program, held each year in the late spring, is ACRE's flagship program that seeks to invest in agricultural entrepreneurs.</p>
     <p>Awardees receive up to $25,000 in grant funding, access to a network of business advisors.</p>
     <h2>Agribusiness Planning Curriculum</h2>
     <p>ACRE's fall agribusiness planning curriculum is open to new farmers who are having business issues.</p>`,
  );
  const listings = parseAcrePrograms(html);
  assert.equal(listings.length, 2);
  const advanced = listings.find((listing) => /Advanced/.test(listing.title));
  assert.equal(advanced?.awardCeiling, 25000);
  assert.equal(advanced?.closeDate, null);
});

test("a later program's award does not make the first program's award ambiguous", () => {
  const html = page(
    "Programs",
    `<h2>Advanced Entrepreneurship Program (Spring)</h2>
     <p>Our advanced entrepreneurship program invests in agricultural entrepreneurs.</p>
     <p>Awardees receive up to $25,000 in grant funding.</p>
     <h2>Agribusiness Planning Curriculum</h2>
     <p>The planning curriculum is open to new farmers.</p>
     <p>Microgrants of up to $5,000 are offered to attendees.</p>`,
  );
  const advanced = parseAcrePrograms(html).find((listing) => /Advanced/.test(listing.title));
  assert.equal(advanced?.awardCeiling, 25000);
});

test("crawl reads the indexes, keeps business programs and skips the rest", async () => {
  const pages = new Map([
    [
      COMMERCE_INDEX,
      page(
        "Grants",
        `<a href="/incentives-grants/grants/example-business-grant">Example Business Grant</a>
         <a href="/incentives-grants/grants/community-development-block-grant-cdbg">CDBG</a>`,
      ),
    ],
    [
      "https://www.sccommerce.com/incentives-grants/grants/example-business-grant",
      page(
        "Example Business Grant Program",
        `<h1>Example Business Grant Program</h1>
         <p>South Carolina companies and entrepreneurs may request matching funds for growth projects.</p>
         <p>Applications are due by 5 p.m. ET Sept. 30, 2026.</p>
         <p>Up to $50,000 per request.</p>`,
      ),
    ],
    [
      "https://www.sccommerce.com/incentives-grants/grants/community-development-block-grant-cdbg",
      page(
        "Community Development Block Grant",
        `<p>The CDBG program awards funds to county and municipal governments only.</p>`,
      ),
    ],
    [
      AG_INDEX,
      page(
        "Grants",
        `<a href="/increased-processing-capacity-and-efficiency-grant-program/">Processing Capacity</a>`,
      ),
    ],
    [
      "https://agriculture.sc.gov/increased-processing-capacity-and-efficiency-grant-program",
      page(
        "Increased Processing Capacity and Efficiency Grant Program",
        `<p>Proposals must be for processing facilities run by South Carolina businesses.</p>
         <p>Qualified applications were reviewed by a panel.</p>`,
      ),
    ],
    [
      ACRE,
      page(
        "Programs",
        `<h2>Advanced Entrepreneurship Program (Spring)</h2>
         <p>Our advanced entrepreneurship program, held each year in the late spring, invests in agricultural entrepreneurs.</p>
         <p>Awardees receive up to $25,000 in grant funding.</p>`,
      ),
    ],
  ]);

  const fetchImpl = async (url) => {
    const body = pages.get(String(url));
    return new Response(body ?? page("Page Not Found", "<p>Not found</p>"), { status: 200 });
  };

  const result = await crawl({ fetchImpl, pauseMs: 0 });
  const ids = result.listings.map((listing) => listing.externalId).sort();

  assert.deepEqual(ids, [
    "sc-acre-advanced-entrepreneurship",
    "sc-example-business-grant",
    "sc-increased-processing-capacity-and-efficiency-grant-program",
  ]);

  const example = result.listings.find((l) => l.externalId === "sc-example-business-grant");
  assert.equal(example?.closeDate, "2026-09-30");
  assert.equal(example?.awardCeiling, 50000);
  assert.equal(example?.status, "closed");

  // The processing page states no date, so no date is invented.
  const processing = result.listings.find((l) => /processing/.test(l.externalId));
  assert.equal(processing?.closeDate, null);

  // CDBG is public-entity-only and is counted, not listed.
  assert.equal(result.skipped, 1);
  assert.match(result.warnings.join(" "), /public-entity-only/);
});

test("skips a nutrition program and a long-dead cycle, and says why", async () => {
  const pages = new Map([
    [COMMERCE_INDEX, page("Grants", "<p>Nothing posted.</p>")],
    [AG_INDEX, page("Grants", `<a href="/sfmnp/">SFMNP</a><a href="/old-grant/">Old Grant</a>`)],
    [
      "https://agriculture.sc.gov/sfmnp",
      page(
        "Senior Farmers Market Nutrition Program",
        "<p>Farmers redeem vouchers issued to seniors.</p>",
      ),
    ],
    [
      "https://agriculture.sc.gov/old-grant",
      page(
        "Old Grant",
        `<p>Farmers may apply for up to $10,000.</p>
         <p>Applications closed on December 20, 2023.</p>`,
      ),
    ],
    [ACRE, page("Programs", "<p>Nothing posted.</p>")],
  ]);
  const fetchImpl = async (url) =>
    new Response(pages.get(String(url)) ?? page("Page Not Found", "<p>nope</p>"), { status: 200 });

  const result = await crawl({ fetchImpl, pauseMs: 0 });
  assert.deepEqual(result.listings, []);
  assert.equal(result.skipped, 2);
  assert.match(result.warnings.join(" "), /not-a-grant/);
  assert.match(result.warnings.join(" "), /stale-closed-cycle/);
});

test("an unreachable index warns and still returns what it read", async () => {
  const fetchImpl = async (url) => {
    if (String(url) === AG_INDEX) throw new Error("socket hang up");
    return new Response(
      String(url) === COMMERCE_INDEX
        ? page("Grants", "<p>No programs posted yet.</p>")
        : page("Programs", "<p>Nothing here yet.</p>"),
      { status: 200 },
    );
  };
  const result = await crawl({ fetchImpl, pauseMs: 0 });
  assert.deepEqual(result.listings, []);
  assert.match(result.warnings.join(" "), /could not be read/);
});
