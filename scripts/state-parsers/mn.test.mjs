import assert from "node:assert/strict";
import { test } from "node:test";
import {
  STATE,
  crawl,
  isoDateFromText,
  mentionsForProfit,
  parseMdhMarkdown,
  parsePcaMarkdown,
} from "./mn.mjs";

test("a negated for-profit mention is not an opening for a business", () => {
  assert.equal(mentionsForProfit("Nonprofit and For-profit Organizations"), true);
  assert.equal(
    mentionsForProfit("An eligible applicant is a hospital that is not for profit."),
    false,
  );
  assert.equal(mentionsForProfit("Is not-for-profit"), false);
  assert.equal(mentionsForProfit("For-profit Organizations may apply"), true);
});

const PCA_FIXTURE = `Title: Grants, loans, and contracts | Minnesota Pollution Control Agency

Markdown Content:
## Stay connected

*   Keep in touch

## Open grants and loans

### [CSFS: Statewide food-to-livestock grants](https://www.pca.state.mn.us/grants-and-loans/csfs-statewide-food-to-livestock-grants)

**Application deadline: February 16, 2027**

The MPCA has approximately $428,000 available to support projects across the state that will result in a measurable diversion of wasted food.

### [Solid Waste Processing Facilities Capital Assistance Program](https://www.pca.state.mn.us/grants-and-loans/solid-waste-processing-facilities-capital-assistance-program)

Grants to help counties and private facilities build or upgrade solid waste processing capacity in Minnesota.

### [CSFS - Organics management loans](https://www.pca.state.mn.us/grants-and-loans/csfs-organics-management-loans)

**Application deadline: April 30, 2029**

A limited-time organics management financing window under the Environmental Assistance Loan Program.

### [Get the Lead Out - Lead-free fishing tackle rebate program](https://www.pca.state.mn.us/grants-and-loans/get-the-lead-out-lead-free-fishing-tackle-rebate-program)

**Application deadline: March 31, 2027**

Retail establishments can receive a 45% rebate on purchases of lead-free tackle for resale.

## Professional and technical contract opportunities

### [Some contract](https://www.pca.state.mn.us/contracts/example)

Not a grant.

## Recently closed grants and loans

### Closed: [E-bikes for business grant](https://www.pca.state.mn.us/grants-and-loans/e-bikes-for-business-grant)

Closed.
`;

const MDH_FIXTURE = `Title: Grants and Loans: Open Grant Opportunities

Markdown Content:
## Open Opportunities

[**The Long COVID and Related Conditions: Network and Capacity Building Grant**](https://www.health.mn.gov/diseases/longcovid/funding/2027grants/index.html)

**Intent to Apply Deadline:** N/A
**Application Deadline:** Thursday, January 28, 2027, 11:59 p.m. CT
**Eligible Applicants:**Eligible applicants for this competitive process may include but are not limited to:

*   Nonprofit and For-profit Organizations
*   Community-based Organizations

[**American Indian Special Emphasis Grant Program**](https://www.health.mn.gov/about/org/indianhealth/aiseg/index.html)

**Application Deadline:** Thursday, February 11, 2027, 11:59 p.m. CT
**Eligible Applicants:** Eligible applicants are American Indian community-based organizations.

*   Nonprofit urban American Indian Community-based Organizations

[**Rural Hospital Planning and Transition Grant Program**](https://www.health.mn.gov/facilities/ruralhealth/funding/grants/index.html)

**Application Deadline:** Friday, December 11, 2026, 4:30 p.m. CT
**Eligible Applicants:**An eligible applicant is a non-federal, general acute care hospital in Minnesota that:

*   Has 50 or fewer beds, and
*   Is not for profit.

[**Source Water Protection Grants**](https://www.health.mn.gov/communities/environment/water/swp/grants.html)

**Application Deadline:**
**Competitive Grant:** Tuesday, January 5, 2027 - Thursday, February 4, 2027, 4:30 p.m. CT
**Eligible Applicants:** Public water systems, including for-profit owners of community water systems.
`;

