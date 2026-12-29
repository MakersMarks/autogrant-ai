#!/usr/bin/env node
/**
 * Weekly grant import notice.
 *
 * The weekly workflow imports verified national programs and runs full web
 * discovery. This script reads the live site_grants table, compares its ids
 * with the ids saved by the last notice, and writes a short notice that lists
 * the rows added since then. It posts that notice as a GitHub issue and, when
 * RESEND_API_KEY is set, emails the owner too.
 *
 * Files written:
 *   .github/grant-weekly-notice.md      the notice in Markdown
 *   .github/grant-weekly-notice-state.json  seen row ids and the notice date
 *
 * Flags: --dry-run prints the notice and writes nothing;
 *        --no-issue, --no-email skip those delivery paths.
 */
import fs from "node:fs";
import path from "node:path";

const NOTICE_PATH = path.resolve(process.cwd(), ".github/grant-weekly-notice.md");
const STATE_PATH = path.resolve(process.cwd(), ".github/grant-weekly-notice-state.json");
const HOLD_PATH = path.resolve(process.cwd(), ".github/grant-admission-hold.json");
const TARGETS_PATH = path.resolve(process.cwd(), ".github/grant-targets.json");
const NATIONAL_REPORT_PATH = path.resolve(process.cwd(), "reports/national-program-sync.json");
const ISSUE_LABEL = "grant-weekly-notice";
const PAGE_SIZE = 1000;
const MAX_LISTED = 50;

const COLUMNS = [
  "id",
  "title",
  "funder_name",
  "source_system",
  "status",
  "close_date",
  "deadline",
  "is_rolling",
  "directory_only",
  "award_floor",
  "award_ceiling",
  "states",
  "portal_url",
  "direct_apply_url",
  "created_at",
  "last_synced_at",
].join(",");

function readJson(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function clean(value, max = 160) {
  return String(value ?? "")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, max);
}

function linkText(value) {
  return clean(value, 120).replace(/[\\[\]]/gu, "\\$&");
}

function safeUrl(value) {
  const raw = clean(value, 500);
  return /^https?:\/\/\S+$/iu.test(raw) ? raw : "";
}

function money(value) {
  return `$${Number(value).toLocaleString("en-US")}`;
}

function amountLabel(row) {
  const max = Number(row?.award_ceiling ?? 0);
  const floor = Number(row?.award_floor ?? 0);
  if (!(max > 0)) return "amount not stated";
  if (floor > 0 && floor !== max) return `${money(floor)} to ${money(max)}`;
  if (floor === max) return money(max);
  return `up to ${money(max)}`;
}

function closeLabel(row) {
  if (row?.is_rolling === true) return "rolling";
  const close = clean(row?.close_date ?? "", 10);
  if (/^\d{4}-\d{2}-\d{2}$/u.test(close)) return `closes ${close}`;
  const deadline = clean(row?.deadline, 40);
  return deadline || "no closing date";
}

function gapLabel(targets) {
  const gaps = Array.isArray(targets?.gaps) ? targets.gaps : [];
  const stateGaps = gaps.filter((gap) => gap?.area === "state" && Number(gap.need) > 0);
  if (stateGaps.length > 0) {
    return stateGaps.map((gap) => `${gap.state} ${gap.need}`).join(", ");
  }
  const unmet = (Array.isArray(targets?.states) ? targets.states : []).filter(
    (state) => state?.met === false && Number(state.gap) > 0,
  );
  return unmet.map((state) => `${state.state} ${state.gap}`).join(", ") || "none";
}

function noticeRow(row) {
  const url = safeUrl(row.portal_url) || safeUrl(row.direct_apply_url);
  const title = linkText(row.title || row.id);
  const label = url ? `[${title}](${url})` : title;
  const funder = clean(row.funder_name, 100) || "Funder not stated";
  const source = clean(row.source_system, 60) || "unknown source";
  const directory = row.directory_only === true ? " · directory listing" : "";
  return `- ${label} — ${funder} · ${closeLabel(row)} · ${amountLabel(row)} · \`${source}\`${directory}`;
}

/**
 * Build the notice and the next state from live rows. Pure, so the new-row
 * comparison and wording can be tested without a database.
 */
