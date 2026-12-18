import assert from "node:assert/strict";
import test from "node:test";

import {
  dedupeFunderPages,
  discoveryRowsNotOwned,
  duplicateGroups,
  funderPageKey,
  isRemovableRow,
  ownedFunderPages,
  removeJunkPages,
} from "./funder-page-duplicates.mjs";

const row = (overrides) => ({
  id: "row",
  title: "Program",
  portal_url: "https://example.org/programs/one",
  source_system: "web_discovery",
  grant_tier: "Local",
  close_date: null,
  ...overrides,
});

test("a page another crawler owns is skipped before discovery writes it", () => {
  const owned = ownedFunderPages([
    row({
      id: "local-madison",
      source_system: "local_program_crawler",
      portal_url: "https://www.cityofmadison.com/programs/facade",
    }),
    row({
      id: "curated",
      source_system: "minority_national_curated_registry",
      portal_url: "https://example.org/programs/curated",
    }),
    row({
      id: "old-web",
      source_system: "web_discovery",
      portal_url: "https://example.org/programs/only-on-web",
    }),
    row({
      id: "homepage",
      source_system: "local_program_crawler",
      portal_url: "https://example.org/",
    }),
  ]);
  assert.ok(owned.has("cityofmadison.com/programs/facade"));
  assert.ok(owned.has("example.org/programs/curated"));
  assert.equal(owned.has("example.org/programs/only-on-web"), false);
  assert.equal(owned.has(""), false, "a homepage is never an owned page key");

  const { kept, skipped } = discoveryRowsNotOwned(
    [
      row({ id: "dupe", portal_url: "https://cityofmadison.com/programs/facade/" }),
      row({ id: "new", portal_url: "https://example.org/programs/brand-new" }),
    ],
    owned,
  );
  assert.deepEqual(
    kept.map((entry) => entry.id),
    ["new"],
  );
  assert.deepEqual(
    skipped.map((entry) => entry.id),
    ["dupe"],
  );
});

test("the same page keys equal whatever the crawler wrote", () => {
  const expected =
    "cityofmadison.com/dpced/economic-development/funding/facade-improvement-grant-program";
  assert.equal(
    funderPageKey(
      "https://www.cityofmadison.com/dpced/economic-development/funding/facade-improvement-grant-program",
    ),
    expected,
  );
  assert.equal(
    funderPageKey(
      "http://cityofmadison.com/dpced/economic-development/funding/facade-improvement-grant-program/",
    ),
    expected,
  );
  assert.equal(
    funderPageKey(
      "https://www.cityofmadison.com/dpced/economic-development/funding/facade-improvement-grant-program?utm_source=newsletter#apply",
    ),
    expected,
  );
  assert.equal(
    funderPageKey(
      "https://www.cityofmadison.com/dpced/economic-development/funding/facade-improvement-grant-program/index.html",
    ),
    expected,
  );
});

test("a homepage is not a program page and never becomes a key", () => {
  assert.equal(funderPageKey("https://www.cityofmadison.com"), "");
  assert.equal(funderPageKey("https://www.cityofmadison.com/"), "");
  assert.equal(funderPageKey("not a url"), "");
  assert.equal(funderPageKey("mailto:grants@example.org"), "");
  assert.equal(funderPageKey(null), "");
});

test("one crawler's several rows on one page are not duplicates", () => {
  // USAspending files every situation an agency funded as its own program row.
  const rows = [
    row({
      id: "discovered-arts-nsf",
      source_system: "usaspending_discovery",
      portal_url: "https://www.usaspending.gov/agency/national-science-foundation",
    }),
    row({
      id: "discovered-manufacturing-nsf",
      source_system: "usaspending_discovery",
      portal_url: "https://www.usaspending.gov/agency/national-science-foundation",
    }),
    row({
      id: "discovered-hispanic-owned-nsf",
      source_system: "usaspending_discovery",
      portal_url: "https://www.usaspending.gov/agency/national-science-foundation",
    }),
  ];
  const { resolved, unresolved } = duplicateGroups(rows);
  assert.deepEqual(resolved, []);
  assert.deepEqual(unresolved, []);
});

test("duplicate pages from the web discovery pass collapse to one row", () => {
  const first = row({
    id: "web-restaurants-example-one",
    source_system: "web_discovery",
    portal_url: "https://example.org/grants/restaurant-fund",
  });
  const second = row({
    id: "web-restaurants-example-two",
    source_system: "web_discovery",
    portal_url: "https://www.example.org/grants/restaurant-fund/",
  });
  const { resolved, unresolved } = duplicateGroups([first, second]);
  assert.deepEqual(unresolved, []);
  assert.equal(resolved.length, 1);
  assert.equal(resolved[0].keep.id, first.id);
  assert.deepEqual(
    resolved[0].drop.map((entry) => entry.id),
    [second.id],
  );
});

