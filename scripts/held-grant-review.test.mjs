import test from "node:test";
import assert from "node:assert/strict";
import {
  buildReviewRow,
  classifyHeldPage,
  storedRejectReason,
} from "./held-grant-review.mjs";

const NOW = new Date("2026-12-27T12:00:00Z");
const PAD =
  " The city administers the program through its economic development office. Confirm details with the program staff before applying.";

function entry(overrides = {}) {
  return {
    id: "test-row",
    title: "Small Business Improvement Grant",
    url: "https://example.gov/small-business-grant",
    state: "OH",
    source: "state_scout",
    funder: "City of Example",
    reasons: ["no open or rolling window is stated"],
    ...overrides,
  };
}

function classify(text, overrides = {}) {
  return classifyHeldPage({ entry: entry(overrides), text, now: NOW });
}

test("rolling business grant is admitted as an actionable row", () => {
  const result = classify(
    "Small Business Improvement Grant. Eligible applicants include for-profit small businesses located in the City of Example. Grants of up to $10,000 are available to improve storefronts. Applications are accepted on a rolling basis. Required documents: a business plan and a copy of the lease." +
      PAD,
  );
  assert.equal(result.action, "admit");
  assert.deepEqual(result.row.required_documents, ["Business plan", "Copy of the lease"]);
  assert.equal(result.category, "actionable");
  assert.equal(result.row.directory_only, false);
  assert.equal(result.row.status, "open");
  assert.equal(result.row.is_rolling, true);
  assert.equal(result.row.close_date, null);
  assert.equal(result.row.award_ceiling, 10000);
  assert.equal(result.row.state ?? result.row.eligible_states[0], "OH");
});

test("dated business grant is admitted with the printed closing date", () => {
  const result = classify(
    "Small Business Improvement Grant. For-profit small businesses in Example County may apply for matching grants of up to $25,000. Applications are due by January 15, 2027." +
      PAD,
  );
  assert.equal(result.action, "admit");
  assert.equal(result.category, "actionable");
  assert.equal(result.row.close_date, "2027-01-15");
  assert.equal(result.row.is_rolling, false);
});

test("business grant with no printed window is admitted as a directory lead", () => {
  const result = classify(
    "Small Business Improvement Grant. For-profit small businesses located in the City of Example may apply for grants of up to $5,000 for facade improvements. Contact the economic development office for application materials." +
      PAD,
  );
  assert.equal(result.action, "admit");
  assert.equal(result.category, "directory-lead");
  assert.equal(result.row.directory_only, true);
  assert.equal(result.row.status, "unknown");
  assert.match(result.row.geographic_scope.admission.leadReason, /no closing window/);
  assert.match(result.row.summary_text, /Listed as a lead only/);
});

test("commercial property facade sentence supports a business grant lead", () => {
  const result = classify(
    "Facade Improvement Grant Program. The FIG program provides matching grant funds, up to a maximum of $20,000, to assist with eligible facade improvements on properties citywide that are used for commercial, industrial, office or mixed-use purposes." +
      PAD,
    { id: "local-va-newport-news", url: "https://www.nnva.gov/628/Facade-Improvement-Grant-Program", state: "VA", source: "local_program_crawler" },
  );
  assert.equal(result.action, "admit");
  assert.equal(result.category, "directory-lead");
  assert.equal(result.row.award_ceiling, 20000);
  assert.match(result.row.geographic_scope.admission.eligibilityQuote, /commercial/);
});

