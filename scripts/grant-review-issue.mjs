#!/usr/bin/env node
/**
 * Keep one GitHub issue with the grant rows a person should confirm.
 *
 * Two scheduled jobs feed it:
 *  - scripts/check-grant-sources.mjs writes reports/grant-source-check.json,
 *    which lists blocked, moved or unreadable pages and due watchlist rows.
 *  - scripts/sync-grant-lifecycle.mjs writes .github/grant-lifecycle-status.json,
 *    which lists page checks that need a person (blocked, 404 once, moved).
 *
 * The issue only holds a list. It never edits, closes or deletes a grant row.
 * A clean run updates the same issue; when nothing is left it closes the issue.
 *
 * Usage:
 *   node scripts/grant-review-issue.mjs            # create or update the issue
 *   node scripts/grant-review-issue.mjs --dry-run  # print the title and body
 */
import fs from "node:fs";
import path from "node:path";
import { grantResearchList } from "./grant-lifecycle.mjs";

export const REVIEW_LABEL = "grant-review";
const MAX_LISTED = 100;

function clean(value, max = 160) {
  return String(value ?? "")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, max);
}

function safeLinkText(value) {
  return clean(value, 120).replace(/[\\[\]]/gu, "\\$&");
}

function safeUrl(value) {
  const raw = clean(value, 500);
  return /^https?:\/\/\S+$/iu.test(raw) ? raw : "";
}

function lineFor(item) {
  const title = safeLinkText(item.title || item.id);
  const url = safeUrl(item.url);
  const label = url ? `[${title}](${url})` : title;
  const reason = clean(item.reason, 240);
  return `- ${label} (\`${clean(item.id, 80)}\`) — ${reason || "needs review"}`;
}

/**
 * Build the issue title and body from the two tracked check outputs. Pure, so
 * the wording and merging rules are testable without GitHub.
 */
