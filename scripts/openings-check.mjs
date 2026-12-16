#!/usr/bin/env node
/**
 * The monthly opening check.
 *
 * Reads the checked directory and lists every programme that states an opening
 * day in the next two months. Each row shows the date it was last read against
 * the funder's page. A row read more than a month ago is printed as DUE, so the
 * check that keeps the calendar honest happens once a month, not by memory.
 *
 * Usage: node scripts/openings-check.mjs [--days 60]
 * Exit code is always 0; this is a report, not a gate.
 */

import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const daysIndex = args.indexOf("--days");
const DAYS = daysIndex >= 0 ? Number(args[daysIndex + 1]) : 60;
const RECHECK_DAYS = 31;

const file = JSON.parse(
  readFileSync(new URL("../src/data/grant-directory.json", import.meta.url), "utf8"),
);

function isoToday() {
  return new Date().toISOString().slice(0, 10);
}

function daysUntil(date, now = isoToday()) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(date)) return null;
  const [y, m, d] = date.split("-").map(Number);
  const [ty, tm, td] = now.split("-").map(Number);
  const due = Date.UTC(y, m - 1, d);
  const today = Date.UTC(ty, tm - 1, td);
  return Math.round((due - today) / 86_400_000);
}

const today = isoToday();
const rows = [];
for (const program of file.programs ?? []) {
  const openDate = String(program.openDate ?? "").trim();
  if (openDate.startsWith("Opens")) {
    console.log(`WORDING  ${program.id}: openDate is wording, not a date: ${openDate}`);
    continue;
  }
  const ahead = daysUntil(openDate);
  if (ahead === null || ahead < 0 || ahead > DAYS) continue;
  if (program.status === "closed") continue;
  rows.push({ program, ahead });
}

rows.sort((a, b) => a.ahead - b.ahead || a.program.title.localeCompare(b.program.title));

if (!rows.length) {
  console.log(`No checked programme opens in the next ${DAYS} days.`);
} else {
  console.log(
    `${rows.length} checked programme${rows.length === 1 ? "" : "s"} open in the next ${DAYS} days:`,
  );
}

let due = 0;
let undated = 0;
for (const { program, ahead } of rows) {
  const checkedOn = String(program.checkedOn ?? "").trim();
  const age = checkedOn ? -daysUntil(checkedOn, today) : null;
  const stale = age !== null && age > RECHECK_DAYS;
  if (stale) due += 1;
  if (!checkedOn) undated += 1;
  const window = [program.openDate, program.closeDate].filter(Boolean).join(" to ");
  console.log(
    `${stale ? "DUE " : "ok  "} ${program.openDate} (${ahead}d)  ${program.id}  checked ${checkedOn || "unknown"}${age !== null ? ` (${age}d ago)` : ""}  ${window}  ${program.title}`,
  );
}

if (due > 0) {
  console.log(
    `\n${due} opening row${due === 1 ? " was" : "s were"} last read more than ${RECHECK_DAYS} days ago. Read the funder page again and update checkedOn.`,
  );
} else if (rows.length) {
  console.log(`\nEvery opening row was read within the last ${RECHECK_DAYS} days.`);
}
if (undated > 0)
  console.log(`${undated} opening row${undated === 1 ? " has" : "s have"} no checkedOn date.`);
