import assert from "node:assert/strict";
import test from "node:test";

import { buildWeeklyNotice } from "./weekly-grant-notice.mjs";

const NOW = new Date("2026-12-28T18:15:00.000Z");

function row(overrides) {
  return {
    id: "row-1",
    title: "Main Street Grant",
    funder_name: "City Fund",
    source_system: "local_program_crawler",
    status: "open",
    close_date: "2027-03-01T00:00:00.000Z",
    deadline: "2027-03-01",
    is_rolling: false,
    directory_only: false,
    award_floor: 0,
    award_ceiling: 5000,
    portal_url: "https://city.example/grant",
    created_at: "2026-12-27T10:00:00.000Z",
    ...overrides,
  };
}

test("lists only the rows not seen by the previous notice", () => {
  const notice = buildWeeklyNotice({
    rows: [row({ id: "old" }), row({ id: "new", title: "New Grant" })],
    previousSeenIds: ["old"],
    now: NOW,
    hold: { held: [{ id: "a" }] },
    targets: { gaps: [{ area: "state", state: "IA", need: 8 }] },
    nationalReport: { checked: 2, upserted: 2, failed: [] },
  });
  assert.equal(notice.newRows.length, 1);
  assert.equal(notice.newRows[0].id, "new");
  assert.match(notice.body, /New Grant/u);
  assert.match(notice.body, /Rows added since the last notice: 1/u);
  assert.match(notice.body, /Held candidates: 1/u);
  assert.match(notice.body, /IA 8/u);
  assert.match(notice.body, /National program check: 2 checked, 2 imported, 0 failed/u);
  assert.deepEqual(notice.state.seenIds, ["new", "old"]);
});

test("a quiet week says no rows were added and keeps every seen id", () => {
  const notice = buildWeeklyNotice({
    rows: [row({ id: "old" })],
    previousSeenIds: ["old"],
    now: NOW,
  });
  assert.equal(notice.newRows.length, 0);
  assert.match(notice.body, /No new grant rows were added since the last notice\./u);
  assert.deepEqual(notice.state.seenIds, ["old"]);
});

test("the first notice lists rows created in the last 7 days", () => {
  const notice = buildWeeklyNotice({
    rows: [
      row({ id: "recent", created_at: "2026-12-26T10:00:00.000Z" }),
      row({ id: "older", created_at: "2026-11-01T10:00:00.000Z" }),
    ],
    previousSeenIds: null,
    now: NOW,
  });
  assert.deepEqual(
    notice.newRows.map((item) => item.id),
    ["recent"],
  );
  assert.match(notice.body, /first notice/u);
});
