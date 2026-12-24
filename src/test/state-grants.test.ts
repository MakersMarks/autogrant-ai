import { describe, expect, it } from "vitest";
import { directoryPrograms } from "@/lib/grants/directory";
import { isFreeToEnter } from "@/lib/grants/feed-policy";
// The checker is a plain node script, so it carries no type declarations.
// @ts-expect-error -- untyped .mjs module
import { judgeRow } from "../../scripts/check-grant-sources.mjs";

const stateRows = directoryPrograms.filter(
  (row) => row.geographicScope?.level === "state_specific",
);

const added = [
  "oh-jobsohio-small-business-grant",
  "oh-bwc-safety-intervention-grant",
  "mi-miwish-grant",
  "mi-mistep",
  "mi-small-manufacturers-retooling",
  "mn-promise-act-grant",
  "wi-sbir-sttr-assistance-micro-grant",
  "ca-step-export-voucher",
  "ca-cusp-direct-relief",
  "or-meta-tariff-grant",
  "or-sbir-sttr-application-support",
  "wa-step-export-voucher",
  "ok-step-fund",
  "ok-stem-intern-partnership",
  "la-sbet-training-grant",
  "ny-global-ny-fund-grant",
  "ny-global-ny-step",
  "ny-grown-certified-rd-grant",
  "nj-catalyst-rd-voucher",
  "pa-small-business-advantage-grant",
  "pa-wednetpa",
  "pa-creative-entrepreneur-accelerator",
  "pa-farm-vitality-planning-grant",
  "ne-sbir-sttr-phase-0",
];

describe("state directory", () => {
  it("holds the first verified state batch", () => {
    const ids = new Set(directoryPrograms.map((row) => row.id));
    for (const id of added) expect(ids.has(id), id).toBe(true);
  });

  it("keeps every state row free, linked, dated and fenced to its state", () => {
    for (const row of stateRows) {
      expect(row.isFreeToApply, row.id).toBe(true);
      expect(isFreeToEnter(row), row.id).toBe(true);
      expect(row.sourceUrl, row.id).toMatch(/^https:\/\//);
      expect(row.checkedOn, row.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(row.geographicScope?.allowedStates?.length, row.id).toBe(1);
    }
    // The first state batch stays inside the $500 to $50,000 band the founder asked for.
    for (const id of added) {
      const row = directoryPrograms.find((program) => program.id === id)!;
      expect(row.awardCeiling, id).toBeGreaterThanOrEqual(500);
      expect(row.awardCeiling, id).toBeLessThanOrEqual(50000);
    }
  });

  it("covers a state's own money with a plain eligibility line", () => {
    for (const id of added) {
      const row = directoryPrograms.find((program) => program.id === id)!;
      expect(row.funderType, id).toBe("government");
      expect(row.eligibilityLine.length, id).toBeGreaterThan(10);
      expect(row.summaryText.length, id).toBeGreaterThan(60);
    }
  });
});

describe("weekly source check", () => {
  it("passes a page that still names the programme", () => {
    const row = { title: "JobsOhio Small Business Grant", awardCeiling: 50000 };
    const verdict = judgeRow(row, "<h1>JobsOhio Small Business Grant</h1> up to 50,000");
    expect(verdict.verdict).toBe("ok");
    expect(verdict.amountShown).toBe(true);
  });

  it("flags a page that says the grant is closed", () => {
    const row = { title: "JobsOhio Small Business Grant", awardCeiling: 50000 };
    const verdict = judgeRow(
      row,
      "JobsOhio Small Business Grant. Applications are closed for 2026.",
    );
    expect(verdict.verdict).toBe("says-closed");
    expect(verdict.closedWords).toContain("applications are closed");
  });

  it("flags a page that no longer carries the programme", () => {
    const row = { title: "PROMISE Act Grant", awardCeiling: 50000 };
    expect(judgeRow(row, "Page not found").verdict).toBe("moved");
  });
});

it("does not pass a branded error page or assume an access refusal means closed", () => {
  const row = { title: "JobsOhio Small Business Grant", awardCeiling: 50000 };
  expect(judgeRow(row, row.title, 404).verdict).toBe("moved");
  expect(judgeRow(row, row.title, 403).verdict).toBe("blocked");
  expect(judgeRow(row, row.title, 429).verdict).toBe("blocked");
  expect(judgeRow(row, row.title, 503).verdict).toBe("unreachable");
});
