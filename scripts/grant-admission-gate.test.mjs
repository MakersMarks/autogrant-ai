import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  businessExclusion,
  eligibilityQuoteFromText,
  gateGrantRow,
  mergeHeldState,
  quoteSupportsBusiness,
  writeHeldState,
} from "./grant-admission-gate.mjs";

const NOW = new Date("2026-12-27T12:00:00Z");

function row(overrides = {}) {
  return {
    id: "ia-test-program",
    title: "Main Street Equipment Grant",
    funder_name: "Iowa Economic Development Authority",
    summary_text: "A grant for Iowa small businesses.",
    eligible_entity_types: ["for_profit", "small_business"],
    eligible_states: ["IA"],
    states: ["IA"],
    status: "open",
    deadline: "2027-03-01",
    close_date: "2027-03-01T00:00:00.000Z",
    is_rolling: false,
    directory_only: false,
    geographic_scope: {
      level: "state_specific",
      allowedStates: ["IA"],
      admission: {
        eligibilityQuote: "Eligible applicants include Iowa for-profit businesses with fewer than 50 employees.",
        checkedAt: NOW.toISOString(),
      },
    },
    ...overrides,
  };
}

test("reads a real business eligibility sentence and ignores vague mentions", () => {
  assert.equal(
    eligibilityQuoteFromText(
      "Program overview. Eligible applicants include Iowa for-profit businesses with fewer than 50 employees.",
    ),
    "Eligible applicants include Iowa for-profit businesses with fewer than 50 employees.",
  );
  assert.equal(
    eligibilityQuoteFromText("Grants to cities for downtown building repairs. The city must be the applicant."),
    null,
  );
  assert.equal(eligibilityQuoteFromText("Business support programs are listed on this page."), null);
  assert.equal(eligibilityQuoteFromText("Applications are due March 1, 2027."), null);
});

test("a business exclusion sentence is never a supporting quote", () => {
  assert.match(
    businessExclusion("Eligible applicants are nonprofit organizations only."),
    /nonprofit organizations only|non[-\s]?profits?\s+only/iu,
  );
  assert.match(businessExclusion("The city must be the applicant."), /city must be the applicant/iu);
  assert.equal(
    businessExclusion("Eligible applicants include nonprofit and for-profit organizations."),
    null,
  );
  assert.equal(quoteSupportsBusiness("Eligible applicants are nonprofit organizations only."), false);
  assert.equal(quoteSupportsBusiness("For-profit businesses may apply."), true);
  assert.equal(quoteSupportsBusiness("Eligible applicants include nonprofit and for-profit organizations."), true);
  assert.equal(quoteSupportsBusiness("Cost-share grants for Iowa farmers, food processors, and small businesses."), true);
  assert.equal(
    quoteSupportsBusiness(
      "in small business grants to women & minority-owned businesses since 2016.",
    ),
    true,
  );
  assert.equal(
    quoteSupportsBusiness(
      "To apply, a business must: be a for-profit business based and operating in the United States (the 50 states and the District of Columbia).",
    ),
    true,
  );
  assert.equal(
    quoteSupportsBusiness("Eligible small rural hospitals may be for-profit, not-for-profit or tribal organizations."),
    false,
  );
  // Not-eligible wording, projects that serve businesses, and nav text never pass.
  assert.equal(
    quoteSupportsBusiness(
      "Individuals and organizations awarded Partnership Support funding are not eligible unless they are for-profit businesses.",
    ),
    false,
  );
  assert.equal(
    quoteSupportsBusiness("Eligible grantees may propose a project targeted at planning for businesses and employers."),
    false,
  );
  assert.equal(
    quoteSupportsBusiness("Eligible applicants must submit an application form and provide a business plan, plus evidence of matching funds."),
    false,
  );
  assert.equal(
    quoteSupportsBusiness("Government units that are local arts agencies are eligible for Partnership Support funding."),
    false,
  );
  assert.equal(
    quoteSupportsBusiness("Incentives & Grants Open submenu for Incentives & Grants Back to main menu business"),
    false,
  );
});

test("an Eligible Applicants heading lends its bullet list as the quote", () => {
  const quote = eligibilityQuoteFromText(
    "**Eligible Applicants:**Eligible applicants for this competitive process may include but are not limited to:\n*   Nonprofit and For-profit Organizations\n*   Community-based Organizations\n**Application Deadline:** March 1, 2027",
  );
  assert.ok(quote);
  assert.match(quote, /eligible applicants/iu);
  assert.match(quote, /for-profit organizations/iu);
});

test("admits a row with a quoted business eligibility, a place and an open window", () => {
  const gate = gateGrantRow(row(), { now: NOW });
  assert.deepEqual(gate, { verdict: "admit", admitted: true, reasons: [] });
});

test("holds a row that does not quote who may apply, with no default", () => {
  const gate = gateGrantRow(
    row({
      geographic_scope: { level: "state_specific", allowedStates: ["IA"], admission: { checkedAt: NOW.toISOString() } },
    }),
    { now: NOW },
  );
  assert.equal(gate.verdict, "hold");
  assert.equal(gate.admitted, false);
  assert.match(gate.reasons.join(" "), /who may apply is not quoted/u);
});

