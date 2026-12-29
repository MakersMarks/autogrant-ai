#!/usr/bin/env node
/**
 * Resolve held grant rows from the funder's live page.
 *
 * Reads .github/grant-admission-hold.json, re-fetches each page (direct HTML,
 * with the Exa reader as a fallback or when the direct copy is a shell), and
 * resolves every entry to admit, reject or hold with a plain reason. Admitted
 * rows are written to site_grants, rejected rows are removed from it and from
 * the hold file, and true holds stay in the hold file for the next review.
 *
 * Flags: --dry-run (no DB or hold writes), --limit=N, --source=<source>.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fetchWithRetry, htmlToLines } from "./state-portal-crawlers.mjs";
import { LOCAL_FOUNDATION_SOURCES } from "./local-foundation-sources.mjs";
import { toLocalSiteGrant } from "./sync-local-foundation-grants.mjs";
import {
  HOLD_PATH,
  writeHeldState,
} from "./grant-admission-gate.mjs";
import {
  classifyHeldPage,
  reviewReportEntry,
} from "./held-grant-review.mjs";
import { filterRemovedGrants, loadRemovedGrantIds } from "./removed-grants.mjs";

const REPORT_PATH = path.resolve(process.cwd(), "reports/held-grant-review.json");
const UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MAX_BYTES = 400_000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function loadLocalEnv() {
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.EXA_API_KEY) return;
  let raw = "";
  try {
    raw = fs.readFileSync(path.resolve(process.cwd(), ".env.local"), "utf8");
  } catch {
    return;
  }
  for (const line of raw.split(/\r?\n/u)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).replace(/^export\s+/u, "").trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}

async function readerText(url) {
  const key = String(process.env.EXA_API_KEY ?? "").trim();
  if (!key) return "";
  try {
    const response = await fetch("https://api.exa.ai/contents", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key },
      body: JSON.stringify({ urls: [url], text: { maxCharacters: 14000 } }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok) return "";
    const payload = await response.json();
    const first = Array.isArray(payload?.results) ? payload.results[0] : null;
    return typeof first?.text === "string" ? first.text : "";
  } catch {
    return "";
  }
}

/** Direct HTML, with the reader's text when the direct copy is empty or thin. */
async function readHeldPage(url) {
  let html = "";
  let directText = "";
  try {
    const response = await fetchWithRetry(url, { attempts: 2, timeout: 20_000 });
    const type = response.headers.get("content-type") ?? "";
    if (response.ok && !/pdf/iu.test(type)) {
      html = (await response.text()).slice(0, MAX_BYTES);
      directText = htmlToLines(html).join("\n");
    }
  } catch {
    html = "";
  }
  if (directText.length >= 900) return { html, text: directText };
  const viaReader = await readerText(url);
  if (viaReader.length > directText.length) {
    return {
      html: html && directText.length > 400 ? html : "",
      text: viaReader,
    };
  }
  return { html, text: directText };
}