test("a page with two grant headings is a directory lead, not one actionable row", () => {
  const result = classify(
    [
      "Incentives & Tools",
      "Building Improvement Grant",
      "The Phoenix Urban Renewal Agency's Building Improvements Grant helps eligible commercial and mixed-use property and business owners within the Urban Renewal District invest in exterior upgrades. The program provides a 50% matching grant of up to $10,000 per property per application. Applications are reviewed on a first-come, first-served basis as funding is available.",
      "Application Form",
      "Public Art Grant",
      "The agency's Public Art Partnership Grant helps property owners, businesses, nonprofits, and local artists create artwork downtown. The program provides a 50% matching grant of up to $10,000 per property. Applications are reviewed on a first-come, first-served basis as funding is available.",
    ].join("\n") + PAD,
    {
      id: "web-scout-or-phoenix",
      title: "Phoenix Urban Renewal Grant Programs",
      url: "https://www.phoenixoregon.gov/community-economic-development/grant-programs",
      state: "OR",
    },
  );
  assert.equal(result.action, "admit");
  assert.equal(result.category, "directory-lead");
  assert.equal(result.row.directory_only, true);
  assert.match(result.row.geographic_scope.admission.leadReason, /several separate grant programs/);
});

test("a grant page that links a separate loan program in its menu is not rejected", () => {
  const result = classify(
    [
      "MN Promise Act Grant",
      "Round 2 Open! Apply Now Before Funds Run Out.",
      "Home Program Eligibility Eligible Areas Grant Process Apply",
      "NDC DEED Loan Program with MEDA",
      "The MN PROMISE Act Grant Program is a state-funded initiative designed to support small businesses in eligible areas of Minneapolis and Saint Paul through grants of up to $50,000. Round 2 is open and applications are accepted on a rolling basis until Round 2 funds are fully allocated.",
    ].join("\n") + PAD,
    { id: "web-scout-mn-promise", title: "MN PROMISE Act Grant", url: "https://www.mnpromiseact.org", state: "MN" },
  );
  assert.equal(result.action, "admit");
  assert.equal(result.category, "actionable");
  assert.equal(result.row.is_rolling, true);
  assert.equal(result.row.directory_only, false);
});

test("an incentives hub that lists loans and tax credits is rejected", () => {
  const result = classify(
    [
      "Economic Development",
      "Incentives",
      "Listed below are incentives and grants that are currently available to existing or potential businesses in Kingsport.",
      "Facade Grant",
      "Up to $10,000 for exterior improvements.",
      "Downtown Kingsport Loan Program",
      "Low-interest loans for facade improvements and equipment.",
      "New Markets Tax Credit",
      "Tax credits for qualifying projects.",
    ].join("\n") + PAD,
    { id: "web-scout-tn-kingsport", title: "Incentives", url: "https://www.kingsporttn.gov/ecd/incentives", state: "TN" },
  );
  assert.equal(result.action, "reject");
  assert.equal(result.category, "hub");
});

test("closed page is rejected", () => {
  const result = classify(
    "Small Business Improvement Grant. Eligible applicants include for-profit small businesses. Grants of up to $10,000 are available. Applications are currently closed. Please check back for the next cycle." +
      PAD,
  );
  assert.equal(result.action, "reject");
  assert.equal(result.category, "closed");
});

test("page with a passed deadline is rejected, even with a printed time", () => {
  const result = classify(
    "Commercial Revitalization Grant. The program provides grants to building and small business owners seeking to improve the exterior of commercial properties. Grants range from $5,000 to $25,000. Applications for 2026 funding must be submitted no later than 5:00 p.m. on October 16, 2026." +
      PAD,
  );
  assert.equal(result.action, "reject");
  assert.equal(result.category, "deadline-passed");
  assert.match(result.reason, /2026-10-16/);
});

test("a project completion date is not read as the application deadline", () => {
  const result = classify(
    "Downtown Facade Grant. For-profit small businesses and property owners in downtown Example may apply for matching grants of up to $15,000. All proposed work included in the application must be completed no later than June 1, 2027. Contact the office for the application." +
      PAD,
  );
  assert.equal(result.action, "admit");
  assert.equal(result.category, "directory-lead");
  assert.equal(result.row.close_date, null);
});

