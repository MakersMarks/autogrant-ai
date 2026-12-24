import { describe, expect, it } from "vitest";
import { computePublicDirectoryRulesHash } from "../../scripts/public-directory-rules-hash.mjs";
import {
  isSnapshotRowExpired,
  mapExpiredRows,
  publicDirectorySnapshot,
  snapshotCheckedDate,
  snapshotFederalRows,
  snapshotHubFor,
  snapshotHubGroups,
  snapshotHubPaths,
  snapshotHubs,
  snapshotIndexData,
  snapshotIsKnownHub,
  snapshotPublishedHubs,
  snapshotStateFor,
  snapshotStateGroups,
  snapshotStateHubList,
  snapshotStates,
  snapshotTodayNow,
} from "@/lib/grants/public-directory-snapshot";
import {
  PUBLIC_HUBS,
  hubGroups,
  publicHubPaths,
  publishedHubs,
  stateHubGroups,
  stateHubs,
  stateMapData,
  type HubGroup,
} from "@/lib/grants/public-hubs";

const SNAP_DAY = publicDirectorySnapshot.today;
const rowsById = new Map(publicDirectorySnapshot.rows.map((row) => [row.id, row]));

function storedGroups(groups: readonly HubGroup[]) {
  return groups.map((group) => ({
    key: group.key,
    heading: group.heading,
    note: group.note,
    rowIds: group.rows.map((row) => row.id),
    ...(group.truncated ? { truncated: true } : {}),
  }));
}

