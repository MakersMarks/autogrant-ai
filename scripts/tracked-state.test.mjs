// Run with Node 22.18+ or Node 24: node --test scripts/tracked-state.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  syncStatusOutcomesChanged,
  trackedContentChanged,
  writeTrackedSnapshot,
} from "./tracked-state.mjs";

test("crawler snapshots ignore timestamp stamps but keep grant facts", () => {
  const snapshot = {
    syncedAt: "2026-12-24T03:00:00.000Z",
    count: 1,
    grants: [
      {
        id: "iowa-1",
        title: "Example Grant",
        close_date: "2027-01-01T00:00:00.000Z",
        last_synced_at: "2026-12-24T03:00:00.000Z",
        updated_at: "2026-12-24T03:00:00.000Z",
      },
    ],
  };
  const stamped = {
    ...snapshot,
    syncedAt: "2026-12-25T03:00:00.000Z",
    grants: [
      {
        ...snapshot.grants[0],
        last_synced_at: "2026-12-25T03:00:00.000Z",
        updated_at: "2026-12-25T03:00:00.000Z",
      },
    ],
  };
  assert.equal(trackedContentChanged(snapshot, stamped), false);
  assert.equal(trackedContentChanged(null, snapshot), true);
  assert.equal(trackedContentChanged(snapshot, { ...snapshot, count: 2 }), true);
  assert.equal(
    trackedContentChanged(snapshot, {
      ...snapshot,
      grants: [{ ...snapshot.grants[0], title: "Changed title" }],
    }),
    true,
  );
  assert.equal(
    trackedContentChanged(snapshot, {
      ...snapshot,
      grants: [{ ...snapshot.grants[0], close_date: "2027-02-01T00:00:00.000Z" }],
    }),
    true,
  );
});

test("local crawl run counts and embedded check dates alone are not a snapshot change", () => {
  const local = {
    syncedAt: "2026-12-24T03:00:00.000Z",
    skippedNotDue: 0,
    rows: 1,
    dated: 1,
    withAmount: 1,
    review: 0,
    reviewItems: [],
    sources: {
      "wi-madison": {
        count: 1,
        rows: [
          {
            id: "local-wi-madison-facade",
            award_ceiling: 50000,
            summary_text:
              "Live page checked 2026-12-24: Facade grant. deadline and amount read from the funder's page on 2026-12-24 — closes 2027-01-01.",
            updated_at: "2026-12-24T03:00:00.000Z",
          },
        ],
      },
    },
  };
  const nextDay = {
    ...local,
    syncedAt: "2026-12-25T03:00:00.000Z",
    skippedNotDue: 24,
    rows: 2,
    dated: 2,
    withAmount: 2,
    sources: {
      "wi-madison": {
        count: 1,
        rows: [
          {
            ...local.sources["wi-madison"].rows[0],
            summary_text:
              "Live page checked 2026-12-25: Facade grant. deadline and amount read from the funder's page on 2026-12-25 — closes 2027-01-01.",
            updated_at: "2026-12-25T03:00:00.000Z",
          },
        ],
      },
    },
  };
  const options = {
    ignoreKeys: ["skippedNotDue", "rows", "dated", "withAmount", "review"],
    ignoreText: [
      /Live page checked \d{4}-\d{2}-\d{2}:/g,
      /read from the funder's page on \d{4}-\d{2}-\d{2}/g,
    ],
  };
  assert.equal(trackedContentChanged(local, nextDay, options), false);
  const amountChanged = {
    ...nextDay,
    sources: {
      "wi-madison": {
        count: 1,
        rows: [{ ...nextDay.sources["wi-madison"].rows[0], award_ceiling: 25000 }],
      },
    },
  };
  assert.equal(trackedContentChanged(local, amountChanged, options), true);
  const reviewChanged = {
    ...nextDay,
    reviewItems: [{ id: "wi-madison", reason: "kept previous rows", keptRows: 1 }],
  };
  assert.equal(trackedContentChanged(local, reviewChanged, options), true);
});

test("writeTrackedSnapshot writes on content change and skips timestamp-only runs", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tracked-state-"));
  try {
    const file = path.join(dir, "snapshot.json");
    const first = {
      syncedAt: "2026-12-24T03:00:00.000Z",
      grants: [{ id: "a", title: "First", updated_at: "2026-12-24T03:00:00.000Z" }],
    };
    assert.equal(writeTrackedSnapshot(file, first), true);
    const before = fs.readFileSync(file, "utf8");
    assert.equal(
      writeTrackedSnapshot(file, {
        syncedAt: "2026-12-25T03:00:00.000Z",
        grants: [{ id: "a", title: "First", updated_at: "2026-12-25T03:00:00.000Z" }],
      }),
      false,
    );
    assert.equal(fs.readFileSync(file, "utf8"), before);
    assert.equal(
      writeTrackedSnapshot(file, {
        syncedAt: "2026-12-26T03:00:00.000Z",
        grants: [{ id: "a", title: "Second", updated_at: "2026-12-26T03:00:00.000Z" }],
      }),
      true,
    );
    assert.match(fs.readFileSync(file, "utf8"), /"title": "Second"/u);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("sync status changes only when an outcome changes", () => {
  const previous = {
    syncedAt: "2026-12-24T03:08:10Z",
    outcomes: { iowa: "success", states: "success" },
  };
  assert.equal(
    syncStatusOutcomesChanged(previous, {
      syncedAt: "2026-12-25T16:40:00Z",
      outcomes: { iowa: "success", states: "success" },
    }),
    false,
  );
  assert.equal(
    syncStatusOutcomesChanged(previous, {
      syncedAt: "2026-12-25T16:40:00Z",
      outcomes: { iowa: "success", states: "failure" },
    }),
    true,
  );
  assert.equal(syncStatusOutcomesChanged(null, previous), true);
  assert.equal(syncStatusOutcomesChanged({}, previous), true);
});
