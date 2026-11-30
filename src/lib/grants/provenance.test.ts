import { describe, expect, it } from "vitest";
import { buildProvenanceMap, CURATED_PROVENANCE_NOTE, liveProvenanceNote } from "./provenance";

describe("buildProvenanceMap", () => {
  it("tags records by the feed that returned them, not by their titles", () => {
    const map = buildProvenanceMap(
      [{ id: "360123" }, { id: "360999" }],
      [{ id: "sbir-nsf-project-phase-i" }],
    );
    expect(map.get("360123")).toBe("Grants.gov");
    expect(map.get("360999")).toBe("Grants.gov");
    expect(map.get("sbir-nsf-project-phase-i")).toBe("SBIR.gov");
    expect(map.size).toBe(3);
  });

  it("leaves untagged records out so curated programs are not claimed as live", () => {
    const map = buildProvenanceMap([], []);
    expect(map.get("site-community-development")).toBeUndefined();
    expect(map.size).toBe(0);
  });

  it("does not answer lookups with inherited object keys", () => {
    const map = buildProvenanceMap([], []);
    expect(map.get("constructor")).toBeUndefined();
    expect(map.get("toString")).toBeUndefined();
  });

  it("lets the SBIR feed win if an id somehow appears in both", () => {
    const map = buildProvenanceMap([{ id: "same" }], [{ id: "same" }]);
    expect(map.get("same")).toBe("SBIR.gov");
  });
});

describe("provenance notes", () => {
  it("names the source and the fetch timestamp", () => {
    const note = liveProvenanceNote("Grants.gov", "Nov 30, 2026 at 2:11 AM");
    expect(note).toContain("Fetched from Grants.gov at Nov 30, 2026 at 2:11 AM");
  });

  it("never implies the funder confirmed the record", () => {
    const note = liveProvenanceNote("SBIR.gov", "Nov 30, 2026 at 2:11 AM");
    expect(note).toContain("not a funder confirmation");
    expect(note).toContain("official announcement is authoritative");
    expect(note).not.toContain("verified");
  });

  it("falls back to the search run when no timestamp is available", () => {
    expect(liveProvenanceNote("Grants.gov")).toContain("when this search ran");
  });

  it("keeps the curated caveat honest", () => {
    expect(CURATED_PROVENANCE_NOTE).toContain("not a live feed");
    expect(CURATED_PROVENANCE_NOTE).toContain("funder's official page");
  });
});