function localSourceFor(entry) {
  const url = String(entry.url ?? "").replace(/#.*$/u, "").replace(/\/+$/u, "");
  return (
    LOCAL_FOUNDATION_SOURCES.find(
      (source) => source.url.replace(/#.*$/u, "").replace(/\/+$/u, "") === url,
    ) ?? null
  );
}

async function resolveEntry({ entry, now }) {
  const { html, text } = await readHeldPage(entry.url);
  const source = localSourceFor(entry);
  if (source) {
    const wrapped = html || (text ? `<html><body>${text}</body></html>` : "");
    if (wrapped) {
      try {
        const local = toLocalSiteGrant({ source, html: wrapped, now });
        if (local.row) {
          return {
            entry,
            action: "admit",
            category: local.row.directory_only ? "directory-lead" : "actionable",
            reason: local.row.directory_only
              ? local.row.geographic_scope?.admission?.leadReason ?? "lead only"
              : local.row.is_rolling
                ? "rolling applications"
                : `closes ${local.row.close_date?.slice(0, 10)}`,
            row: local.row,
          };
        }
        if (local.rejected) {
          return { entry, action: "reject", category: "gate-reject", reason: local.skip };
        }
      } catch {
        // Fall through to the generic page classifier below.
      }
    }
  }
  return classifyHeldPage({ entry, text, html, now });
}

async function main() {
  loadLocalEnv();
  const dryRun = process.argv.includes("--dry-run");
  const limitArg = Number((process.argv.find((arg) => arg.startsWith("--limit=")) ?? "").split("=")[1]);
  const limit = Number.isFinite(limitArg) && limitArg > 0 ? limitArg : Infinity;
  const onlySource = (process.argv.find((arg) => arg.startsWith("--source=")) ?? "").split("=")[1] ?? "";
  // --ids=a,b rechecks rows that are already live (for example, rows a past
  // review admitted) directly from the last report instead of the hold file.
  const idsArg = (process.argv.find((arg) => arg.startsWith("--ids=")) ?? "").split("=")[1] ?? "";
  const recheckIds = idsArg ? idsArg.split(",").map((id) => id.trim()).filter(Boolean) : [];
  const now = new Date();

  let entries;
  if (recheckIds.length > 0) {
    const lastReport = JSON.parse(fs.readFileSync(REPORT_PATH, "utf8"));
    const byId = new Map((lastReport.entries ?? []).map((item) => [item.id, item]));
    entries = recheckIds
      .map((id) => byId.get(id))
      .filter(Boolean)
      .map((item) => ({
        id: item.id,
        title: item.title,
        url: item.url,
        state: item.state,
        source: item.source,
        reasons: [item.reason].filter(Boolean),
      }));
  } else {
    const previous = JSON.parse(fs.readFileSync(HOLD_PATH, "utf8"));
    entries = (Array.isArray(previous.held) ? previous.held : [])
      .filter((entry) => !onlySource || entry.source === onlySource)
      .slice(0, limit);
  }

  const results = [];
  for (const entry of entries) {
    try {
      const result = await resolveEntry({ entry, now });
      results.push(result);
      const report = reviewReportEntry(result);
      console.log(
        `${report.action.toUpperCase().padEnd(6)} ${String(report.state ?? "--")} ${report.id.slice(0, 52)} | ${report.category}: ${String(report.reason).slice(0, 110)}`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      results.push({
        entry,
        action: "hold",
        category: "error",
        reason: `review read failed: ${message}`,
      });
      console.log(`HOLD   ${entry.id} | error: ${message}`);
    }
    await sleep(120);
  }

  const removedIds = loadRemovedGrantIds();
  const admittedResults = results.filter((result) => result.action === "admit" && result.row);
  const admittedRows = filterRemovedGrants(
    admittedResults.map((result) => result.row),
    removedIds,
  );
  const admittedIds = new Set(admittedRows.map((row) => row.id));
  const rejectedIds = results
    .filter((result) => result.action === "reject")
    .map((result) => result.entry.id)
    .filter((id) => !admittedIds.has(id));
  // Recheck mode (--ids) leaves a live row alone when its page cannot be read
  // now: an unreadable page is not proof that the row is wrong.
  const heldEntries = (recheckIds.length > 0 ? [] : results.filter((result) => result.action === "hold"))
    .map((result) => {
      // Keep the reasons an earlier crawl recorded beside the new one, so the
      // next review still knows what the gate saw.
      const prior = Array.isArray(result.entry.reasons) ? result.entry.reasons : [];
      const reasons = [
        ...new Set([result.reason, ...prior].filter(Boolean)),
      ];
      return { ...result.entry, reasons };
    });
  const settledIds = entries
    .map((entry) => entry.id)
    .filter((id) => !results.some((result) => result.action === "hold" && result.entry.id === id));

  const summary = {
    ok: true,
    dryRun,
    rechecked: recheckIds.length > 0,
    checkedAt: now.toISOString(),
    heldBefore: entries.length,
    admitted: admittedRows.length,
    actionable: admittedRows.filter((row) => row.directory_only === false).length,
    leads: admittedRows.filter((row) => row.directory_only === true).length,
    rejected: rejectedIds.length,
    held: results.filter((result) => result.action === "hold").length,
    byCategory: Object.fromEntries(
      [...new Set(results.map((result) => `${result.action}:${result.category}`))].map((key) => [
        key,
        results.filter((result) => `${result.action}:${result.category}` === key).length,
      ]),
    ),
    entries: results.map(reviewReportEntry),
  };

  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  if (recheckIds.length > 0 && fs.existsSync(REPORT_PATH)) {
    // Keep the earlier full pass beside the recheck instead of overwriting it.
    const archive = path.join(path.dirname(REPORT_PATH), `held-grant-review-${now.toISOString().slice(0, 10)}.json`);
    if (!fs.existsSync(archive)) fs.copyFileSync(REPORT_PATH, archive);
  }
  fs.writeFileSync(REPORT_PATH, `${JSON.stringify(summary, null, 2)}\n`, "utf8");

  if (dryRun) {
    console.log(JSON.stringify({ ...summary, entries: undefined }, null, 2));
    return;
  }

  const supabaseUrl = (process.env.SUPABASE_URL ?? "").trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  const rowsForWrite = filteredForWrite(admittedRows);
  const removeIds = [...new Set([...rejectedIds, ...heldEntries.map((entry) => entry.id)])].filter(
    (id) => !admittedIds.has(id),
  );
  if (supabaseUrl && serviceRoleKey) {
    const require = createRequire(import.meta.url);
    const { createClient } = require("@supabase/supabase-js");
    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    for (let index = 0; index < rowsForWrite.length; index += 100) {
      const { error } = await supabase
        .from("site_grants")
        .upsert(rowsForWrite.slice(index, index + 100), { onConflict: "id" });
      if (error) throw new Error(`Held-row admit write failed: ${error.message}`);
    }
    // Rejected and held rows leave the live table even when nothing was admitted.
    for (let index = 0; index < removeIds.length; index += 100) {
      const { error } = await supabase
        .from("site_grants")
        .delete()
        .in("id", removeIds.slice(index, index + 100));
      if (error) throw new Error(`Held-row cleanup failed: ${error.message}`);
    }
  } else if (rowsForWrite.length > 0 || removeIds.length > 0) {
    console.warn("::warning::SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set; rows not written.");
  }

  // Hold state: settled ids leave the list; true holds stay with their reason.
  writeHeldState(heldEntries, { now, admittedIds: settledIds });
  console.log(JSON.stringify({ ...summary, entries: undefined }, null, 2));
}

/** Drop review-only helper keys before a row goes to Postgres. */
function filteredForWrite(rows) {
  return rows.map((row) => {
    const { reviewNote, ...rest } = row;
    return rest;
  });
}

main().catch((error) => {
  console.error(`::error::Held-grant review failed: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
});
