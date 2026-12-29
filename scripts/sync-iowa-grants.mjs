import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { createClient } = require("@supabase/supabase-js");
import {
  deadlineHasPassed,
  normalizeGrantRecord,
  parseIowaGrantRow,
} from "./iowa-grant-normalizer.mjs";
import {
  IOWA_LIST_URL,
  fetchWithRetry,
  htmlToLines,
  isUsableStorefrontRow,
  parseAwardAmountRange,
  parseStorefrontList,
} from "./state-portal-crawlers.mjs";
import {
  REPAYABLE_PROGRAM_IDS,
  isRepayableGrant,
} from "../supabase/functions/_shared/repayable-policy.mjs";
import {
  eligibilityQuoteFromText,
  gateGrantRow,
  writeHeldState,
} from "./grant-admission-gate.mjs";
import { writeTrackedSnapshot } from "./tracked-state.mjs";
import { loadRemovedGrantIds } from "./removed-grants.mjs";

const SNAPSHOT_PATH = path.resolve(process.cwd(), ".github/iowa-grants-snapshot.json");
const nowIso = new Date().toISOString();

function recordDatabaseSyncSkipped(skipped) {
  const outputPath = process.env.GITHUB_OUTPUT;
  if (outputPath) fs.appendFileSync(outputPath, `db_sync_skipped=${skipped}\n`);
}

