#!/usr/bin/env node
// Measures the CPU cost of parsing the live homepage with the site audit parser.
// Each background audit tick checks one page inside the Workers Free 10 ms CPU
// limit, so the HTML parse must stay well below that limit.
//
//   npm run check:audit-parse
//   npm run check:audit-parse -- --url https://makersmarks-autogrant-ai.jeremiahdaniels95.workers.dev/ --runs 100
//   npm run check:audit-parse -- --budget-ms 1.5
//
// Exit codes: 0 within budget, 1 over budget, 2 the check could not run.
// This script imports the TypeScript parser directly and needs Node 22.18+.
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

const DEFAULT_URL = "https://makersmarks-autogrant-ai.jeremiahdaniels95.workers.dev/";
const DEFAULT_RUNS = 100;
const DEFAULT_BUDGET_MS = 1.5;
const WARMUP_RUNS = 10;
const WORKER_CPU_LIMIT_MS = 10;

function usage() {
  console.log(`Usage: npm run check:audit-parse [-- options]

Fetches the homepage, parses it with the site audit HTML parser, and reports
the CPU time per parse. Fails when the median CPU time is over the budget.

  --url <url>        Page to check. Default: ${DEFAULT_URL}
  --runs <n>         Measured parses after warmup. Default: ${DEFAULT_RUNS}
  --budget-ms <ms>   Maximum median CPU time. Default: ${DEFAULT_BUDGET_MS}
  --help, -h         Show this help.

Exit codes: 0 within budget, 1 over budget, 2 the check could not run.`);
}

function parseArgs(argv) {
  const options = {
    url: DEFAULT_URL,
    runs: DEFAULT_RUNS,
    budgetMs: DEFAULT_BUDGET_MS,
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--help" || argument === "-h") {
      options.help = true;
    } else if (argument === "--url") {
      options.url = argv[index + 1] ?? "";
      index += 1;
    } else if (argument.startsWith("--url=")) {
      options.url = argument.slice("--url=".length);
    } else if (argument === "--runs") {
      options.runs = Number(argv[index + 1]);
      index += 1;
    } else if (argument.startsWith("--runs=")) {
      options.runs = Number(argument.slice("--runs=".length));
    } else if (argument === "--budget-ms") {
      options.budgetMs = Number(argv[index + 1]);
      index += 1;
    } else if (argument.startsWith("--budget-ms=")) {
      options.budgetMs = Number(argument.slice("--budget-ms=".length));
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }
  if (options.help) return options;
  const parsed = new URL(options.url);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("--url must start with http:// or https://");
  }
  options.url = parsed.href;
  if (!Number.isInteger(options.runs) || options.runs < 5 || options.runs > 2000) {
    throw new Error("--runs must be a whole number between 5 and 2000");
  }
  if (!Number.isFinite(options.budgetMs) || options.budgetMs <= 0) {
    throw new Error("--budget-ms must be a positive number");
  }
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    usage();
    return 0;
  }

  const { parseHtmlDocument, SITE_AUDIT_MAX_HTML_CHARS, SITE_AUDIT_USER_AGENT } = await import(
    pathToFileURL(fileURLToPath(new URL("../src/lib/site-audit/site-audit.ts", import.meta.url)))
      .href
  );

  let response;
  try {
    response = await fetch(options.url, {
      headers: {
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        "User-Agent": SITE_AUDIT_USER_AGENT,
      },
      redirect: "follow",
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    console.error(`Could not reach ${options.url}: ${error.message}`);
    return 2;
  }
  if (!response.ok) {
    console.error(`${options.url} answered HTTP ${response.status}.`);
    return 2;
  }
  const html = (await response.text()).slice(0, SITE_AUDIT_MAX_HTML_CHARS);
  const pageUrl = response.url || options.url;

  let doc = null;
  for (let run = 0; run < WARMUP_RUNS; run += 1) {
    doc = parseHtmlDocument(html, pageUrl);
  }
  const timings = [];
  for (let run = 0; run < options.runs; run += 1) {
    const before = process.cpuUsage();
    doc = parseHtmlDocument(html, pageUrl);
    const diff = process.cpuUsage(before);
    timings.push((diff.user + diff.system) / 1000);
  }
  timings.sort((left, right) => left - right);
  const median = timings[Math.floor(timings.length / 2)];
  const mean = timings.reduce((sum, value) => sum + value, 0) / timings.length;
  const p95 = timings[Math.min(timings.length - 1, Math.ceil(timings.length * 0.95) - 1)];
  const max = timings[timings.length - 1];

  console.log("");
  console.log("Site audit homepage parse check");
  console.log(`  page    ${pageUrl}`);
  console.log(
    `  html    ${html.length.toLocaleString("en-US")} chars, ${doc.wordCount} body words, ${doc.links.length} links`,
  );
  console.log(`  runs    ${options.runs} measured parses`);
  console.log(
    `  CPU     median ${median.toFixed(2)} ms, mean ${mean.toFixed(2)} ms, p95 ${p95.toFixed(2)} ms, max ${max.toFixed(2)} ms`,
  );
  console.log(
    `  budget  median <= ${options.budgetMs.toFixed(2)} ms (Workers Free tick limit: ${WORKER_CPU_LIMIT_MS} ms)`,
  );
  console.log("");
  if (median > options.budgetMs) {
    console.error(
      `Over budget: median parse cost is ${median.toFixed(2)} ms, limit is ${options.budgetMs.toFixed(2)} ms.`,
    );
    return 1;
  }
  console.log(`Within budget: ${median.toFixed(2)} ms median parse cost.`);
  return 0;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    console.error(`Could not check the homepage parse cost: ${error.message}`);
    process.exitCode = 2;
  });
