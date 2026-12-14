import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createClient } = require("@supabase/supabase-js");
const fs = require("node:fs");
import {
  REPAYABLE_PROGRAM_IDS,
  isRepayableGrant,
} from "../supabase/functions/_shared/repayable-policy.mjs";

const nowIso = new Date().toISOString();
function recordDatabaseSyncSkipped(skipped) {
  const outputPath = process.env.GITHUB_OUTPUT;
  if (outputPath) fs.appendFileSync(outputPath, `db_sync_skipped=${skipped}\n`);
}

const PROGRAMS = [
  [
    "naacp-grants",
    "NAACP Grants",
    "NAACP",
    "https://naacp.org/find-resources/grants",
    ["black_owned"],
  ],
  [
    "black-girl-ventures",
    "Black Girl Ventures",
    "Black Girl Ventures",
    "https://blackgirlventures.org",
    ["black_owned", "women_owned"],
  ],
  [
    "bia-ibip",
    "BIA Indian Business Incubators Program",
    "U.S. Bureau of Indian Affairs",
    "https://www.bia.gov",
    ["indigenous_owned"],
  ],
  [
    "wes-mariam-assefa",
    "Mariam Assefa Fund",
    "WES",
    "https://www.wes.org/mariam-assefa-fund",
    ["immigrant_owned"],
  ],
  [
    "usda-rdbg",
    "USDA Rural Business Development Grants",
    "USDA Rural Development",
    "https://www.rd.usda.gov/programs-services/business-programs/rural-business-development-grants",
    ["rural_business"],
  ],
];

/**
 * Rows that are an organization page, not a grant. They paid no money and sent
 * a founder to a directory, so they are removed from the table on the next run.
 */
const REMOVED_PROGRAM_IDS = [
  "ushcc",
  "lban",
  "coalition-back-black-business",
  "first-nations",
  "native-cdfi-network",
  "national-ace",
  "gold-house-ventures",
  "nglcc",
  "startout",
  "upwardly-global",
  "mbda",
  "hello-alice",
  "ifundwomen",
  "grants-gov-small-business",
];

const grants = PROGRAMS.map(([id, title, funder, portalUrl, demographicTags]) => ({
  id,
  title,
  funder,
  funder_name: funder,
  amount_min: 0,
  amount_max: 0,
  award_floor: 0,
  award_ceiling: 0,
  eligible_entity_types: ["for_profit", "small_business", "nonprofit_501c3"],
  states: ["ALL"],
  eligible_states: ["ALL"],
  stage_tags: ["0_plus", "all_stages"],
  demographic_tags: demographicTags,
  required_documents: [],
  cost_sharing_required: false,
  min_months_in_business: 0,
  requires_strict_demographic: false,
  deadline: "Check Current Cycle",
  status: "unknown",
  portal_url: portalUrl,
  direct_apply_url: portalUrl,
  directory_only: true,
  summary_text: `${title} opportunity or resource directory maintained by ${funder}.`,
  prerequisites: ["Review current eligibility and open funding cycle on the official portal."],
  source_system: "minority_national_curated_registry",
  updated_at: nowIso,
  last_synced_at: nowIso,
})).filter((grant) => !isRepayableGrant({ id: grant.id, title: grant.title }));

const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceRoleKey) {
  recordDatabaseSyncSkipped(true);
  console.log(
    JSON.stringify({
      ok: true,
      upsertedCount: 0,
      dbSyncSkipped: "SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set",
      count: grants.length,
    }),
  );
  process.exit(0);
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const { error } = await supabase.from("site_grants").upsert(grants, { onConflict: "id" });
if (error) throw new Error(`Supabase upsert failed: ${error.message}`);

const { error: cleanupError } = await supabase
  .from("site_grants")
  .delete()
  .in("id", [...REPAYABLE_PROGRAM_IDS, ...REMOVED_PROGRAM_IDS]);
if (cleanupError) {
  throw new Error(`Supabase cleanup failed: ${cleanupError.message}`);
}

recordDatabaseSyncSkipped(false);
console.log(JSON.stringify({ ok: true, upsertedCount: grants.length, removedRepayable: true }));
