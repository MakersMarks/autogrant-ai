import { describe, expect, it } from "vitest";
import {
  supportDirectories,
  supportDirectoriesUpdatedAt,
} from "@/components/marketing/SupportDirectories";

describe("free help directory", () => {
  it("holds the SBA and MBDA networks the founder asked for", () => {
    const ids = supportDirectories.map((entry) => entry.id);
    expect(ids).toContain("sba-local-assistance");
    expect(ids).toContain("mbda-business-centers");
    expect(ids).toContain("sba-sbdc");
    expect(ids).toContain("apex-accelerators");
  });

  it("gives every row an official link, a read date and a cost", () => {
    for (const entry of supportDirectories) {
      expect(entry.url, entry.id).toMatch(/^https:\/\//);
      expect(entry.checkedOn, entry.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(entry.cost, entry.id).toMatch(/free/i);
      expect(entry.what.length, entry.id).toBeGreaterThan(20);
      expect(entry.who.length, entry.id).toBeGreaterThan(5);
    }
    expect(supportDirectoriesUpdatedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("does not present any row as an award", () => {
    for (const entry of supportDirectories) {
      const text = `${entry.what} ${entry.cost}`.toLowerCase();
      expect(text, entry.id).not.toMatch(/\$\d/);
      expect("awardCeiling" in entry, entry.id).toBe(false);
    }
  });
});