describe("prebuilt public directory snapshot", () => {
  it("was built from the current public directory rules", () => {
    expect(publicDirectorySnapshot.version).toBe(1);
    expect(SNAP_DAY).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
    expect(Number.isNaN(Date.parse(publicDirectorySnapshot.generatedAt))).toBe(false);
    expect(publicDirectorySnapshot.rulesHash).toBe(computePublicDirectoryRulesHash());
  });

  it("stores valid row references on every hub and state page", () => {
    expect(rowsById.size).toBe(publicDirectorySnapshot.rows.length);
    expect(publicDirectorySnapshot.rows.length).toBeGreaterThan(0);
    expect(publicDirectorySnapshot.states).toHaveLength(50);
    expect(snapshotHubs().length).toBeGreaterThan(0);
    const paths = snapshotHubPaths(SNAP_DAY);
    expect(paths).toContain("/grants");
    expect(new Set(paths).size).toBe(paths.length);
    for (const hub of snapshotHubs()) {
      expect(snapshotIsKnownHub(hub.slug)).toBe(true);
      expect(snapshotHubFor(hub.slug)?.slug).toBe(hub.slug);
      const groups = publicDirectorySnapshot.hubPages[hub.slug];
      expect(groups?.length).toBeGreaterThan(0);
      expect(hub.count).toBe((groups ?? []).reduce((total, group) => total + group.rowIds.length, 0));
      for (const group of groups ?? []) {
        for (const id of group.rowIds) expect(rowsById.has(id), `${hub.slug}: ${id}`).toBe(true);
      }
      expect(paths).toContain(`/grants/${hub.slug}`);
    }
    for (const [code, groups] of Object.entries(publicDirectorySnapshot.statePages)) {
      const state = publicDirectorySnapshot.states.find((item) => item.code === code);
      expect(state, code).toBeDefined();
      expect(snapshotStateFor(state?.slug ?? "")?.code).toBe(code);
      for (const group of groups) {
        for (const id of group.rowIds) expect(rowsById.has(id), `${code}: ${id}`).toBe(true);
      }
    }
    for (const slug of PUBLIC_HUBS.map((hub) => hub.slug)) {
      expect(publicDirectorySnapshot.knownHubSlugs).toContain(slug);
    }
  });

  it("reproduces the hub and state pages from the stored rows on the build day", () => {
    const pureHubs = publishedHubs(SNAP_DAY, publicDirectorySnapshot.rows);
    expect(snapshotHubs().map((hub) => hub.slug)).toEqual(pureHubs.map((hub) => hub.slug));
    for (const hub of pureHubs) {
      expect(publicDirectorySnapshot.hubPages[hub.slug]).toEqual(
        storedGroups(hubGroups(hub, SNAP_DAY, publicDirectorySnapshot.rows)),
      );
    }

    const pureStates = stateMapData(SNAP_DAY, publicDirectorySnapshot.rows);
    expect(publicDirectorySnapshot.states).toEqual(pureStates);
    for (const state of pureStates) {
      expect(publicDirectorySnapshot.statePages[state.code] ?? []).toEqual(
        storedGroups(stateHubGroups(state.code, SNAP_DAY, publicDirectorySnapshot.rows)),
      );
    }

    const pureStateList = stateHubs(SNAP_DAY, publicDirectorySnapshot.rows);
    expect(snapshotStateHubList(SNAP_DAY)).toEqual(pureStateList);
    expect(snapshotHubPaths(SNAP_DAY)).toEqual(
      publicHubPaths(SNAP_DAY, publicDirectorySnapshot.rows),
    );
  });

  it("serves page groups from the snapshot without the old hub builder", () => {
    expect(snapshotTodayNow(new Date(`${SNAP_DAY}T12:00:00.000Z`))).toBe(SNAP_DAY);
    for (const hub of snapshotHubs()) {
      const groups = snapshotHubGroups(hub.slug, SNAP_DAY);
      expect(groups?.length).toBeGreaterThan(0);
      expect((groups ?? []).reduce((total, group) => total + group.rows.length, 0)).toBe(hub.count);
    }
    expect(snapshotHubGroups("not-a-real-hub", SNAP_DAY)).toBeNull();
    expect(snapshotHubFor("not-a-real-hub")).toBeNull();
    expect(snapshotStateFor("not-a-state")).toBeNull();

    const index = snapshotIndexData(SNAP_DAY);
    expect(index.hubs).toHaveLength(snapshotHubs().length);
    expect(index.states).toHaveLength(50);
    expect(index.checkedDate).toBe(snapshotCheckedDate());
    expect(index.totalOpen).toBe(publicDirectorySnapshot.totalOpen);
  });

  it("expires a dated open row after its close date and keeps rolling rows", () => {
    const openDated = publicDirectorySnapshot.rows.find(
      (row) =>
        row.opportunity_status === "open" && row.opportunity_verified === true && row.close_date,
    );
    expect(openDated).toBeDefined();
    const after = mapExpiredRows(publicDirectorySnapshot.rows, "2999-01-01");
    const sameDay = after.find((row) => row.id === openDated!.id)!;
    expect(sameDay.opportunity_status).toBe("closed");
    expect(sameDay.opportunity_verified).toBe(false);
    expect(isSnapshotRowExpired(openDated!, "2999-01-01")).toBe(true);
    expect(isSnapshotRowExpired(openDated!, SNAP_DAY)).toBe(false);
    expect(
      isSnapshotRowExpired({ close_date: null, is_rolling: true, deadline_detail: null }, "2999-01-01"),
    ).toBe(false);
    expect(
      snapshotFederalRows("2999-01-01").every(
        (row) => !row.close_date || isSnapshotRowExpired(row, "2999-01-01"),
      ),
    ).toBe(true);
  });

  it("drops dated rows from pages, index and sitemap after they expire", () => {
    const future = "2999-01-01";
    for (const hub of snapshotHubs()) {
      for (const group of snapshotHubGroups(hub.slug, future) ?? []) {
        for (const row of group.rows) expect(isSnapshotRowExpired(row, future)).toBe(false);
      }
    }
    for (const state of publicDirectorySnapshot.states) {
      for (const group of snapshotStateGroups(state.code, future) ?? []) {
        for (const row of group.rows) expect(isSnapshotRowExpired(row, future), state.code).toBe(false);
      }
    }

    const paths = snapshotHubPaths(future);
    expect(paths).toContain("/grants");
    for (const path of paths) {
      if (path === "/grants") continue;
      if (path.startsWith("/grants/state/")) {
        const state = snapshotStateFor(path.slice("/grants/state/".length));
        expect(state, path).toBeTruthy();
        const groups = snapshotStateGroups(state!.code, future) ?? [];
        expect(
          groups.some((group) => group.key === "in-state" && group.rows.length > 0),
          path,
        ).toBe(true);
      } else {
        const hub = snapshotHubFor(path.slice("/grants/".length));
        expect(hub, path).toBeTruthy();
        expect((snapshotHubGroups(hub!.slug, future) ?? []).length, path).toBeGreaterThan(0);
      }
    }

    const index = snapshotIndexData(future);
    expect(index.hubs.length).toBeGreaterThan(0);
    for (const hub of index.hubs) {
      const groups = snapshotHubGroups(hub.slug, future) ?? [];
      expect(hub.count).toBeGreaterThan(0);
      expect(hub.count).toBe(groups.reduce((total, group) => total + group.rows.length, 0));
    }
    for (const state of snapshotStateHubList(future)) {
      expect(paths).toContain(`/grants/state/${state.slug}`);
    }
  });

  it("recomputes state map counts and published hubs from today's rows", () => {
    const future = "2999-01-01";
    const pureStates = stateMapData(
      future,
      mapExpiredRows(publicDirectorySnapshot.rows, future),
    );
    const index = snapshotIndexData(future);
    expect(index.states).toEqual(pureStates);
    expect(snapshotStates(future)).toEqual(pureStates);
    // A stored build-day count must never outlive the row it counted.
    expect(
      index.states.some((state, position) => {
        const stored = publicDirectorySnapshot.states[position];
        return !stored || stored.statePrograms !== state.statePrograms;
      }),
    ).toBe(true);
    for (const state of index.states) {
      expect(state.hasPage).toBe(state.statePrograms > 0);
      const inState = (snapshotStateGroups(state.code, future) ?? []).find(
        (group) => group.key === "in-state",
      );
      expect(inState?.rows.length ?? 0, state.code).toBe(state.statePrograms);
    }
    expect(snapshotPublishedHubs(future).map((hub) => hub.slug)).toEqual(
      index.hubs.map((hub) => hub.slug),
    );
  });
});
