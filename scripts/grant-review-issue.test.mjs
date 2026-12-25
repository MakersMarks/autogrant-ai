import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReviewIssue, upsertReviewIssue } from "./grant-review-issue.mjs";

const NOW = "2026-12-24T13:00:00.000Z";

test("merges the checker report and the lifecycle items by id", () => {
  const issue = buildReviewIssue({
    nowIso: NOW,
    lifecycle: {
      reviewItems: [
        {
          id: "row-a",
          reason: "funder page blocked the automated read (HTTP 403); confirm in a browser",
        },
        { id: "row-b", reason: "page check: unreachable (HTTP 0)" },
      ],
    },
    report: {
      reviewQueue: [
        {
          id: "row-a",
          title: "Row A Grant",
          sourceUrl: "https://example.org/a",
          reasons: ["blocked"],
        },
      ],
      dueWatchlist: [
        {
          id: "watch-1",
          title: "Watchlist Grant",
          sourceUrl: "https://example.org/w",
          recheckOn: "2026-12-24",
        },
      ],
    },
  });
  assert.equal(issue.total, 3);
  assert.equal(issue.hasItems, true);
  assert.match(issue.title, /3 items need a person/u);
  const rowALines = issue.body.split("\n").filter((line) => line.includes("row-a"));
  assert.equal(rowALines.length, 1);
  assert.match(rowALines[0], /Row A Grant/u);
  assert.match(rowALines[0], /blocked/u);
  assert.match(issue.body, /row-b/u);
  assert.match(issue.body, /Watchlist Grant/u);
  assert.match(issue.body, /watchlist review due 2026-12-24/u);
  assert.match(issue.body, /never edits, closes or deletes/u);
});

test("escapes markdown in titles and ignores unsafe URLs", () => {
  const issue = buildReviewIssue({
    nowIso: NOW,
    lifecycle: {},
    report: {
      reviewQueue: [
        {
          id: "row-c",
          title: "Grant [2026] *now*",
          sourceUrl: "javascript:alert(1)",
          reasons: ["moved"],
        },
      ],
    },
  });
  assert.match(issue.body, /Grant \\\[2026\\\] \*now\*/u);
  assert.doesNotMatch(issue.body, /javascript:/u);
});

test("reports a clean queue and closes an open issue", async () => {
  const clean = buildReviewIssue({ nowIso: NOW, lifecycle: {}, report: {} });
  assert.equal(clean.hasItems, false);
  assert.equal(clean.total, 0);
  assert.match(clean.title, /nothing needs a person/u);
  assert.match(clean.body, /Nothing needs review right now/u);

  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, method: options.method ?? "GET", body: options.body });
    if ((options.method ?? "GET") === "GET") {
      return new Response(JSON.stringify([{ number: 7, title: clean.title, body: clean.body }]), {
        status: 200,
      });
    }
    return new Response(JSON.stringify({ number: 7, state: "closed" }), { status: 200 });
  };
  const result = await upsertReviewIssue({
    repo: "owner/repo",
    token: "test-token",
    title: clean.title,
    body: clean.body,
    hasItems: false,
    fetchImpl,
  });
  assert.equal(result.action, "closed");
  assert.equal(result.number, 7);
  assert.equal(calls[1].method, "PATCH");
  assert.equal(JSON.parse(calls[1].body).state, "closed");
});

test("creates an issue when one is needed and leaves an identical one unchanged", async () => {
  const issue = buildReviewIssue({
    nowIso: NOW,
    lifecycle: { reviewItems: [{ id: "row-a", reason: "page check: unreachable" }] },
  });
  const created = [];
  const createFetch = async (url, options = {}) => {
    created.push(options.method ?? "GET");
    if ((options.method ?? "GET") === "GET") return new Response("[]", { status: 200 });
    const payload = JSON.parse(options.body);
    assert.deepEqual(payload.labels, ["grant-review"]);
    return new Response(JSON.stringify({ number: 12 }), { status: 201 });
  };
  const result = await upsertReviewIssue({
    repo: "owner/repo",
    token: "t",
    title: issue.title,
    body: issue.body,
    hasItems: true,
    fetchImpl: createFetch,
  });
  assert.equal(result.action, "created");
  assert.equal(result.number, 12);
  assert.deepEqual(created, ["GET", "POST"]);

  const unchangedFetch = async () =>
    new Response(JSON.stringify([{ number: 12, title: issue.title, body: issue.body }]), {
      status: 200,
    });
  const second = await upsertReviewIssue({
    repo: "owner/repo",
    token: "t",
    title: issue.title,
    body: issue.body,
    hasItems: true,
    fetchImpl: unchangedFetch,
  });
  assert.equal(second.action, "unchanged");
});

test("lists closed grants to research before the three-year removal", () => {
  const issue = buildReviewIssue({
    nowIso: NOW,
    today: "2026-12-24",
    lifecycle: {},
    report: {},
    programs: [
      {
        id: "old-grant",
        title: "Old Grant",
        funderName: "Old Funder",
        sourceUrl: "https://example.org/old",
        status: "closed",
        closedOn: "2024-06-01",
        closedReason: "close date passed",
      },
      {
        id: "gone-grant",
        title: "Gone Grant",
        funderName: "Gone Funder",
        sourceUrl: "https://example.org/gone",
        status: "closed",
        closedOn: "2026-12-01",
        closedReason: "funder page says the program is closed for good (discontinued)",
        closureType: "permanent",
      },
      {
        id: "open-grant",
        title: "Open Grant",
        sourceUrl: "https://example.org/open",
        status: "open",
      },
    ],
  });
  assert.equal(issue.total, 2);
  assert.match(issue.body, /Closed grants to research \(2\)/u);
  assert.match(issue.body, /Old Grant/u);
  assert.match(issue.body, /Gone Grant/u);
  assert.match(issue.body, /closed for good/u);
  assert.doesNotMatch(issue.body, /Open Grant/u);
});