test("aggregator, article and news-announcement pages are rejected", () => {
  const body =
    "South Carolina small business grants. Eligible for-profit small businesses may apply for grants of up to $10,000. Applications are accepted on a rolling basis." + PAD;
  assert.equal(classify(body, { url: "https://grantdb.org/states/south-carolina" }).category, "aggregator");
  assert.equal(
    classify(body, { url: "https://www.oswegocountyny.gov/news_detail_T17_R4646.php" }).category,
    "article",
  );
  const news = classify(body, {
    title: "Oklahoma Department of Commerce Receives 2026 SBA State Trade Expansion Program Funding",
  });
  assert.equal(news.action, "reject");
  assert.equal(news.category, "article");
});

test("loan pages and nonprofit-only pages are rejected", () => {
  const loan = classify(
    "Small Business Revolving Loan Fund. The program offers low-interest loans to small businesses in Example County. Loan amounts range from $10,000 to $100,000. Applications are reviewed on a rolling basis." +
      PAD,
  );
  assert.equal(loan.action, "reject");
  assert.equal(loan.category, "repayable");

  const nonprofit = classify(
    "Community Impact Grant. Eligible applicants include 501(c)(3) nonprofit organizations and public schools. Grant awards of up to $5,000 support community programs. Applications are accepted on a rolling basis." +
      PAD,
  );
  assert.equal(nonprofit.action, "reject");
  assert.match(nonprofit.category, /not-a-business-program|excluded-applicant/);
});

test("a multi-track page with several amounts is a directory lead with no single amount", () => {
  const result = classify(
    [
      "Creative Entrepreneur Accelerator Grant",
      "The Creative Entrepreneur Accelerator is designed for creative entrepreneurs who are growing and developing their for-profit business in Pennsylvania.",
      "The Growth track provides grants of up to $4,000. The Impact track provides grants of up to $17,000.",
      "Applications for the current round close December 31, 2026.",
    ].join("\n") + PAD,
    {
      id: "web-scout-pa-creative",
      title: "Apply for a Creative Entrepreneur Accelerator Grant",
      url: "https://www.pa.gov/services/coa/apply-for-a-creative-entrepreneur-accelerator-grant",
      state: "PA",
    },
  );
  assert.equal(result.action, "admit");
  assert.equal(result.category, "directory-lead");
  assert.equal(result.row.directory_only, true);
  assert.equal(result.row.award_ceiling, 0);
  assert.match(result.row.geographic_scope.admission.leadReason, /several grant tracks/);
});

test("an application-process page with no eligibility quote is rejected", () => {
  const result = classify(
    "Application Process - City of Minneapolis. Follow the steps below to prepare your application packet. Submit the packet to the grants office. Staff review packets and contact applicants with a decision." +
      PAD,
    {
      title: "Facade improvement matching grant application process",
      url: "https://www.minneapolismn.gov/business-services/business-assistance/financing-developers/great-streets/facade-improvement-matching-grant/application-process",
      state: "MN",
    },
  );
  assert.equal(result.action, "reject");
  assert.equal(result.category, "process-page");
});

test("a business page with no eligibility sentence is held, not admitted", () => {
  const result = classify(
    "Economic Development Office. The office supports local businesses and neighborhoods through a range of services, small grants and programs. Contact the office to learn more about available resources and staff support." +
      PAD,
  );
  assert.equal(result.action, "hold");
  assert.equal(result.category, "unproven");
});

test("an unreadable page is held, unless the entry already records a reject reason", () => {
  const held = classify("Access denied.");
  assert.equal(held.action, "hold");
  assert.equal(held.category, "unreadable");

  const withReason = classify("Access denied.", {
    id: "iowagrants-123",
    source: "playwright_script",
    reasons: ["program is for a school, students, teachers or a clinical residency"],
  });
  assert.equal(withReason.action, "reject");
  assert.equal(withReason.category, "stored-reject");
  assert.equal(
    storedRejectReason({ reasons: ["who may apply does not include a for-profit business"] }),
    "who may apply does not include a for-profit business",
  );
  assert.equal(storedRejectReason({ reasons: ["no open or rolling window is stated"] }), null);
});

