#!/usr/bin/env node
/**
 * Refresh the small public preview the marketing page serves from a static file.
 *
 * Opening the preview must not scan the whole `site_grants` table: this script
 * asks the database once per crawl for open programs that state an amount, and
 * writes at most a few dozen rows to `public/preview-grants.json`. The browser
 * then filters and ranks that small file. The client applies the business-fit
 * and completeness rules, so this script only shapes rows the crawlers already
 * verified.
 */
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const COLUMNS =
  "id,title,funder_name,funder,amount_max,close_date,is_rolling,states,summary_text,deadline";
const DATED_LIMIT = 60;
const ROLLING_LIMIT = 60;
const MAX_PROGRAMS = 40;

const here = path.dirname(fileURLToPath(import.meta.url));
const outputPath = path.resolve(here, "..", "public", "preview-grants.json");

function restUrl(supabaseUrl, query) {
  return `${supabaseUrl.replace(/\/+$/u, "")}/rest/v1/site_grants?${query}`;
}

async function readRows(supabaseUrl, key, query, label) {
  const response = await fetch(restUrl(supabaseUrl, query), {
    headers: {
      apikey: key,
      authorization: `Bearer ${key}`,
      accept: "application/json",
    },
  });
  if (!response.ok) {
    throw new Error(`${label} answered ${response.status}: ${(await response.text()).slice(0, 200)}`);
  }
  const rows = await response.json();
  return Array.isArray(rows) ? rows : [];
}

function shapeRow(row) {
  if (!row || typeof row !== "object") return null;
  if (typeof row.id !== "string" || typeof row.title !== "string" || !row.title.trim()) return null;
  const amount = typeof row.amount_max === "number" ? row.amount_max : null;
  if (!(amount > 0)) return null;
  const states = Array.isArray(row.states)
    ? row.states.filter((code) => typeof code === "string" && code.trim()).map((code) => code.trim().toUpperCase())
    : [];
  return {
    id: row.id,
    title: row.title.trim(),
    funder_name: typeof row.funder_name === "string" ? row.funder_name : null,
    funder: typeof row.funder === "string" ? row.funder : null,
    amount_max: amount,
    close_date: typeof row.close_date === "string" ? row.close_date : null,
    is_rolling: row.is_rolling === true,
    states,
    summary_text: typeof row.summary_text === "string" ? row.summary_text : "",
    deadline_text: typeof row.deadline === "string" ? row.deadline : null,
  };
}

function dedupe(rows) {
  const seen = new Set();
  return rows.filter((row) => {
    if (seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  });
}

export function shapeSnapshot(rows, updatedAt = new Date().toISOString()) {
  return {
    updatedAt,
    programs: dedupe(rows.map(shapeRow).filter(Boolean)).slice(0, MAX_PROGRAMS),
  };
}

async function main() {
  const supabaseUrl = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !key) {
    console.warn("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are not set; keeping the current preview.");
    return;
  }
  const today = new Date().toISOString().slice(0, 10);
  const dated = await readRows(
    supabaseUrl,
    key,
    `select=${COLUMNS}&close_date=gte.${today}&amount_max=gt.0&order=close_date.asc&limit=${DATED_LIMIT}`,
    "dated preview query",
  );
  const rolling = await readRows(
    supabaseUrl,
    key,
    `select=${COLUMNS}&close_date=is.null&amount_max=gt.0&order=amount_max.desc&limit=${ROLLING_LIMIT}`,
    "rolling preview query",
  );
  const snapshot = shapeSnapshot([...dated, ...rolling]);
  if (snapshot.programs.length === 0) {
    throw new Error("both preview queries returned no usable rows, so the existing file was kept");
  }
  await writeFile(outputPath, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
  console.log(
    `Wrote ${snapshot.programs.length} preview programs to ${path.relative(process.cwd(), outputPath)} (${snapshot.updatedAt}).`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`Preview snapshot was not refreshed: ${error.message}`);
    process.exitCode = 1;
  });
}
