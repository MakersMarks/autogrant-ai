import { test } from "node:test";
import assert from "node:assert/strict";
import { inspect, lifecycle } from "./grant-review.mjs";
import { judgeRow } from "./check-grant-sources.mjs";
import data from "../src/data/grant-directory.json" with { type: "json" };
const today = "2026-12-16";
const grant = {
  title: "Example Foundation",
  sourceUrl: "https://example.org",
  checkedOn: today,
  status: "open",
  isRolling: true,
};
const page = (status, body = grant.title) => ({ status, body });
const check = (row, read) => inspect(row, today, read, judgeRow, async () => {});
test("transient failures get one retry", async () => {
  let n = 0;
  const result = await check(grant, async () => {
    if (!n++) throw Error("timeout");
    return page(200);
  });
  assert.equal(result.attempts.length, 2);
  assert.equal(result.verdict, "ok");
  assert.equal(result.state, "rolling");
});
test("an alternate page cannot silently clear the original warning", async () => {
  const result = await check(
    { ...grant, directApplyUrl: "https://example.org/apply" },
    async (url) => page(url === grant.sourceUrl ? 403 : 200),
  );
  assert.deepEqual(
    result.attempts.map((x) => x.status),
    [403, 200],
  );
  assert.ok(result.reasons.includes("unreachable"));
});
test("nonresponses, moved links and contradictory notices stay in review", async () => {
  for (const code of [503, 404, 200]) {
    const result = await check(grant, async () =>
      page(code, grant.title + " applications are closed"),
    );
    assert.ok(result.reasons.length);
    assert.equal(result.attempts.length, code === 503 ? 2 : 1);
    assert.equal(result.state, "rolling");
  }
});
test("dates, explicit review and archival status override rolling", () => {
  for (const [fields, value] of [
    [{ closeDate: today }, "rolling"],
    [{ closeDate: "2026-12-15" }, "unverified"],
    [{ openRecursAnnually: true, closeDate: "2026-12-15" }, "recurring"],
    [{ openDate: "2027-01-01" }, "upcoming"],
    [{ status: "archived" }, "archived"],
    [{ isRolling: false, closeDate: today }, "open"],
    [{ reviewReason: "Needs confirmation" }, "unverified"],
    [{ closeDate: "2027-02-29" }, "unverified"],
  ])
    assert.equal(lifecycle({ ...grant, ...fields }, today), value);
});
test("review queue covers monthly rechecks and two-month opening boundary", async () => {
  const read = async () => page(200);
  for (const [field, date, due] of [
    ["checkedOn", "2026-11-15", true],
    ["checkedOn", "2026-11-16", false],
    ["openDate", "2027-02-14", true],
    ["openDate", "2027-02-15", false],
  ]) {
    const r = await check({ ...grant, [field]: date }, read);
    assert.equal(Boolean(r.reasons.length), due);
  }
});
test("each directory entry gets one status and manual holds cannot be open", () => {
  assert.equal(new Set(data.programs.map((r) => r.id)).size, data.programs.length);
  for (const row of data.programs) {
    const state = lifecycle(row, today);
    assert.ok(
      ["open", "rolling", "upcoming", "recurring", "unverified", "archived"].includes(state),
    );
    if (row.reviewReason) assert.equal(state, "unverified");
  }
});