const CURATED_IOWA_GRANTS = [
  {
    id: "ia-choose-iowa-value-added",
    pool_tier: "state_territory",
    grant_tier: "State",
    title: "Choose Iowa Value-Added Agricultural Grant",
    funder_name: "Iowa Department of Agriculture and Land Stewardship (IDALS)",
    funder_type: "government",
    award_floor: 5000,
    award_ceiling: 25000,
    min_months_in_business: 0,
    eligible_states: ["IA"],
    application_time_minutes: 120,
    deadline: "2027-01-15",
    open_date: "2026-12-01",
    close_date: "2027-01-15T18:00:00Z",
    is_rolling: false,
    cost_sharing_required: true,
    cost_sharing_percentage: 50,
    eligible_entity_types: ["for_profit", "small_business", "nonprofit_501c3"],
    demographic_set_asides: [],
    geographic_restriction: "state",
    geographic_scope: { level: "state_specific", allowedStates: ["IA"] },
    application_method: "online_portal",
    direct_apply_url: "https://www.chooseiowa.com/grants/valueadded",
    official_application_url: "https://www.chooseiowa.com/grants/valueadded",
    portal_url: "https://www.chooseiowa.com/grants/valueadded",
    source_solicitation_url: "https://www.chooseiowa.com/grants/valueadded",
    is_free_to_apply: true,
    directory_only: false,
    summary_text:
      "Cost-share grants for Iowa farmers, food processors, and small businesses expanding processing, packaging, or distribution of Iowa agricultural products.",
    prerequisites: ["Iowa-based agricultural or food business", "1:1 dollar-for-dollar match"],
    source_system: "playwright_script",
    source_external_id: "ia-choose-iowa-value-added",
  },
  {
    id: "ia-ieda-manufacturing-4-0",
    pool_tier: "state_territory",
    grant_tier: "State",
    title: "Manufacturing 4.0 Technology Investment Grant",
    funder_name: "Iowa Economic Development Authority (IEDA) / CIRAS",
    funder_type: "government",
    award_floor: 0,
    award_ceiling: 75000,
    min_months_in_business: 36,
    eligible_states: ["IA"],
    application_time_minutes: 180,
    deadline: "Jan 29, 2027",
    open_date: "Jan 4, 2027",
    close_date: "Jan 29, 2027",
    is_rolling: false,
    cost_sharing_required: true,
    cost_sharing_percentage: 50,
    eligible_entity_types: ["for_profit", "small_business"],
    demographic_set_asides: [],
    geographic_restriction: "state",
    geographic_scope: { level: "state_specific", allowedStates: ["IA"] },
    application_method: "online_portal",
    direct_apply_url:
      "https://opportunityiowa.gov/business/financial-assistance/manufacturing-40-technology-investment",
    official_application_url:
      "https://opportunityiowa.gov/business/financial-assistance/manufacturing-40-technology-investment",
    portal_url:
      "https://opportunityiowa.gov/business/financial-assistance/manufacturing-40-technology-investment",
    source_solicitation_url:
      "https://opportunityiowa.gov/business/financial-assistance/manufacturing-40-technology-investment",
    is_free_to_apply: true,
    directory_only: false,
    summary_text:
      "Iowa manufacturers may apply for up to $75,000 toward smart technology adoption. Applications open January 4, 2027 and close January 29, 2027; an Industry 4.0 assessment is required, and the assessment request period is closed.",
    prerequisites: [
      "Iowa manufacturer operating for at least three years",
      "3 to 124 full-time employees",
      "Industry 4.0 assessment (request period closed)",
      "1:1 match",
    ],
    source_system: "playwright_script",
    source_external_id: "ia-ieda-manufacturing-4-0",
  },
  {
    id: "ia-ieda-sbir-sttr-match",
    pool_tier: "state_territory",
    grant_tier: "State",
    title: "Iowa SBIR / STTR State Matching Grant",
    funder_name: "Iowa Economic Development Authority (IEDA)",
    funder_type: "government",
    award_floor: 0,
    award_ceiling: 0,
    min_months_in_business: 0,
    eligible_states: ["IA"],
    application_time_minutes: 120,
    deadline: "Check Current Cycle",
    open_date: null,
    close_date: null,
    is_rolling: false,
    cost_sharing_required: false,
    cost_sharing_percentage: null,
    eligible_entity_types: ["for_profit", "small_business"],
    demographic_set_asides: [],
    geographic_restriction: "state",
    geographic_scope: { level: "state_specific", allowedStates: ["IA"] },
    application_method: "online_portal",
    direct_apply_url: "https://opportunityiowa.gov/business/financial-assistance/grants-funding",
    official_application_url:
      "https://opportunityiowa.gov/business/financial-assistance/grants-funding",
    portal_url: "https://opportunityiowa.gov/business/financial-assistance/grants-funding",
    source_solicitation_url:
      "https://opportunityiowa.gov/business/financial-assistance/grants-funding",
    is_free_to_apply: true,
    directory_only: true,
    summary_text:
      "The official page is a general IEDA grants directory, not a verified application page for this specific program. Confirm current program availability and terms before applying.",
    prerequisites: ["Iowa-based small business", "Federal SBIR/STTR Phase I or Phase II track"],
    source_system: "playwright_script",
    source_external_id: "ia-ieda-sbir-sttr-match",
  },
  {
    id: "ia-cfgdm-community-grants",
    pool_tier: "foundation",
    grant_tier: "Foundation",
    title: "2026 Community Foundation of Greater Des Moines Nonprofit Grant Programs",
    funder_name: "Community Foundation of Greater Des Moines",
    funder_type: "private_foundation",
    award_floor: 0,
    award_ceiling: 0,
    min_months_in_business: null,
    eligible_states: ["IA"],
    application_time_minutes: 150,
    deadline: "Check Current Cycle",
    open_date: null,
    close_date: null,
    is_rolling: false,
    cost_sharing_required: false,
    cost_sharing_percentage: null,
    eligible_entity_types: ["nonprofit_501c3", "fiscal_sponsor"],
    demographic_set_asides: [],
    geographic_restriction: "county",
    geographic_scope: {
      level: "local_county",
      allowedStates: ["IA"],
      allowedCounties: ["Polk County", "Dallas County", "Warren County"],
    },
    application_method: "online_portal",
    direct_apply_url: "https://www.desmoinesfoundation.org/nonprofit-resources/grantmaking",
    official_application_url: "https://www.desmoinesfoundation.org/nonprofit-resources/grantmaking",
    portal_url: "https://www.desmoinesfoundation.org/nonprofit-resources/grantmaking",
    source_solicitation_url: "https://www.desmoinesfoundation.org/nonprofit-resources/grantmaking",
    is_free_to_apply: true,
    directory_only: true,
    summary_text:
      "The 2026 program page lists Leadership, Capacity Building, and Strategic Alignment grants. Leadership has cycle deadlines; Capacity Building and Strategic Alignment applications are accepted throughout the year. Confirm the specific program's current deadline and award terms on the official page.",
    prerequisites: [
      "501(c)(3) nonprofit or eligible fiscal sponsor",
      "Greater Des Moines service area",
    ],
    source_system: "playwright_script",
    source_external_id: "ia-cfgdm-community-grants",
  },
];

