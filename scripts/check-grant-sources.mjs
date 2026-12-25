#!/usr/bin/env node
/**
 * Daily source check.
 *
 * Every programme in the directory carries the funder's own link. Links rot,
 * pages move, and a page can start saying "closed". This script opens each
 * link, records what it found, and writes a report. This script never edits a
 * grant. The daily scripts/sync-grant-lifecycle.mjs job closes a row from clear
 * page evidence (a passed date, closed wording, or a 404 twice) and keeps the
 * rest here for review.
 *
 * Usage:
 *   node scripts/check-grant-sources.mjs            # every row
 *   node scripts/check-grant-sources.mjs --limit 6  # a quick run
 *   node scripts/check-grant-sources.mjs --state OH # one state
 */
import { inspect } from "./grant-review.mjs";
import { permanentClosureSignals } from "./grant-closure-signals.mjs";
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
  // A refusal (login wall, bot check or rate limit) is not evidence that the
  // page is gone. Mark it blocked so a person can confirm it in a browser.
  if ([401, 403, 406, 429, 451].includes(status)) return { verdict: "blocked" };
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
  const permanentClosedWords = permanentClosureSignals(text);
  const closed = [
    ...new Set([
      ...CLOSED_WORDS.filter((phrase) => text.includes(phrase)),
      ...permanentClosedWords,
    ]),
  ];
  const amount = row.awardCeiling
    ? String(row.awardCeiling).replace(/\B(?=(\d{3})+(?!\d))/g, ",")
    : "";
  const amountShown = amount ? text.includes(amount) : false;
  return {
    titleRatio: Number(titleRatio.toFixed(2)),
    closedWords: closed,
    permanentClosedWords,
    closedForGood: permanentClosedWords.length > 0,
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

/**
 * Request headers a normal browser sends when it opens a page. Many funder
 * sites refuse a non-browser user agent, so the checker and lifecycle read use
 * the same browser shape and still leave a refusal as a review item.
 */
export const BROWSER_HEADERS = {
  "user-agent":
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "accept-language": "en-US,en;q=0.9",
  "sec-ch-ua": '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
  "sec-ch-ua-mobile": "?0",
  "sec-ch-ua-platform": '"Linux"',
  "sec-fetch-dest": "document",
  "sec-fetch-mode": "navigate",
  "sec-fetch-site": "none",
  "sec-fetch-user": "?1",
  "upgrade-insecure-requests": "1",
};

export async function fetchSource(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: BROWSER_HEADERS,
    });
    const body = await response.text();
    return { status: response.status, finalUrl: response.url, bytes: body.length, body };
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  let rows = [...directory.programs];
  if (state) {
    rows = rows.filter((row) => (row.geographicScope?.allowedStates ?? []).includes(state));
  }
  rows = rows.sort((a, b) => String(a.sourceUrl).localeCompare(String(b.sourceUrl)));
  if (limit > 0) rows = rows.slice(0, limit);

  const checkedAt = new Date().toISOString();
  const today = checkedAt.slice(0, 10);
  const results = [];
  // Limit concurrent requests. Each worker takes one entire host at a time.
  const groups = new Map();
  for (const row of rows) {
    let host = "missing";
    try {
      host = new URL(row.sourceUrl).hostname;
    } catch {
      /* Report invalid sources below. */
    }
    if (!groups.has(host)) groups.set(host, []);
    groups.get(host).push(row);
  }
  const queue = [...groups.values()];
  async function worker() {
    while (queue.length) {
      const group = queue.shift();
      for (const row of group) {
        const started = Date.now();
        const result = await inspect(row, today, fetchSource, judgeRow);
        results.push({ ...result, ms: Date.now() - started });
        if (group.length > 1) await new Promise((done) => setTimeout(done, 400));
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  results.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const watchlist = JSON.parse(
    readFileSync(resolve(root, "src/data/grant-watchlist.json"), "utf8"),
  );
  const dueWatchlist = watchlist.programs.filter(
    (item) => item.recheckOn && item.recheckOn <= today,
  );
  const reviewQueue = results.filter((item) => item.reasons.length);
  const report = {
    checkedAt,
    reviewQueue,
    dueWatchlist,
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
  for (const item of report.reviewQueue) {
    console.log(`- ${item.reasons.join(", ")}: ${item.title} (${item.status}) ${item.sourceUrl}`);
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    const safe = (value) => String(value).replace(/[<>|\r\n]/g, " ");
    const lines = [
      "## Grant review queue",
      reviewQueue.length + " directory reviews and " + dueWatchlist.length + " watchlist reviews",
    ];
    for (const row of reviewQueue)
      lines.push(
        "- " +
          safe(row.title) +
          " — " +
          safe(row.state) +
          " — " +
          safe(row.reasons.join(", ")) +
          " — " +
          safe(
            row.attempts
              .map((a) => (a.status || "no response") + " " + (a.url || "missing URL"))
              .join(", "),
          ),
      );
    for (const row of dueWatchlist)
      lines.push(
        "- " + safe(row.title) + " — due " + safe(row.recheckOn) + " — " + safe(row.sourceUrl),
      );
    writeFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n", { flag: "a" });
  }
  if (results.length !== rows.length || new Set(results.map((row) => row.id)).size !== rows.length)
    throw Error("Incomplete or duplicate directory coverage");
  // A broken link is a task for a person, not a failed build.
  process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