test("holds an actionable row with no open or rolling window", () => {
  const gate = gateGrantRow(
    row({ status: "unknown", deadline: "Check Current Cycle", close_date: null, is_rolling: false }),
    { now: NOW },
  );
  assert.equal(gate.verdict, "hold");
  assert.match(gate.reasons.join(" "), /no open or rolling window/u);
});

test("rejects closed dates, loans, nonprofit-only rows and teacher programs", () => {
  assert.equal(
    gateGrantRow(row({ close_date: "2026-12-01T00:00:00.000Z", deadline: "2026-12-01" }), { now: NOW }).verdict,
    "reject",
  );
  assert.equal(
    gateGrantRow(row({ title: "Business Revolving Loan Fund" }), { now: NOW }).verdict,
    "reject",
  );
  assert.equal(
    gateGrantRow(
      row({
        eligible_entity_types: ["nonprofit_501c3"],
        geographic_scope: {
          level: "state_specific",
          allowedStates: ["IA"],
          admission: { eligibilityQuote: "Eligible applicants are nonprofit organizations only." },
        },
      }),
      { now: NOW },
    ).verdict,
    "reject",
  );
  assert.equal(
    gateGrantRow(
      row({
        title: "STEM Teacher Externships Educator Application",
        geographic_scope: {
          level: "state_specific",
          allowedStates: ["IA"],
          admission: { eligibilityQuote: "Eligible applicants include Iowa for-profit businesses." },
        },
      }),
      { now: NOW },
    ).verdict,
    "reject",
  );
  const quoteOnly = gateGrantRow(
    row({
      eligible_entity_types: ["for_profit", "small_business"],
      geographic_scope: {
        level: "state_specific",
        allowedStates: ["IA"],
        admission: { eligibilityQuote: "The city must be the applicant." },
      },
    }),
    { now: NOW },
  );
  assert.equal(quoteOnly.verdict, "reject");
});

test("a directory lead needs a quote and a place, not a closing window", () => {
  const gate = gateGrantRow(
    row({
      directory_only: true,
      status: "unknown",
      deadline: "Check Current Cycle",
      close_date: null,
    }),
    { now: NOW },
  );
  assert.deepEqual(gate, { verdict: "admit", admitted: true, reasons: [] });
});

test("a row with no stated place is held", () => {
  const gate = gateGrantRow(
    row({
      eligible_states: [],
      states: [],
      geographic_scope: {
        level: "national",
        allowedStates: [],
        admission: {
          eligibilityQuote: "Eligible applicants include for-profit businesses in the Midwest.",
        },
      },
    }),
    { now: NOW },
  );
  assert.equal(gate.verdict, "hold");
  assert.match(gate.reasons.join(" "), /where the program applies is not stated/u);
});

test("hold state keeps first heldAt for the same reason, drops admitted rows, caps the list", () => {
  const first = mergeHeldState(null, {
    now: new Date("2026-12-20T00:00:00Z"),
    held: [{ id: "a", title: "A", reasons: ["no quote"], state: "IA", source: "state_portal_crawler" }],
  });
  assert.equal(first.held.length, 1);
  assert.equal(first.held[0].heldAt, "2026-12-20T00:00:00.000Z");

  const quiet = mergeHeldState(first, {
    now: new Date("2026-12-27T00:00:00Z"),
    held: [{ id: "a", title: "A", reasons: ["no quote"], state: "IA", source: "state_portal_crawler" }],
  });
  assert.equal(quiet.held[0].heldAt, "2026-12-20T00:00:00.000Z");

  const changed = mergeHeldState(quiet, {
    now: new Date("2026-12-27T00:00:00Z"),
    held: [{ id: "a", title: "A", reasons: ["no window"], state: "IA", source: "state_portal_crawler" }],
  });
  assert.equal(changed.held[0].heldAt, "2026-12-27T00:00:00.000Z");
  assert.deepEqual(changed.held[0].reasons, ["no window"]);

  const dropped = mergeHeldState(changed, { admittedIds: ["a"], now: NOW });
  assert.equal(dropped.held.length, 0);

  const capped = mergeHeldState(null, {
    now: NOW,
    max: 2,
    held: [
      { id: "b", reasons: ["x"] },
      { id: "a", reasons: ["x"] },
      { id: "c", reasons: ["x"] },
    ],
  });
  assert.equal(capped.held.length, 2);
});

test("hold file is not rewritten when the held list is unchanged", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hold-test-"));
  const filePath = path.join(dir, "hold.json");
  const entry = { id: "x", title: "X", reasons: ["no quote"], state: "MN", source: "state_portal_crawler" };
  writeHeldState([entry], { filePath, now: new Date("2026-12-20T00:00:00Z") });
  const first = fs.readFileSync(filePath, "utf8");
  writeHeldState([entry], { filePath, now: NOW });
  assert.equal(fs.readFileSync(filePath, "utf8"), first);
});