export function buildWeeklyNotice({
  rows = [],
  previousSeenIds = null,
  now = new Date(),
  hold = null,
  targets = null,
  nationalReport = null,
} = {}) {
  const nowIso = now.toISOString();
  const day = nowIso.slice(0, 10);
  const firstNotice = !Array.isArray(previousSeenIds);
  const seen = new Set(firstNotice ? [] : previousSeenIds.map(String));
  const baselineStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const newRows = (Array.isArray(rows) ? rows : []).filter((row) => {
    if (!row?.id) return false;
    if (!firstNotice) return !seen.has(String(row.id));
    return typeof row.created_at === "string" && row.created_at >= baselineStart;
  });
  newRows.sort((left, right) => {
    const closed = Number(left.status === "closed") - Number(right.status === "closed");
    if (closed !== 0) return closed;
    return String(left.title ?? "").localeCompare(String(right.title ?? ""), "en");
  });
  const total = rows.length;
  const open = rows.filter((row) => row.status === "open").length;
  const heldCount = Array.isArray(hold?.held) ? hold.held.length : 0;
  const lines = [
    `# Grant weekly import notice — ${day}`,
    "",
    "The weekly job imports grants into the database and writes this notice. The daily job continues to update state, local and federal rows.",
    "",
    `- Live rows checked: ${total.toLocaleString("en-US")}`,
    `- Rows added since the last notice: ${newRows.length}`,
    `- Rows marked open: ${open.toLocaleString("en-US")}`,
    `- Held candidates: ${heldCount}`,
    `- State coverage gaps: ${gapLabel(targets)}`,
  ];
  if (nationalReport && typeof nationalReport === "object") {
    const failed = Array.isArray(nationalReport.failed) ? nationalReport.failed.length : 0;
    lines.push(
      `- National program check: ${Number(nationalReport.checked ?? 0)} checked, ${Number(nationalReport.upserted ?? 0)} imported, ${failed} failed`,
    );
  }
  lines.push("");
  if (newRows.length === 0) {
    lines.push(
      firstNotice
        ? "No grant rows were created in the last 7 days. This first notice sets the comparison point for next week."
        : "No new grant rows were added since the last notice.",
    );
    lines.push("");
  } else {
    lines.push(`## New grants (${newRows.length})`);
    lines.push("");
    if (firstNotice) {
      lines.push("This first notice lists rows created in the last 7 days.");
      lines.push("");
    }
    for (const row of newRows.slice(0, MAX_LISTED)) lines.push(noticeRow(row));
    if (newRows.length > MAX_LISTED) {
      lines.push(`- And ${newRows.length - MAX_LISTED} more in the database.`);
    }
    lines.push("");
  }
  if (nationalReport && Array.isArray(nationalReport.failed) && nationalReport.failed.length > 0) {
    lines.push("## National programs needing attention");
    lines.push("");
    for (const failure of nationalReport.failed.slice(0, 20)) {
      lines.push(`- \`${clean(failure.id, 80)}\` — ${clean(failure.reason, 200)}`);
    }
    lines.push("");
  }
  const body = `${lines.join("\n").trim()}\n`;
  return {
    title: `Grant weekly import notice — ${day}`,
    body,
    day,
    newRows,
    state: {
      version: 1,
      lastNoticeDate: day,
      seenIds: (Array.isArray(rows) ? rows : [])
        .map((row) => String(row?.id ?? ""))
        .filter(Boolean)
        .sort(),
    },
  };
}

async function github(fetchImpl, url, options, what) {
  const response = await fetchImpl(url, options);
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`GitHub ${what} failed: HTTP ${response.status} ${detail.slice(0, 200)}`);
  }
  return response;
}

export async function upsertNoticeIssue({
  repo,
  token,
  title,
  body,
  fetchImpl = fetch,
  apiBase = "https://api.github.com",
}) {
  const headers = {
    authorization: `Bearer ${token}`,
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
    "content-type": "application/json",
    "user-agent": "AutoGrant-WeeklyGrantNotice/1.0",
  };
  const base = `${apiBase}/repos/${repo}/issues`;
  const listed = await github(
    fetchImpl,
    `${base}?state=all&labels=${encodeURIComponent(ISSUE_LABEL)}&per_page=30`,
    { headers },
    "issue list",
  );
  const issues = await listed.json();
  const existing = Array.isArray(issues)
    ? issues.find((issue) => issue && !issue.pull_request && issue.title === title)
    : null;
  if (existing) {
    const updated = await github(
      fetchImpl,
      `${base}/${existing.number}`,
      { method: "PATCH", headers, body: JSON.stringify({ title, body }) },
      "issue update",
    );
    return { action: "updated", number: existing.number, issue: await updated.json() };
  }
  const created = await github(
    fetchImpl,
    base,
    { method: "POST", headers, body: JSON.stringify({ title, body, labels: [ISSUE_LABEL] }) },
    "issue create",
  );
  const issue = await created.json();
  return { action: "created", number: issue.number, issue };
}