/**
 * Playwright is only needed to read the rendered text of curated program pages.
 * It is loaded optionally so a failed browser install can no longer take the
 * whole crawl down with it: the plain-HTTP path still checks the same pages.
 */
async function openBrowser() {
  try {
    const { chromium } = require("playwright");
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      userAgent:
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    });
    return { browser, page: await context.newPage() };
  } catch (error) {
    console.warn(
      "Playwright unavailable; curated page checks fall back to plain HTTP:",
      error instanceof Error ? error.message : String(error),
    );
    return { browser: null, page: null };
  }
}

function pageText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 4000);
}

async function checkCuratedPage(page, url) {
  if (page) {
    const resp = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25000 });
    const bodyText = await page.evaluate(() => (document.body?.innerText ?? "").slice(0, 4000));
    return { status: resp ? resp.status() : 0, bodyText };
  }
  const response = await fetchWithRetry(url, { attempts: 2, timeout: 20000 });
  return { status: response.status, bodyText: pageText(await response.text()) };
}

async function run() {
  const { browser, page } = await openBrowser();

  const upserts = [];
  const inactiveIds = [];
  const held = [];
  const rejectedIds = [];
  let detailFailures = 0;
  let crawlFailure = null;

  try {
    try {
      const listResponse = await fetchWithRetry(IOWA_LIST_URL, { attempts: 3, timeout: 30000 });
      if (!listResponse.ok) {
        throw new Error(`IowaGrants.gov list returned HTTP ${listResponse.status}`);
      }
      const { rows: rawRows } = parseStorefrontList(await listResponse.text());
      const rows = rawRows.filter(isUsableStorefrontRow);
      console.log(
        `IowaGrants.gov list: ${rows.length} usable rows (${rawRows.length - rows.length} skipped).`,
      );
      if (rows.length === 0) {
        throw new Error("IowaGrants.gov list page contained no usable opportunity rows.");
      }

      for (const row of rows) {
        const parsedRow = parseIowaGrantRow(row);
        if (!parsedRow) continue;
        const {
          rawId,
          title,
          agency,
          deadline: closeDate,
          applyUrl,
          isClosed,
          isRolling,
          slug,
        } = parsedRow;

        // The list page has no amounts or eligibility; the detail page states
        // both in prose. A missing or unreadable amount leaves zeros rather
        // than a guess, and a quote is kept only when the page writes one.
        let award = null;
        let eligibilityQuote = "";
        let detailRead = false;
        try {
          const detail = await fetchWithRetry(applyUrl, { attempts: 2, timeout: 20000 });
          if (detail.ok) {
            const detailText = htmlToLines(await detail.text()).join("\n");
            award = parseAwardAmountRange(detailText);
            eligibilityQuote = eligibilityQuoteFromText(detailText) ?? "";
            detailRead = true;
          }
        } catch {
          detailRead = false;
        }
        if (!detailRead) {
          // A page we could not read proves nothing either way, so leave any
          // existing row alone instead of holding or deleting it on a glitch.
          detailFailures += 1;
          continue;
        }

        const record = normalizeGrantRecord(
          {
            id: `iowagrants-${slug}`,
            pool_tier: "state_territory",
            grant_tier: "State",
            title,
            funder_name: agency,
            funder_type: "government",
            award_floor: award?.floor ?? 0,
            award_ceiling: award?.ceiling ?? 0,
            min_months_in_business: null,
            eligible_states: ["IA"],
            application_time_minutes: 120,
            deadline: closeDate || "Check IowaGrants.gov",
            open_date: null,
            close_date: isRolling ? null : closeDate,
            is_rolling: isRolling,
            cost_sharing_required: false,
            cost_sharing_percentage: null,
            eligible_entity_types: eligibilityQuote ? ["for_profit", "small_business"] : [],
            demographic_set_asides: [],
            geographic_restriction: "state",
            geographic_scope: {
              level: "state_specific",
              allowedStates: ["IA"],
              admission: { eligibilityQuote, checkedAt: nowIso },
            },
            application_method: "online_portal",
            direct_apply_url: applyUrl,
            official_application_url: applyUrl,
            portal_url: applyUrl,
            source_solicitation_url: applyUrl,
            is_free_to_apply: true,
            directory_only: false,
            summary_text: `State of Iowa opportunity listed on IowaGrants.gov under ${agency}.`,
            prerequisites: ["Iowa-eligible applicant or project", "IowaGrants.gov portal account"],
            source_system: "playwright_script",
            source_external_id: rawId || slug,
            last_synced_at: nowIso,
            updated_at: nowIso,
          },
          { isClosed },
        );

        if (
          isRepayableGrant({ id: record.id, title: record.title, summaryText: record.summary_text })
        ) {
          continue;
        }
        if (isClosed) {
          inactiveIds.push(record.id);
          upserts.push(record);
          continue;
        }
        const gate = gateGrantRow(record, { now: new Date(nowIso) });
        if (!gate.admitted) {
          if (gate.verdict === "hold") {
            held.push({
              id: record.id,
              title: record.title,
              funder: record.funder_name,
              url: record.portal_url,
              state: "IA",
              source: "playwright_script",
              reasons: gate.reasons,
            });
          } else {
            rejectedIds.push(record.id);
          }
          continue;
        }
        upserts.push(record);
      }
    } catch (err) {
      crawlFailure = err instanceof Error ? err.message : String(err);
      console.error(
        "::error::IowaGrants.gov crawl failed:",
        crawlFailure,
        "— curated Iowa programs are still synced, and the previous crawled rows are kept.",
      );
      process.exitCode = 1;
    }

    for (const item of CURATED_IOWA_GRANTS) {
      // Skip before the page check: a loan does not become a grant because its
      // official page is reachable.
      if (isRepayableGrant({ id: item.id, title: item.title })) continue;
      try {
        const { status, bodyText } = await checkCuratedPage(page, item.direct_apply_url);
        if (status >= 500 || status === 0 || (status >= 400 && status !== 404 && status !== 410)) {
          console.warn(
            `Skipping ${item.id}: official page returned HTTP ${status || "no response"}.`,
          );
          continue;
        }
        const unavailable = status === 404 || status === 410;
        const explicitlyClosed =
          deadlineHasPassed(item.deadline) ||
          /\b(program closed|applications? closed|no longer accepting applications|funding exhausted)\b/i.test(
            bodyText,
          );

        const normalizedItem = normalizeGrantRecord(
          {
            ...item,
            ...(unavailable
              ? {
                  status: "unknown",
                  directory_only: true,
                  summary_text: `${item.summary_text} The official program page returned HTTP ${status}; verify current availability before applying.`,
                }
              : {}),
            last_synced_at: nowIso,
            updated_at: nowIso,
          },
          { isClosed: explicitlyClosed },
        );

        upserts.push(normalizedItem);
        if (explicitlyClosed) inactiveIds.push(normalizedItem.id);
      } catch {
        console.warn(`Skipping ${item.id}: the official page could not be checked.`);
      }
    }
  } finally {
    if (browser) await browser.close();
  }

  const removedIds = loadRemovedGrantIds();
  for (let index = upserts.length - 1; index >= 0; index -= 1) {
    if (removedIds.has(upserts[index]?.id)) upserts.splice(index, 1);
  }
  for (let index = inactiveIds.length - 1; index >= 0; index -= 1) {
    if (removedIds.has(inactiveIds[index])) inactiveIds.splice(index, 1);
  }
  for (let index = held.length - 1; index >= 0; index -= 1) {
    if (removedIds.has(held[index]?.id)) held.splice(index, 1);
  }
  if (crawlFailure) {
    held.length = 0;
    rejectedIds.length = 0;
  }

  writeHeldState(held, {
    now: new Date(nowIso),
    admittedIds: [...new Set([...upserts.map((grant) => grant.id), ...rejectedIds])],
  });

  const crawledCount = upserts.filter((grant) => String(grant.id).startsWith("iowagrants-")).length;

  // A failed crawl must not erase a good one. Keep the previous crawled rows so
  // the directory does not shrink to only the curated list overnight.
  if (crawlFailure && crawledCount === 0 && fs.existsSync(SNAPSHOT_PATH)) {
    try {
      const previous = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, "utf8"));
      const previousCrawled = (previous?.grants ?? []).filter((grant) =>
        String(grant?.id).startsWith("iowagrants-"),
      );
      const known = new Set(upserts.map((grant) => grant.id));
      let restored = 0;
      for (const row of previousCrawled) {
        if (known.has(row.id)) continue;
        upserts.push(row);
        restored += 1;
      }
      if (restored > 0) {
        console.warn(
          `Keeping ${restored} crawled Iowa rows from the previous snapshot because this run's crawl failed.`,
        );
      }
    } catch (error) {
      console.warn(
        "Could not read the previous snapshot:",
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  writeTrackedSnapshot(SNAPSHOT_PATH, {
    syncedAt: nowIso,
    count: upserts.length,
    crawledCount,
    inactiveCount: inactiveIds.length,
    grants: upserts,
  });

  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!supabaseUrl || !serviceRoleKey) {
    recordDatabaseSyncSkipped(true);
    console.log(
      JSON.stringify({
        ok: true,
        snapshotWritten: SNAPSHOT_PATH,
        crawledCount,
        upsertedCount: upserts.length,
        inactiveMarkedCount: inactiveIds.length,
        heldCount: held.length,
        rejectedCount: rejectedIds.length,
        detailFailures,
        dbSyncSkipped: "SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set",
      }),
    );
    return;
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (upserts.length > 0) {
    const { error: upsertError } = await supabase
      .from("site_grants")
      .upsert(upserts, { onConflict: "id" });
    if (upsertError) throw new Error(`Supabase upsert failed: ${upsertError.message}`);
  }

  // Older runs wrote these rows before they were classified. Remove the known
  // IDs here too, so the stored table cannot keep serving a loan to a reader
  // that does not apply the app guard.
  const { error: cleanupError } = await supabase
    .from("site_grants")
    .delete()
    .in("id", [...REPAYABLE_PROGRAM_IDS, ...removedIds]);
  if (cleanupError) {
    throw new Error(`Supabase repayable cleanup failed: ${cleanupError.message}`);
  }

  // Rows that do not pass the strict gate (held or rejected) leave the live
  // table. Only true holds stay in the hold file.
  const heldIds = [...new Set([...held.map((entry) => entry.id), ...rejectedIds])];
  for (let index = 0; index < heldIds.length; index += 100) {
    const { error: heldError } = await supabase
      .from("site_grants")
      .delete()
      .in("id", heldIds.slice(index, index + 100));
    if (heldError) throw new Error(`Supabase held-row cleanup failed: ${heldError.message}`);
  }

  if (inactiveIds.length > 0) {
    const { error: inactiveError } = await supabase
      .from("site_grants")
      .update({ status: "closed", updated_at: nowIso })
      .in("id", inactiveIds);
    if (inactiveError) {
      throw new Error(`Supabase inactive update failed: ${inactiveError.message}`);
    }
  }

  recordDatabaseSyncSkipped(false);
  console.log(
    JSON.stringify({
      ok: true,
      snapshotWritten: SNAPSHOT_PATH,
      crawledCount,
      upsertedCount: upserts.length,
      inactiveMarkedCount: inactiveIds.length,
      heldCount: held.length,
      rejectedCount: rejectedIds.length,
      detailFailures,
      crawlFailure,
      removedRepayable: true,
    }),
  );
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
