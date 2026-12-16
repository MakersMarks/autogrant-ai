// Reads the recheck dates on the grant watchlist and names what is due.
// A person still reads each page before a row returns to the directory.
// Run: node scripts/watchlist-recheck.mjs [--all] [--scan]
// --scan also reads each due page's raw HTML for money and window words.
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const file = JSON.parse(readFileSync("src/data/grant-watchlist.json", "utf8"));
const today = new Date().toISOString().slice(0, 10);
const day = (date) =>
  Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);

const rows = file.programs.filter((entry) => entry.recheckOn);
const due = rows.filter((entry) => day(entry.recheckOn) <= 0);
const showAll = process.argv.includes("--all");

console.log(`Watchlist recheck for ${today}: ${due.length} of ${rows.length} due.`);

if (due.length === 0) {
  const next = [...rows].sort((a, b) => a.recheckOn.localeCompare(b.recheckOn))[0];
  if (next) console.log(`Next: ${next.id} on ${next.recheckOn} (${day(next.recheckOn)} days).`);
}

for (const entry of showAll ? rows : due) {
  const wait = day(entry.recheckOn);
  console.log(`\n${entry.id} — ${entry.funderName}`);
  console.log(
    `  recheck ${entry.recheckOn} (${wait <= 0 ? `${-wait} days late` : `in ${wait} days`})`,
  );
  console.log(`  page ${entry.sourceUrl}`);
  console.log(`  last read ${entry.checkedOn}: ${entry.reason}`);
}

if (due.length > 0) {
  console.log(
    "\nFor each row: read the page. If it states an amount, who may apply and an open window, move the row to src/data/grant-directory.json with a new checkedOn date. If not, set a new recheckOn.",
  );
}

if (process.argv.includes("--scan") && due.length > 0) {
  console.log("\nReading the raw HTML of each due page ...");
  spawnSync(
    process.execPath,
    ["scripts/scan-source-raw.mjs", ...due.map((entry) => entry.sourceUrl)],
    { stdio: "inherit" },
  );
}
