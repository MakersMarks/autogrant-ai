import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { directoryPrograms } from "@/lib/grants/directory";

type WatchEntry = {
  id: string;
  title: string;
  funderName: string;
  sourceUrl: string;
  checkedOn: string;
  reason: string;
  statedFacts: string;
  recheckOn: string;
};

const watchlist = JSON.parse(
  readFileSync(resolve(process.cwd(), "src/data/grant-watchlist.json"), "utf8"),
) as { note: string; programs: WatchEntry[] };

describe("the grant watchlist", () => {
  it("keeps what the funder stated and when it was read", () => {
    expect(watchlist.programs.length).toBeGreaterThan(0);
    for (const entry of watchlist.programs) {
      expect(entry.sourceUrl, entry.id).toMatch(/^https:\/\//u);
      expect(entry.checkedOn, entry.id).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
      expect(entry.recheckOn, entry.id).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
      expect(entry.reason.trim().length, entry.id).toBeGreaterThan(10);
      expect(entry.statedFacts.trim().length, entry.id).toBeGreaterThan(20);
    }
  });

  it("holds no program that is also in the live directory", () => {
    const live = new Set(directoryPrograms.map((program) => program.id));
    for (const entry of watchlist.programs) {
      expect(live.has(entry.id), entry.id).toBe(false);
    }
  });

  it("asks for a second look after the day it was checked", () => {
    for (const entry of watchlist.programs) {
      expect(entry.recheckOn > entry.checkedOn, entry.id).toBe(true);
    }
  });
});
