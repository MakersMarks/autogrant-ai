/**
 * Write the frozen public directory snapshot used by the public grant pages.
 *
 * The snapshot merges the checked directory file with verified open rows from
 * the shared `site_grants` table at build time. Public hub and state pages read
 * this file in the browser, so moving between them never calls a server
 * function on the Worker. Rebuild the site to refresh the list.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { directoryPreviewPrograms, directoryUpdatedAt } from "../src/lib/grants/directory";
import {
  livePublicDirectoryRows,
  mergePublicDirectory,
  type SiteGrantDbRow,
} from "../src/lib/grants/live-public-directory";

const root = fileURLToPath(new URL("..", import.meta.url));

function readEnvFile(name: string): Record<string, string> {
  const path = `${root}${name}`;
  if (!existsSync(path)) return {};
  const values: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/u)) {
    const match = /^([A-Z0-9_]+)=(.*)$/u.exec(line.trim());
    if (!match) continue;
    values[match[1]!] = match[2]!.trim().replace(/^['"]|['"]$/gu, "");
  }
  return values;
}

const env = {
  ...readEnvFile(".env"),
  ...readEnvFile(".env.local"),
  ...process.env,
};
const supabaseUrl = (env["SUPABASE_URL"] || env["VITE_SUPABASE_URL"] || "").replace(/\/+$/u, "");
const supabaseKey =
  env["SUPABASE_PUBLISHABLE_KEY"] ||
  env["VITE_SUPABASE_PUBLISHABLE_KEY"] ||
  env["SUPABASE_SERVICE_ROLE_KEY"] ||
  "";

if (!supabaseUrl || !supabaseKey) {
  console.error(
    "ERROR: SUPABASE_URL/VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (or SUPABASE_PUBLISHABLE_KEY) are required to build the public directory snapshot.",
  );
  process.exit(1);
}

const PAGE_SIZE = 400;
const MAX_ROWS = 2400;

async function readSiteGrantRows(): Promise<SiteGrantDbRow[]> {
  const rows: SiteGrantDbRow[] = [];
  let lastId = "";
  while (rows.length < MAX_ROWS) {
    const url = new URL(`${supabaseUrl}/rest/v1/site_grants`);
    url.searchParams.set("select", "*");
    url.searchParams.set("order", "id.asc");
    url.searchParams.set("limit", String(PAGE_SIZE));
    if (lastId) url.searchParams.set("id", `gt.${lastId}`);
    const response = await fetch(url, {
      headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` },
    });
    if (!response.ok) {
      throw new Error(`site_grants read failed with HTTP ${response.status}`);
    }
    const page = (await response.json()) as SiteGrantDbRow[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
    lastId = page[page.length - 1]?.id ?? "";
    if (!lastId) break;
  }
  return rows;
}

const today = new Date().toISOString().slice(0, 10);
const checkedDate = directoryUpdatedAt.slice(0, 10);
let siteRows: SiteGrantDbRow[] = [];
try {
  siteRows = await readSiteGrantRows();
} catch (error) {
  console.error(
    `ERROR: could not read live grants from site_grants for the public snapshot: ${
      error instanceof Error ? error.message : String(error)
    }`,
  );
  process.exit(1);
}
const live = livePublicDirectoryRows(siteRows, today);
const rows = mergePublicDirectory(live.rows, directoryPreviewPrograms(today));
const snapshot = {
  note: "Frozen public directory snapshot. Written when the site is built from the checked directory and verified open site_grants rows. Public grant pages read it instead of the Worker.",
  snapshotDate: today,
  checkedDate: live.newestSync && live.newestSync > checkedDate ? live.newestSync : checkedDate,
  rows,
};

const output = fileURLToPath(new URL("../build/public-directory-snapshot.json", import.meta.url));
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, `${JSON.stringify(snapshot)}\n`);
console.log(
  `Public directory snapshot: ${snapshot.rows.length} rows (${live.rows.length} verified live rows) written to build/public-directory-snapshot.json`,
);