test("the local crawler's row wins and the discovery copy is dropped", () => {
  const web = row({
    id: "web-main-street-cityofmadison-comhttps-www-cityofmadison",
    source_system: "web_discovery",
    portal_url:
      "https://www.cityofmadison.com/dpced/economic-development/funding/facade-improvement-grant-program",
    title: "Facade Improvement Grant Program",
  });
  const local = row({
    id: "local-wi-madison-facade-improvement-facade-improvement-grant-program",
    source_system: "local_program_crawler",
    portal_url:
      "https://www.cityofmadison.com/dpced/economic-development/funding/facade-improvement-grant-program/",
    title: "Facade Improvement Grant Program",
  });
  const { resolved, unresolved } = duplicateGroups([web, local]);
  assert.deepEqual(unresolved, []);
  assert.equal(resolved.length, 1);
  assert.equal(resolved[0].keep.id, local.id);
  assert.deepEqual(
    resolved[0].drop.map((entry) => entry.id),
    [web.id],
  );
});

test("two curated rows on one page are reported, never deleted", () => {
  const first = row({ id: "local-a", source_system: "local_program_crawler", grant_tier: "Local" });
  const second = row({
    id: "state-b",
    source_system: "state_portal_crawler",
    portal_url: "https://example.org/programs/one/",
    grant_tier: "State",
  });
  const { resolved, unresolved } = duplicateGroups([first, second]);
  assert.deepEqual(resolved, []);
  assert.equal(unresolved.length, 1);
  assert.deepEqual(unresolved[0].ids.sort(), ["local-a", "state-b"]);
});

test("only discovery rows are removable", () => {
  assert.equal(isRemovableRow(row({ source_system: "web_discovery" })), true);
  assert.equal(isRemovableRow(row({ source_system: "propublica_foundations" })), true);
  assert.equal(isRemovableRow(row({ source_system: "local_program_crawler" })), false);
  assert.equal(isRemovableRow(row({ source_system: "grants.gov-bulk" })), false);
});

/** A minimal stand-in for the Supabase client: records reads, updates and deletes. */
function stubClient(rows) {
  const state = { deletes: [], updates: [] };
  const client = {
    from() {
      const builder = {
        select() {
          return builder;
        },
        neq() {
          return builder;
        },
        order() {
          return builder;
        },
        range: async (from, to) => ({ data: rows.slice(from, to + 1), error: null }),
        update(patch) {
          return {
            eq: async (column, value) => {
              state.updates.push({ column, value, patch });
              return { error: null };
            },
          };
        },
        delete() {
          return {
            in: async (column, ids) => {
              state.deletes.push({ column, ids });
              return { error: null };
            },
          };
        },
      };
      return builder;
    },
  };
  return { client, state };
}

test("the pass deletes the duplicate discovery row and keeps the curated one", async () => {
  const local = row({ id: "local-wi-madison", source_system: "local_program_crawler" });
  const web = row({ id: "web-main-street-madison" });
  const { client, state } = stubClient([local, web]);
  const result = await dedupeFunderPages(client);
  assert.equal(result.duplicateGroups, 1);
  assert.equal(result.removed, 1);
  assert.deepEqual(state.deletes, [{ column: "id", ids: [web.id] }]);
  assert.deepEqual(state.updates, []);
});

test("a dry run reports the duplicate and deletes nothing", async () => {
  const { client, state } = stubClient([
    row({ id: "local-wi-madison", source_system: "local_program_crawler" }),
    row({ id: "web-main-street-madison" }),
  ]);
  const result = await dedupeFunderPages(client, { dryRun: true });
  assert.equal(result.duplicates, 1);
  assert.equal(result.removed, 0);
  assert.deepEqual(state.deletes, []);
});

test("cleanup removes junk rows and article paths only from discovery rows", async () => {
  const rows = [
    row({
      id: "curated-news",
      source_system: "local_program_crawler",
      title: "Partnership Support",
      portal_url: "https://tnartscommission.org/news/important-grant-dates/",
    }),
    row({
      id: "discovery-news",
      source_system: "web_discovery",
      title: "Real Grant",
      portal_url: "https://example.org/news/a-grant-announcement",
    }),
    row({
      id: "privacy-page",
      source_system: "local_program_crawler",
      title: "Arts Council",
      portal_url: "https://arts.org/privacy-policy",
    }),
    row({
      id: "duplicate-article",
      source_system: "web_discovery",
      title: "Free Grant Funding When You Need It Most",
      portal_url: "https://example.org/grants",
    }),
    row({
      id: "real-grant",
      source_system: "web_discovery",
      title: "Small Business Grant",
      portal_url: "https://example.org/grant",
    }),
  ];
  const { client, state } = stubClient(rows);
  const result = await removeJunkPages(client);
  assert.equal(result.junk, 3);
  assert.equal(result.removed, 3);
  assert.deepEqual(state.deletes, [
    { column: "id", ids: ["discovery-news", "privacy-page", "duplicate-article"] },
  ]);
});
