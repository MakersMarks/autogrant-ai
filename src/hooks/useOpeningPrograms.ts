import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { directoryPrograms, type DirectoryProgram } from "@/lib/grants/directory";
import { isBusinessRelevantFederalListing } from "@/lib/grants/federal-relevance";
import { isOtherCityOnly, isOtherStateOnly } from "@/lib/grants-gov/rules";
import { mapSiteGrantsForFeed, type SiteGrantRow } from "@/lib/grants/site-grant-mapping";
import { siteGrantsQuery, todayIso } from "@/lib/grants/site-grants-query";
import { OPENING_LOOKAHEAD_DAYS } from "@/lib/grants/openings";

type Forecast = SiteGrantRow & { last_synced_at: string };

// Calendar and notifications share this list. Forecasts never enter the
// application directory, even after the estimated opening day arrives.
export function useOpeningPrograms(
  enabled: boolean,
  industry: string,
  location: string,
  state: string,
) {
  const [rows, setRows] = useState<Forecast[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    async function refresh() {
      const now = Date.now();
      const end = todayIso(new Date(now + (OPENING_LOOKAHEAD_DAYS + 2) * 86400000));
      const { data, error } = await siteGrantsQuery<Forecast>(supabase, {
        columns: "*",
        limit: 500,
        offset: 0,
        predicates: [
          { op: "eq", column: "source_system", value: "grants.gov-bulk" },
          { op: "eq", column: "status", value: "upcoming" },
          { op: "eq", column: "directory_only", value: true },
          { op: "gte", column: "open_date", value: todayIso(new Date(now - 86400000)) },
          { op: "or", value: "open_date.lt." + end },
          {
            op: "gte",
            column: "last_synced_at",
            value: new Date(now - 3 * 86400000).toISOString(),
          },
          { op: "order", column: "open_date", ascending: true },
          { op: "range", from: 0, to: 499 },
        ],
      });
      if (error) throw new Error(error.message);
      if (!disposed) setRows(data ?? []);
    }
    const load = () =>
      refresh().catch(() => {
        if (!disposed) {
          setRows([]);
          console.warn("Federal opening estimates are unavailable. Showing the checked directory.");
        }
      });
    void load();
    const timer = window.setInterval(load, 3600000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [enabled]);

  return useMemo(() => {
    if (!enabled || !rows.length) return directoryPrograms;
    const forecasts: DirectoryProgram[] = [];
    for (const row of rows) {
      const [grant] = mapSiteGrantsForFeed([row]);
      if (
        !grant ||
        grant.status === "closed" ||
        !grant.directoryOnly ||
        !grant.openDate ||
        !grant.directApplyUrl ||
        !grant.isFreeToApply ||
        !isBusinessRelevantFederalListing(grant.title, grant.summaryText, industry) ||
        isOtherStateOnly(grant.title, state) ||
        isOtherCityOnly(grant.title, location)
      )
        continue;
      forecasts.push({
        ...grant,
        openDate: grant.openDate.slice(0, 10),
        forecastOpening: true,
        checkedOn: row.last_synced_at.slice(0, 10),
        sourceUrl: grant.officialApplicationUrl || grant.directApplyUrl,
        eligibilityLine: "Forecast only. Check the published notice before applying.",
      });
    }
    return [...directoryPrograms, ...forecasts];
  }, [enabled, industry, location, state, rows]);
}
