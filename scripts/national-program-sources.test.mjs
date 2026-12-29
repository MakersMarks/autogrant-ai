import assert from "node:assert/strict";
import test from "node:test";

import {
  NATIONAL_PROGRAM_SOURCES,
  duplicateNationalSourceProblems,
} from "./national-program-sources.mjs";
import { buildNationalRow } from "./sync-national-programs.mjs";

test("national program registry entries are unique, https and cite evidence", () => {
  assert.ok(NATIONAL_PROGRAM_SOURCES.length >= 2);
  assert.deepEqual(duplicateNationalSourceProblems(), []);
  for (const source of NATIONAL_PROGRAM_SOURCES) {
    assert.match(source.id, /^[a-z0-9-]+$/u, `${source.id} is a slug`);
    assert.match(source.pageUrl, /^https:\/\//u, `${source.id} has an https rules page`);
    assert.match(source.applyUrl, /^https:\/\//u, `${source.id} has an https application page`);
    assert.ok(source.evidence.length > 0, `${source.id} has evidence phrases`);
    assert.ok(source.quoteNeedle.length > 8, `${source.id} has an eligibility quote needle`);
    assert.ok(source.geography?.basis, `${source.id} states geography basis`);
    assert.ok(source.strictDemographic === false || source.demographicSetAsides.length > 0);
  }
});

test("a rolling national program builds an open rolling row from its rules page", () => {
  const source = NATIONAL_PROGRAM_SOURCES.find((item) => item.id === "ambergrant-women-business");
  assert.ok(source, "Amber Grant is in the registry");
  const html = [
    "<html><body><h1>Amber Grant Rules</h1>",
    "<p>Open to women (18 years or older) whose business is at least 50% women-owned and based in the United States or Canada.</p>",
    "<p>Each monthly grant runs from the 1st day of the calendar month until 11:59 PM Eastern Time on the last day of the same month.</p>",
    "<p>Each month, three (3) $15,000 Amber Grants will be awarded. Applicants must complete the official online application, and the review team reads every application before finalists are chosen each month.</p>",
    "<p>The rules page also lists the application questions and the scoring criteria so every applicant knows how the review works and what the judges look for.</p>",
    "</body></html>",
  ].join("\n");
  const built = buildNationalRow({ source, html, now: new Date("2026-12-27T12:00:00Z") });
  assert.ok(built.row, built.skip);
  assert.equal(built.row.is_rolling, true);
  assert.equal(built.row.close_date, null);
  assert.equal(built.row.deadline, "Rolling");
  assert.equal(built.row.status, "open");
  assert.equal(built.row.directory_only, false);
  assert.equal(built.row.award_ceiling, 15000);
});

test("the registry rejects duplicate ids and missing fields", () => {
  const problems = duplicateNationalSourceProblems([
    { id: "same", title: "A", funder: "F", pageUrl: "http://a.test", applyUrl: "https://a.test/apply", quoteNeedle: "for-profit business", summary: "Summary", evidence: ["x"] },
    { id: "same", title: "B", funder: "F", pageUrl: "http://a.test", applyUrl: "https://a.test/apply", quoteNeedle: "for-profit business", summary: "Summary", evidence: ["x"] },
  ]);
  assert.ok(problems.some((problem) => /duplicate id/u.test(problem)));
  assert.ok(problems.some((problem) => /not https/u.test(problem)));
});