export function buildReviewIssue({
  lifecycle = {},
  report = {},
  programs = [],
  today,
  nowIso = new Date().toISOString(),
} = {}) {
  const day = today ?? nowIso.slice(0, 10);
  const results = Array.isArray(report.results) ? report.results : [];
  const resultById = new Map(results.filter((row) => row?.id).map((row) => [row.id, row]));
  const items = new Map();

  for (const row of Array.isArray(report.reviewQueue) ? report.reviewQueue : []) {
    if (!row?.id) continue;
    items.set(row.id, {
      id: row.id,
      title: clean(row.title) || row.id,
      url: safeUrl(row.sourceUrl),
      reason: clean((row.reasons ?? []).join(", ")),
    });
  }

  for (const entry of Array.isArray(lifecycle.reviewItems) ? lifecycle.reviewItems : []) {
    if (!entry?.id) continue;
    const known = items.get(entry.id);
    const reason = clean(entry.reason);
    if (known) {
      if (reason && !known.reason.includes(reason)) {
        known.reason = [known.reason, reason].filter(Boolean).join("; ");
      }
      continue;
    }
    const result = resultById.get(entry.id);
    items.set(entry.id, {
      id: entry.id,
      title: clean(result?.title) || entry.id,
      url: safeUrl(result?.sourceUrl),
      reason,
    });
  }

  const watchlist = (Array.isArray(report.dueWatchlist) ? report.dueWatchlist : [])
    .filter((row) => row?.id)
    .map((row) => ({
      id: row.id,
      title: clean(row.title) || row.id,
      url: safeUrl(row.sourceUrl),
      reason: `watchlist review due ${clean(row.recheckOn, 20) || "today"}`,
    }));

  const research = grantResearchList(Array.isArray(programs) ? programs : [], day)
    .filter((item) => item?.id && !items.has(item.id))
    .map((item) => ({
      id: item.id,
      title: clean(item.title) || item.id,
      url: safeUrl(item.sourceUrl),
      reason: clean(item.reason),
    }));

  const sorted = [...items.values()].sort(
    (left, right) => left.title.localeCompare(right.title, "en") || left.id.localeCompare(right.id),
  );
  const sortedWatchlist = watchlist.sort(
    (left, right) => left.title.localeCompare(right.title, "en") || left.id.localeCompare(right.id),
  );
  const sortedResearch = research.sort(
    (left, right) => left.title.localeCompare(right.title, "en") || left.id.localeCompare(right.id),
  );
  const total = sorted.length + sortedWatchlist.length + sortedResearch.length;
  const hasItems = total > 0;
  const lines = [
    "## Grant link and page review",
    "",
    `Updated ${nowIso}. This list comes from the scheduled page checks. A person confirms each item in a browser.`,
    "",
    "This issue never edits, closes or deletes a grant row. The lifecycle job closes a row from a passed date, closed wording on the funder page, or a 404 on two checks. It removes a row automatically only when it has been closed for over three years.",
    "",
  ];

  if (!hasItems) {
    lines.push(
      "Nothing needs review right now. The scheduled check found no blocked pages, missing pages, due watchlist rows or closed grants that need research.",
    );
    lines.push("");
  } else {
    lines.push(`**${total} ${total === 1 ? "item needs" : "items need"} a person.**`);
    lines.push("");
    if (sorted.length > 0) {
      lines.push(`### Pages to confirm (${sorted.length})`);
      lines.push("");
      for (const item of sorted.slice(0, MAX_LISTED)) lines.push(lineFor(item));
      if (sorted.length > MAX_LISTED) {
        lines.push(`- And ${sorted.length - MAX_LISTED} more in the check report.`);
      }
      lines.push("");
    }
    if (sortedWatchlist.length > 0) {
      lines.push(`### Watchlist due (${sortedWatchlist.length})`);
      lines.push("");
      for (const item of sortedWatchlist.slice(0, MAX_LISTED)) lines.push(lineFor(item));
      if (sortedWatchlist.length > MAX_LISTED) {
        lines.push(`- And ${sortedWatchlist.length - MAX_LISTED} more in the check report.`);
      }
      lines.push("");
    }
    if (sortedResearch.length > 0) {
      lines.push(`### Closed grants to research (${sortedResearch.length})`);
      lines.push("");
      for (const item of sortedResearch.slice(0, MAX_LISTED)) lines.push(lineFor(item));
      if (sortedResearch.length > MAX_LISTED) {
        lines.push(`- And ${sortedResearch.length - MAX_LISTED} more in the directory file.`);
      }
      lines.push("");
    }
  }

  return {
    title: hasItems
      ? `Grant review queue: ${total} ${total === 1 ? "item needs" : "items need"} a person`
      : "Grant review queue: nothing needs a person",
    body: `${lines.join("\n").trim()}\n`,
    total,
    hasItems,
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

/**
 * Create, update or close the single open review issue. Returns the action
 * taken so the workflow log says what happened.
 */
export async function upsertReviewIssue({
  repo,
  token,
  title,
  body,
  hasItems,
  fetchImpl = fetch,
  apiBase = "https://api.github.com",
}) {
  const headers = {
    authorization: `Bearer ${token}`,
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
    "content-type": "application/json",
    "user-agent": "AutoGrant-GrantReview/1.0",
  };
  const base = `${apiBase}/repos/${repo}/issues`;
  const listed = await github(
    fetchImpl,
    `${base}?state=open&labels=${encodeURIComponent(REVIEW_LABEL)}&per_page=10`,
    { headers },
    "issue list",
  );
  const rows = await listed.json();
  const existing = Array.isArray(rows)
    ? rows.find((row) => row && !row.pull_request && row.number)
    : null;

  if (existing) {
    if (!hasItems) {
      // The list only returns open issues, so an identical body is still open
      // and must be closed when the queue is clean.
      const closed = await github(
        fetchImpl,
        `${base}/${existing.number}`,
        { method: "PATCH", headers, body: JSON.stringify({ title, body, state: "closed" }) },
        "issue close",
      );
      return { action: "closed", number: existing.number, issue: await closed.json() };
    }
    if (existing.title === title && existing.body === body) {
      return { action: "unchanged", number: existing.number };
    }
    const updated = await github(
      fetchImpl,
      `${base}/${existing.number}`,
      { method: "PATCH", headers, body: JSON.stringify({ title, body }) },
      "issue update",
    );
    return { action: "updated", number: existing.number, issue: await updated.json() };
  }

  if (!hasItems) return { action: "none" };
  const created = await github(
    fetchImpl,
    base,
    {
      method: "POST",
      headers,
      body: JSON.stringify({ title, body, labels: [REVIEW_LABEL] }),
    },
    "issue create",
  );
  const issue = await created.json();
  return { action: "created", number: issue.number, issue };
}

function readJson(filePath, fallback) {
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : fallback;
  } catch {
    return fallback;
  }
}

async function main() {
  const root = path.resolve(import.meta.dirname, "..");
  const lifecycle = readJson(path.join(root, ".github/grant-lifecycle-status.json"), {});
  const report = readJson(path.join(root, "reports/grant-source-check.json"), {});
  const directory = readJson(path.join(root, "src/data/grant-directory.json"), {});
  const issue = buildReviewIssue({
    lifecycle,
    report,
    programs: Array.isArray(directory.programs) ? directory.programs : [],
    today: new Date().toISOString().slice(0, 10),
    nowIso: new Date().toISOString(),
  });

  if (process.argv.includes("--dry-run")) {
    console.log(issue.title);
    console.log("");
    console.log(issue.body);
    return;
  }

  const token = (process.env.GITHUB_TOKEN ?? "").trim();
  const repo = (process.env.GITHUB_REPOSITORY ?? "").trim();
  if (!token || !repo) {
    console.error(
      "::error::GITHUB_TOKEN and GITHUB_REPOSITORY are required to update the grant review issue.",
    );
    process.exit(1);
  }
  const result = await upsertReviewIssue({
    repo,
    token,
    title: issue.title,
    body: issue.body,
    hasItems: issue.hasItems,
  });
  console.log(
    JSON.stringify({
      ok: true,
      action: result.action,
      number: result.number ?? null,
      items: issue.total,
    }),
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(
      `::error::Grant review issue failed: ${error instanceof Error ? error.message : error}`,
    );
    process.exit(1);
  });
}