const BUSINESS_GRANT_TEXT =
  "Small Business Improvement Grant. For-profit small businesses in Example may apply for grants of up to $10,000. Applications are due by February 1, 2027." +
  PAD;

test("form-center URL and Form Center titles reject even when a business quote exists", () => {
  const byUrl = classify(BUSINESS_GRANT_TEXT, {
    url: "https://www.petersburgva.gov/FormCenter/Economic-Development-7/Facade-Improvement-Grant-45",
  });
  assert.equal(byUrl.action, "reject");
  assert.equal(byUrl.category, "process-page");

  const byTitle = classify(BUSINESS_GRANT_TEXT, {
    title: "Form Center • Economic Development Authority Facade Improvement Grant",
    url: "https://www.example.gov/grant",
  });
  assert.equal(byTitle.action, "reject");
  assert.equal(byTitle.category, "process-page");
});

test("generic grant index titles reject as a hub", () => {
  for (const title of [
    "Grants",
    "Small Business Grants",
    "Program Applications",
    "Business Grants",
    "Community & Economic Development",
  ]) {
    const result = classify(BUSINESS_GRANT_TEXT, { title, url: "https://www.example.gov/x" });
    assert.equal(result.action, "reject", title);
    assert.equal(result.category, "hub", title);
  }
});

test("press release pages and news titles reject as articles", () => {
  const byUrl = classify(BUSINESS_GRANT_TEXT, {
    url: "https://accd.vermont.gov/press-releases/elevate-vermont-matching-grants-now-open",
  });
  assert.equal(byUrl.action, "reject");
  assert.equal(byUrl.category, "article");

  const byTitle = classify(BUSINESS_GRANT_TEXT, {
    title: "Still time to apply for the Working Lands grant",
    url: "https://agriculture.vermont.gov/grants",
  });
  assert.equal(byTitle.action, "reject");
  assert.equal(byTitle.category, "article");
});

test("aggregator hosts reject as aggregators", () => {
  for (const url of [
    "https://grantfinder.io/grants/62183",
    "https://www.freshgrants.com/grant/giant-vision",
    "https://grantexec.com/opportunity/123",
  ]) {
    const result = classify(BUSINESS_GRANT_TEXT, { url });
    assert.equal(result.action, "reject", url);
    assert.equal(result.category, "aggregator", url);
  }
});

test("a lending tip far below the program text does not reject a real grant", () => {
  const filler = " The program office reviews each application and confirms the award terms in writing.".repeat(22);
  const result = classify(
    "State Trade Expansion Program Grant funds are available to support state businesses with international marketing events. For-profit small businesses in Example may apply for reimbursement grants of up to $12,000. Applications are open year-round." +
      filler +
      " A favorable line of credit can help a business negotiate better terms with suppliers.",
    { title: "State Trade Expansion Program", url: "https://wyomingbusiness.org/business/expand/state-trade-expansion-program" },
  );
  assert.equal(result.action, "admit");
});

test("review row keeps the held id, state and a plain summary", () => {
  const row = buildReviewRow({
    entry: entry({ id: "tn-example", state: "TN" }),
    text:
      "Small Business Improvement Grant. For-profit small businesses in Example may apply for grants of up to $10,000. Applications are due by February 1, 2027." +
      PAD,
    now: NOW,
  });
  assert.equal(row.id, "tn-example");
  assert.deepEqual(row.eligible_states, ["TN"]);
  assert.equal(row.close_date, "2027-02-01");
  assert.match(row.summary_text, /Live page checked 2026-12-27/);
  assert.match(row.summary_text, /deadline and amount read from the funder's page on 2026-12-27/);
  assert.equal(row.directory_only, false);
  assert.equal(row.status, "open");
});