export async function sendNoticeEmail({
  subject,
  text,
  env = process.env,
  fetchImpl = fetch,
} = {}) {
  const key = String(env.RESEND_API_KEY ?? "").trim();
  if (!key) return { sent: false, reason: "RESEND_API_KEY is not set, so no email was sent." };
  const from = String(env.ALERT_FROM_EMAIL ?? "AutoGrant Alerts <onboarding@resend.dev>").trim();
  const to = String(env.ANALYTICS_OWNER_EMAIL ?? "magoneesupport@gmail.com").trim().toLowerCase();
  try {
    const response = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, text }),
    });
    if (!response.ok) {
      return { sent: false, reason: `The email service refused the notice (status ${response.status}).` };
    }
    return { sent: true, reason: "" };
  } catch {
    return { sent: false, reason: "The email service could not be reached." };
  }
}

async function readSiteGrantRows(supabaseUrl, serviceKey) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const response = await fetch(
      `${supabaseUrl}/rest/v1/site_grants?select=${encodeURIComponent(COLUMNS)}&order=id.asc&limit=${PAGE_SIZE}&offset=${offset}`,
      {
        headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
        signal: AbortSignal.timeout(30_000),
      },
    );
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`Could not read site_grants: HTTP ${response.status} ${detail.slice(0, 200)}`);
    }
    const page = await response.json();
    if (!Array.isArray(page) || page.length === 0) break;
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const noIssue = process.argv.includes("--no-issue");
  const noEmail = process.argv.includes("--no-email");
  const supabaseUrl = String(process.env.SUPABASE_URL ?? "").trim();
  const serviceKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  if (!supabaseUrl || !serviceKey) {
    console.error("::error::SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
    process.exitCode = 1;
    return;
  }
  const now = new Date();
  const rows = await readSiteGrantRows(supabaseUrl, serviceKey);
  const state = readJson(STATE_PATH, null);
  const hold = readJson(HOLD_PATH, null);
  const targets = readJson(TARGETS_PATH, null);
  const nationalReport = readJson(NATIONAL_REPORT_PATH, null);
  const notice = buildWeeklyNotice({
    rows,
    previousSeenIds: Array.isArray(state?.seenIds) ? state.seenIds : null,
    now,
    hold,
    targets,
    nationalReport,
  });
  if (dryRun) {
    console.log(notice.title);
    console.log("");
    console.log(notice.body);
    return;
  }
  let issue = null;
  if (!noIssue) {
    const token = String(process.env.GITHUB_TOKEN ?? "").trim();
    const repo = String(process.env.GITHUB_REPOSITORY ?? "").trim();
    if (!token || !repo) {
      console.error("::error::GITHUB_TOKEN and GITHUB_REPOSITORY are required to post the notice.");
      process.exitCode = 1;
      return;
    }
    issue = await upsertNoticeIssue({
      repo,
      token,
      title: notice.title,
      body: notice.body,
    });
  }
  const email = noEmail
    ? { sent: false, reason: "Email was skipped by --no-email." }
    : await sendNoticeEmail({ subject: notice.title, text: notice.body });
  if (!email.sent && /refused|could not be reached/u.test(email.reason)) {
    console.warn(`::warning::Weekly grant notice email was not sent: ${email.reason}`);
  }
  fs.mkdirSync(path.dirname(NOTICE_PATH), { recursive: true });
  fs.writeFileSync(NOTICE_PATH, notice.body, "utf8");
  fs.writeFileSync(STATE_PATH, `${JSON.stringify(notice.state, null, 2)}\n`, "utf8");
  console.log(
    JSON.stringify({
      ok: true,
      title: notice.title,
      liveRows: rows.length,
      newRows: notice.newRows.length,
      issue: issue ? { action: issue.action, number: issue.number } : null,
      email,
    }),
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(
      `::error::Weekly grant notice failed: ${error instanceof Error ? error.message : error}`,
    );
    process.exit(1);
  });
}
