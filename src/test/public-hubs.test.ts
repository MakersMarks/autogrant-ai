import { describe, expect, it } from "vitest";
import { directoryPreviewPrograms, directoryUpdatedAt } from "@/lib/grants/directory";
import {
  MIN_LEAD_ROWS,
  PUBLIC_HUBS,
  hubBySlug,
  hubGroups,
  hubLeadRows,
  hubOpenRows,
  hubRouteAction,
  publishedHubs,
  publicHubPaths,
  stateHubFor,
  stateHubGroups,
  stateHubs,
  stateMapData,
  stateRouteAction,
} from "@/lib/grants/public-hubs";
import { businessFor, regionFor, restrictionLine, tradeFits } from "@/lib/grants/preview-fit";
import type { PreviewProgram } from "@/lib/grants/preview-ranking";
import { isConfirmedOpenOpportunity } from "@/lib/grants/opportunity-status";

/** The date the directory itself was last checked, so the counts are stable. */
const TODAY = directoryUpdatedAt.slice(0, 10);

describe("public grant hubs", () => {
  it("publishes a page only when it has programs of its own", () => {
    for (const hub of PUBLIC_HUBS) {
      const lead = hubLeadRows(hub, TODAY);
      const groups = hubGroups(hub, TODAY);
      if (lead.length < MIN_LEAD_ROWS) {
        expect(groups, hub.slug).toEqual([]);
      } else {
        expect(groups.length, hub.slug).toBeGreaterThan(0);
        expect(groups[0]!.rows.length, hub.slug).toBeGreaterThanOrEqual(MIN_LEAD_ROWS);
      }
    }
  });

  it("lists every published page in the sitemap paths, and no page twice", () => {
    const paths = publicHubPaths(TODAY);
    expect(new Set(paths).size).toBe(paths.length);
    for (const path of paths) expect(path.startsWith("/grants")).toBe(true);
    expect(paths).toContain("/grants");
    for (const hub of publishedHubs(TODAY)) expect(paths).toContain(`/grants/${hub.slug}`);
    for (const state of stateHubs(TODAY)) {
      expect(paths).toContain(`/grants/state/${state.slug}`);
    }
    for (const hub of PUBLIC_HUBS) {
      if (!hubGroups(hub, TODAY).length) {
        expect(paths).not.toContain(`/grants/${hub.slug}`);
      }
    }
  });

  it("never puts a program set aside for another owner group on an owner page", () => {
    // Hiring Our Heroes closed on December 15, 2026. Other rows still must not
    // leak onto the women-owned page, including on a day that row was open.
    const women = PUBLIC_HUBS.find((hub) => hub.slug === "women-owned")!;
    for (const day of ["2026-12-15", TODAY]) {
      const womenIds = new Set(hubLeadRows(women, day).map((row) => row.id));
      const veteranOnly = directoryPreviewPrograms(day).filter(
        (row) =>
          (row.set_asides ?? []).includes("veteran_owned") &&
          !(row.set_asides ?? []).some((tag) => /women|woman/i.test(tag)),
      );
      for (const row of veteranOnly) expect(womenIds.has(row.id)).toBe(false);
    }
    // A newly checked veteran-only grant must land on the veteran page, never
    // on the women-owned page, even when its own text names no group.
    const openRow = directoryPreviewPrograms(TODAY).find(
      (row) => isConfirmedOpenOpportunity(row) && (row.set_asides ?? []).length === 0,
    );
    if (!openRow) throw new Error("Expected an open preview row with no set-aside.");
    const veteranOnlyRow: PreviewProgram = {
      ...openRow,
      id: "test-veteran-only-grant",
      title: "Main Street small business grant",
      summary_text: "A grant for small business owners.",
      eligibility_line: "Small businesses in the United States.",
      keywords: [],
      set_asides: ["veteran_owned"],
      demographic_match: "any",
    };
    const veteran = PUBLIC_HUBS.find((hub) => hub.slug === "veteran-owned")!;
    const rows = [...directoryPreviewPrograms(TODAY), veteranOnlyRow];
    expect(hubLeadRows(veteran, TODAY, rows).map((row) => row.id)).toContain(
      "test-veteran-only-grant",
    );
    expect(hubLeadRows(women, TODAY, rows).map((row) => row.id)).not.toContain(
      "test-veteran-only-grant",
    );
  });

  it("keeps only programs whose own text names the trade", () => {
    const childcare = PUBLIC_HUBS.find((hub) => hub.slug === "childcare-and-education")!;
    const rows = hubLeadRows(childcare, TODAY);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      const text = `${row.title} ${row.summary_text ?? ""} ${row.eligibility_line ?? ""}`;
      expect(/child ?care|daycare|preschool|early childhood/iu.test(text), row.title).toBe(true);
    }
  });

  it("keeps every microgrant at or under $25,000", () => {
    const micro = PUBLIC_HUBS.find((hub) => hub.slug === "microgrants")!;
    const rows = hubLeadRows(micro, TODAY);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.amount_max ?? 0).toBeGreaterThan(0);
      expect(row.amount_max ?? 0).toBeLessThanOrEqual(25_000);
    }
  });

  it("gives the second list only programs open to any small business", () => {
    for (const hub of PUBLISHED_WITH_OPEN_LIST(TODAY)) {
      const open = hubOpenRows(hub, TODAY);
      for (const row of open.rows) {
        expect(restrictionLine(row), `${hub.slug}: ${row.title}`).toBeNull();
        expect(regionFor(row).scope, `${hub.slug}: ${row.title}`).toBe("nationwide");
      }
    }
  });

  it("shows all 50 states on the map and uses checked state-specific counts", () => {
    const map = stateMapData(TODAY);
    expect(map).toHaveLength(50);
    expect(new Set(map.map((state) => state.code)).size).toBe(50);
    const pages = new Set(stateHubs(TODAY).map((state) => state.code));
    for (const state of map) {
      expect(state.statePrograms).toBeGreaterThanOrEqual(0);
      expect(state.nationalPrograms).toBeGreaterThan(0);
      expect(state.hasPage).toBe(state.statePrograms > 0);
      expect(state.hasPage).toBe(pages.has(state.code));
    }
  });

  it("publishes a state page only where a checked program names that state", () => {
    const states = stateHubs(TODAY);
    expect(states.length).toBeGreaterThan(0);
    for (const state of states) {
      expect(state.statePrograms).toBeGreaterThan(0);
      expect(stateHubFor(state.slug)?.code).toBe(state.code);
      const groups = stateHubGroups(state.code, TODAY);
      expect(groups.length).toBeGreaterThan(0);
      const inState = groups.find((group) => group.key === "in-state");
      expect(inState, state.code).toBeTruthy();
      for (const row of inState!.rows) {
        const region = regionFor(row);
        expect(region.states).toContain(state.code);
      }
      const national = groups.find((group) => group.key === "national");
      for (const row of national?.rows ?? []) {
        expect(regionFor(row).scope).toBe("nationwide");
      }
    }
  });

  it("counts only verified open opportunities on the state map", () => {
    const base = directoryPreviewPrograms(TODAY).find((row) => isConfirmedOpenOpportunity(row))!;
    const verified: PreviewProgram = {
      ...base,
      id: "verified-ia",
      states: ["IA"],
      region: { scope: "state", states: ["IA"] },
      opportunity_status: "open",
      opportunity_verified: true,
      opportunity_missing: [],
    };
    const unknown: PreviewProgram = {
      ...verified,
      id: "unknown-ia",
      opportunity_status: "unknown",
      opportunity_verified: false,
      opportunity_missing: ["deadline"],
    };
    const map = stateMapData(TODAY, [verified, unknown]);
    const iowa = map.find((state) => state.code === "IA")!;
    const wyoming = map.find((state) => state.code === "WY")!;
    expect(iowa.statePrograms).toBe(1);
    expect(iowa.nationalPrograms).toBe(0);
    expect(iowa.hasPage).toBe(true);
    expect(wyoming.statePrograms).toBe(0);
    expect(wyoming.hasPage).toBe(false);
    expect(stateHubs(TODAY, [verified, unknown]).map((state) => state.code)).toEqual(["IA"]);
    expect(stateHubGroups("IA", TODAY, [verified, unknown])[0]?.rows.map((row) => row.id)).toEqual([
      "verified-ia",
    ]);
  });

  it("gives every hub one address", () => {
    const slugs = PUBLIC_HUBS.map((hub) => hub.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it("builds a page for a trade that no hand-written hub covers", () => {
    const manufacturing = hubBySlug("manufacturing");
    expect(manufacturing, "manufacturing hub").toBeTruthy();
    expect(manufacturing?.generated).toBe(true);
    expect(manufacturing?.kind).toBe("industry");
    expect(manufacturing?.trades).toEqual(["manufacturing"]);
  });

  it("publishes an automatic trade page once its trade has enough checked programs", () => {
    const generated = publishedHubs(TODAY).filter(
      (hub) => hub.generated === true && hub.kind === "industry",
    );
    expect(generated.length).toBeGreaterThan(0);
    for (const hub of generated) {
      expect(hubLeadRows(hub, TODAY).length).toBeGreaterThanOrEqual(MIN_LEAD_ROWS);
    }
  });

  it("keeps an automatic trade page to programs that name the trade", () => {
    for (const hub of PUBLIC_HUBS.filter((item) => item.generated && item.kind === "industry")) {
      const pattern = hub.leadPattern;
      expect(pattern, hub.slug).toBeTruthy();
      for (const row of hubLeadRows(hub, TODAY)) {
        const text = `${row.title} ${row.summary_text ?? ""} ${row.eligibility_line ?? ""} ${(row.keywords ?? []).join(" ")}`;
        expect(pattern!.test(text), `${hub.slug}: ${row.title}`).toBe(true);
        for (const key of hub.trades ?? []) {
          expect(tradeFits(row, businessFor(key)), `${hub.slug}: ${row.title}`).toBe(true);
        }
      }
    }
  });

  it("redirects a known but thin hub to /grants and keeps unknown slugs as 404", () => {
    expect(hubRouteAction("not-a-real-hub", TODAY)).toBe("not-found");
    expect(stateRouteAction("ZZ", TODAY)).toBe("not-found");
    for (const hub of PUBLIC_HUBS) {
      expect(hubRouteAction(hub.slug, TODAY)).toBe(
        hubGroups(hub, TODAY).length ? "page" : "redirect",
      );
    }
    expect(hubRouteAction("women-owned", TODAY)).toBe(
      hubGroups(hubBySlug("women-owned")!, TODAY).length ? "page" : "redirect",
    );
    for (const state of stateHubs(TODAY)) {
      expect(stateRouteAction(state.slug, TODAY)).toBe(
        stateHubGroups(state.code, TODAY).length ? "page" : "redirect",
      );
    }
  });

  it("keeps a state page off the list when nobody has checked that state", () => {
    const checked = new Set(stateHubs(TODAY).map((state) => state.code));
    const unchecked = ["MS", "WY", "VT"].filter((code) => !checked.has(code));
    expect(unchecked.length).toBeGreaterThan(0);
    for (const code of unchecked) {
      expect(stateHubGroups(code, TODAY).some((group) => group.key === "in-state")).toBe(false);
    }
  });
});

function PUBLISHED_WITH_OPEN_LIST(today: string) {
  return publishedHubs(today).filter((hub) => hub.kind !== "amount");
}
