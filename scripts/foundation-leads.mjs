#!/usr/bin/env node
/**
 * Foundation scan (IRS Form 990-PF).
 *
 * 990-PF tells us what a private foundation paid out last year: who got the
 * money, for what, and how much. It does not tell us when a programme opens,
 * who may apply, or whether the foundation takes applications at all. The form
 * does say, on Part XV line 2, when a foundation gives only to preselected
 * organisations.
 *
 * This script counts what the data can and cannot support, so the directory is
 * never filled with rows that look like grants but are closed doors.
 *
 * Usage:
 *   node scripts/foundation-leads.mjs --from-dir /tmp/pf
 *   node scripts/foundation-leads.mjs --zip https://apps.irs.gov/.../2026_TEOS_XML_01A.zip
 */
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve, join, dirname } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";

const args = process.argv.slice(2);
const argValue = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};

const CHARITY_STATUS = /501|charity|exempt|public|pc\b|pf\b|gov|so\b|church|school|university/i;
const BUSINESS_NAME = /\b(llc|l\.l\.c|inc|corp|corporation|company|co\.|lp|llp|pllc|dba)\b/i;
const stop = new Set(["the", "and", "for", "inc", "llc", "corp", "company"]);

const words = (value) =>
  String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((word) => word.length > 3 && !stop.has(word));

const tag = (block, name) => {
  const match = block.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return match ? match[1].trim() : "";
};

const median = (values) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
};

function sourceDir() {
  const given = argValue("--from-dir");
  if (given) return resolve(given);
  const url = argValue("--zip");
  if (!url) throw new Error("Pass --from-dir <folder of XML> or --zip <URL>");
  const work = mkdtempSync(join(tmpdir(), "irs990pf-"));
  const zip = join(work, "batch.zip");
  console.log(`downloading ${url}`);
  execFileSync("curl", ["-sSL", "--max-time", "600", "-o", zip, url]);
  execFileSync("unzip", ["-o", "-q", zip, "-d", work]);
  console.log(`unzipped into ${work}`);
  return work;
}

/**
 * Read the grants-paid block of one 990-PF return. Kept separate so a test can
 * feed it a small synthetic return without a download.
 */
export function readGrants(xml) {
  const blocks = [
    ...xml.matchAll(/<GrantOrContributionPdDurYrGrp>([\s\S]*?)<\/GrantOrContributionPdDurYrGrp>/g),
  ];
  const rows = [];
  for (const [, block] of blocks) {
    const amount = Number(tag(block, "Amt")) || 0;
    if (!amount) continue;
    const status = tag(block, "RecipientFoundationStatusTxt");
    const recipient = tag(block, "BusinessNameLine1Txt") || tag(block, "RecipientPersonNm");
    rows.push({
      recipient,
      amount,
      status,
      purpose: tag(block, "GrantOrContributionPurposeTxt"),
      looksLikeBusiness:
        Boolean(recipient) &&
        BUSINESS_NAME.test(recipient) &&
        (!status || !CHARITY_STATUS.test(status)),
    });
  }
  return rows;
}

function scan(dir) {
  const files = readdirSync(dir).filter((name) => name.endsWith(".xml"));
  const foundations = [];
  let filings = 0;
  let grants = 0;
  let paid = 0;
  let preselectedOnly = 0;

  for (const file of files) {
    let xml;
    try {
      xml = readFileSync(join(dir, file), "utf8");
    } catch {
      continue;
    }
    if (!xml.includes("<ReturnTypeCd>990PF</ReturnTypeCd>")) continue;
    filings += 1;

    const filer = xml.slice(xml.indexOf("<Filer>"), xml.indexOf("</Filer>"));
    const name = tag(filer, "BusinessNameLine1Txt");
    const state = tag(filer, "StateAbbreviationCd");
    const ein = tag(filer, "EIN");
    const preselected = xml.includes("<OnlyContriToPreselectedInd>");

    const rows = readGrants(xml);
    const amounts = rows.map((row) => row.amount);
    const businessRows = rows
      .filter((row) => row.looksLikeBusiness)
      .map((row) => ({
        recipient: row.recipient.replace(/&amp;/g, "&"),
        amount: row.amount,
        purpose: row.purpose,
      }));
    for (const amount of amounts) paid += amount;
    grants += amounts.length;
    if (!amounts.length) continue;
    if (preselected) preselectedOnly += 1;

    const purposes = [...new Set(businessRows.map((row) => row.purpose).filter(Boolean))].slice(
      0,
      4,
    );
    foundations.push({
      ein,
      name: name.replace(/&amp;/g, "&"),
      state,
      preselectedOnly: preselected,
      grantCount: amounts.length,
      medianGrant: median(amounts),
      totalPaid: amounts.reduce((sum, value) => sum + value, 0),
      businessGrantCount: businessRows.length,
      businessMedian: median(businessRows.map((row) => row.amount)),
      businessExamples: businessRows.slice(0, 3),
      purposes,
      keywords: words(`${name} ${purposes.join(" ")}`),
    });
  }

  const candidates = foundations
    .filter(
      (row) =>
        !row.preselectedOnly &&
        row.businessGrantCount > 0 &&
        row.businessMedian >= 500 &&
        row.businessMedian <= 50000,
    )
    .sort((a, b) => b.businessGrantCount - a.businessGrantCount || a.ein.localeCompare(b.ein))
    .slice(0, 200);

  return {
    checkedAt: new Date().toISOString(),
    source: argValue("--from-dir") ?? argValue("--zip") ?? "",
    filings,
    grants,
    paid,
    medianGrant: median(
      foundations.flatMap((row) => new Array(row.grantCount).fill(row.medianGrant)),
    ),
    preselectedOnly,
    openToApplications: foundations.length - preselectedOnly,
    foundationsWithBusinessGrants: foundations.filter((row) => row.businessGrantCount > 0).length,
    candidates,
  };
}

function main() {
  const report = scan(sourceDir());
  const out = resolve(import.meta.dirname, "../reports/foundation-scan.json");
  if (!existsSync(dirname(out))) mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);

  console.log(`990-PF filings: ${report.filings}`);
  console.log(`grants listed: ${report.grants} worth $${report.paid.toLocaleString("en-US")}`);
  console.log(`foundations that give only to preselected groups: ${report.preselectedOnly}`);
  console.log(
    `foundations with at least one business-looking recipient: ${report.foundationsWithBusinessGrants}`,
  );
  console.log(`candidate funders in the $500 to $50,000 band: ${report.candidates.length}`);
  for (const row of report.candidates.slice(0, 10)) {
    console.log(
      `- ${row.name} (${row.state}) ${row.businessGrantCount} to businesses, median $${row.businessMedian}`,
    );
  }
  console.log("report: reports/foundation-scan.json");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