test("isoDateFromText reads the date a page states and nothing else", () => {
  assert.equal(isoDateFromText("Friday, December 18, 2026, 11:59 p.m. CT"), "2026-12-18");
  assert.equal(isoDateFromText("February 16, 2027"), "2027-02-16");
  assert.equal(isoDateFromText("N/A"), null);
  assert.equal(isoDateFromText(""), null);
  assert.equal(isoDateFromText(undefined), null);
});

test("MPCA parse keeps open grants with and without a deadline", () => {
  const { listings, skipped } = parsePcaMarkdown(PCA_FIXTURE);
  const ids = listings.map((l) => l.externalId);
  assert.deepEqual(ids, [
    "pca-csfs-statewide-food-to-livestock-grants",
    "pca-get-the-lead-out-lead-free-fishing-tackle-rebate-program",
  ]);
  const food = listings.find((l) => l.externalId === "pca-csfs-statewide-food-to-livestock-grants");
  assert.equal(food.closeDate, "2027-02-16");
  assert.equal(food.agency, "Minnesota Pollution Control Agency");
  assert.match(food.summary, /measurable diversion/);
  assert.equal(skipped, 2, "the loan and the government-only program are counted, not listed");
});

test("MPCA parse ignores contracts, closed programs and government-only funds", () => {
  const { listings } = parsePcaMarkdown(PCA_FIXTURE);
  assert.ok(!listings.some((l) => l.title.includes("Some contract")));
  assert.ok(!listings.some((l) => /e-bikes/i.test(l.title)));
  assert.ok(
    !listings.some((l) => /solid waste processing/i.test(l.title)),
    "a program for local governments is not offered to a business",
  );
});

test("MDH parse keeps only opportunities open to for-profit applicants", () => {
  const { listings, skipped } = parseMdhMarkdown(MDH_FIXTURE);
  const titles = listings.map((l) => l.title);
  assert.deepEqual(titles, [
    "The Long COVID and Related Conditions: Network and Capacity Building Grant",
    "Source Water Protection Grants",
  ]);
  assert.equal(listings[0].closeDate, "2027-01-28");
  assert.equal(listings[1].closeDate, "2027-01-05", "the first stated program deadline");
  assert.equal(
    skipped,
    2,
    "the nonprofit-only program and the not-for-profit hospital program are not offered to a business",
  );
});

test("crawl reads both pages and reports a blocked page as a warning", async () => {
  const pages = new Map([
    [`https://r.jina.ai/${STATE.listUrls[0]}`, PCA_FIXTURE],
    [`https://r.jina.ai/${STATE.listUrls[1]}`, MDH_FIXTURE],
  ]);
  const fetchImpl = async (url) => {
    const body = pages.get(String(url));
    if (!body) return { ok: false, status: 503, text: async () => "" };
    return { ok: true, status: 200, text: async () => body };
  };
  const result = await crawl({ fetchImpl });
  assert.equal(result.listings.length, 4);
  assert.deepEqual(result.warnings, []);
  assert.equal(result.skipped, 4);
});

test("crawl never throws when the relay answers with a bot challenge", async () => {
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    text: async () =>
      "We apologize for the inconvenience... but your activity made us think that you are a bot.",
  });
  const result = await crawl({ fetchImpl });
  assert.deepEqual(result.listings, []);
  assert.equal(result.warnings.length, 2);
  assert.match(result.warnings[0], /bot challenge/);
});

test("crawl falls back to the agency page when the relay answers 401", async () => {
  const page =
    "## Open grants and loans\n### Small Business Recycling Grant\nDeadline: March 1, 2027\n[Apply](https://www.pca.state.mn.us/apply)";
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(url);
    if (String(url).startsWith("https://r.jina.ai/")) {
      return { ok: false, status: 401, text: async () => "unauthorized" };
    }
    return { ok: true, status: 200, text: async () => page };
  };

  const result = await crawl({ fetchImpl });
  // The relay was tried, then the official page — not reported as "no listings".
  assert.ok(seen.some((url) => String(url).startsWith("https://r.jina.ai/")));
  assert.ok(seen.some((url) => String(url).startsWith("https://www.pca.state.mn.us/")));
  // Whatever the page yields, the failure must not be "relay answered 401".
  assert.doesNotMatch(result.warnings.join(" "), /401/);
});
