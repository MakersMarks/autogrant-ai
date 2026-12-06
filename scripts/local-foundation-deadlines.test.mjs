import assert from "node:assert/strict";
import test from "node:test";

import { deadlineFromLines } from "./sync-local-foundation-grants.mjs";

test("reads a dated application window that is split over two lines", () => {
  const lines = [
    "Commercial Grant Applications",
    "THE CRA IS ACCEPTING GRANT APPLICATIONS",
    "from Oct. 1, 2026 - May 28, 2027",
    "Apply at the CRA office.",
  ];
  assert.equal(deadlineFromLines(lines), "2027-05-28");
});

test("reads a closing date stated as a drop-off deadline", () => {
  const lines = [
    "Applications and supporting documentation can be dropped off at the city building by 4pm on January 29, 2027.",
  ];
  assert.equal(deadlineFromLines(lines), "2027-01-29");
});

test("never joins two sentences to find a date", () => {
  const lines = [
    "Applications close on December 1, 2026.",
    "The office is open March 4, 2027.",
  ];
  assert.equal(deadlineFromLines(lines), "2026-12-01");
});

test("returns nothing when the page states no closing date", () => {
  const lines = ["Awards of up to $10,000 for eligible storefront businesses."];
  assert.equal(deadlineFromLines(lines), null);
});
