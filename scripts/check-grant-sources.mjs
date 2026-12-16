#!/usr/bin/env node
/**
 * Weekly source check.
 *
 * Every programme in the directory carries the funder's own link. Links rot,
 * pages move, and a page can start saying "closed". This script opens each
 * link, records what it found, and writes a report. It never edits a grant:
 * a person reads the report and fixes the row.
 *
 * Usage:
 *   node scripts/check-grant-sources.mjs            # every row
 *   node scripts/check-grant-sources.mjs --limit 6  # a quick run
 *   node scripts/check-grant-sources.mjs --state OH # one state
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

const args = process.argv.slice(2);
const argValue = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
const limit = Number(argValue("--limit") ?? 0);
const state = argValue("--state");

const root = resolve(import.meta.dirname, "..");
const directory = JSON.parse(readFileSync(resolve(root, "src/data/grant-directory.json"), "utf8"));

const CLOSED_WORDS = [
  "no longer accepting",
  "applications are closed",
  "applications are now closed",
  "applications have closed",
  "grant closed",
  "program closed",
  "funding exhausted",
  "fully subscribed",
];
const STOP_WORDS = new Set([
  "grant",
  "program",
  "programme",
  "fund",
  "funding",
  "the",
  "and",
  "for",
]);

const words = (value) =>
  String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((word) => word.length > 4 && !STOP_WORDS.has(word));

const visibleText = (html) =>
  html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/\s+/g, " ")
    .toLowerCase();

export function judgeRow(row, html, status = 200) {
  // A branded error page can contain the funder's entire name.
  // Rate limits and access refusals call for review, not automatic removal.
  if (status === 404 || status === 410) return { verdict: "moved" };
  if (status < 200 || status >= 300) return { verdict: "unreachable" };
  const text = visibleText(html);
  // A JavaScript shell provides no evidence that a program moved or closed.
  if (!text.trim() || text.includes("you need to enable javascript to run this app")) {
    return { verdict: "check", reason: "No readable program content" };
  }
  const wanted = [...new Set(words(row.title))];
  if (!wanted.length) return { verdict: "check", reason: "No distinctive title words" };
  const found = wanted.filter((word) => text.includes(word));
  const titleRatio = found.length / wanted.length;
  const closed = CLOSED_WORDS.filter((phrase) => text.includes(phrase));
  const amount = row.awardCeiling
    ? String(row.awardCeiling).replace(/\B(?=(\d{3})+(?!\d))/g, ",")
    : "";
  const amountShown = amount ? text.includes(amount) : false;
  return {
    titleRatio: Number(titleRatio.toFixed(2)),
    closedWords: closed,
    amountShown,
    verdict:
      titleRatio >= 0.6 && closed.length === 0
        ? "ok"
        : closed.length > 0
          ? "says-closed"
          : titleRatio >= 0.3
            ? "check"
            : "moved",
  };
}

export async function fetchSource(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "user-agent":
          "AutoGrant-SourceCheck/1.0 (+https://makersmarks-autogrant-ai.jeremiahdaniels95.workers.dev/trust)",
        accept: "text/html,application/xhtml+xml",
      },
    });
    const body = await response.text();
    return { status: response.status, finalUrl: response.url, bytes: body.length, body };
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  let rows = directory.programs.filter((row) => typeof row.sourceUrl === "string");
  if (state) {
    rows = rows.filter((row) => (row.geographicScope?.allowedStates ?? []).includes(state));
  }
  rows = rows.sort((a, b) => String(a.sourceUrl).localeCompare(String(b.sourceUrl)));
  if (limit > 0) rows = rows.slice(0, limit);

  const results = [];
  for (const row of rows) {
    const started = Date.now();
    try {
      const page = await fetchSource(row.sourceUrl);
      const judged = judgeRow(row, page.body, page.status);
      results.push({
        id: row.id,
        title: row.title,
        sourceUrl: row.sourceUrl,
        status: page.status,
        finalUrl: page.finalUrl,
        ms: Date.now() - started,
        ...judged,
      });
    } catch (error) {
      results.push({
        id: row.id,
        title: row.title,
        sourceUrl: row.sourceUrl,
        status: 0,
        error: error instanceof Error ? error.message : String(error),
        verdict: "unreachable",
      });
      await new Promise((done) => setTimeout(done, 400));
    }
  }

  const report = {
    checkedAt: new Date().toISOString(),
    directoryUpdatedAt: directory.updatedAt,
    rowsChecked: results.length,
    directoryRows: directory.programs.length,
    counts: results.reduce((totals, item) => {
      totals[item.verdict] = (totals[item.verdict] ?? 0) + 1;
      return totals;
    }, {}),
    problems: results.filter((item) => item.verdict !== "ok"),
    results,
  };

  const out = resolve(root, "reports/grant-source-check.json");
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  console.log(
    `checked ${report.rowsChecked} of ${report.directoryRows} rows: ` +
      Object.entries(report.counts)
        .map(([verdict, count]) => `${count} ${verdict}`)
        .join(", "),
  );
  console.log(`report: reports/grant-source-check.json`);
  for (const item of report.problems.slice(0, 25)) {
    console.log(`- ${item.verdict}: ${item.title} (${item.status}) ${item.sourceUrl}`);
  }
  // A broken link is a task for a person, not a failed build.
  process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
