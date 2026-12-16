import { expect, it } from "vitest";
import { isUnifiedGrantOpen } from "@/lib/grants";
import { directoryPreviewPrograms, directoryPrograms } from "@/lib/grants/directory";
import { applyFilters, PREVIEW_BUSINESSES } from "@/lib/grants/preview-fit";

it("shows public matches only inside the application window used by the signed-in feed", () => {
  const byId = new Map(directoryPrograms.map((row) => [row.id, row]));
  const mismatches = new Set<string>();
  let displayed = 0;
  const days = [
    "2026-12-15",
    "2026-12-16",
    "2026-12-17",
    "2027-01-01",
    "2027-01-04",
    "2027-01-11",
    "2027-10-26",
  ];
  for (const today of days) {
    const rows = directoryPreviewPrograms(today);
    const noon = new Date(today + "T12:00:00Z");
    for (const business of PREVIEW_BUSINESSES) {
      for (const state of ["IA", "CA", "NY", "WA", "TX", "NH"]) {
        const { matches } = applyFilters(rows, {
          today,
          business,
          state,
          owner: "any",
          matchRequired: "any",
          fundingForm: "any",
          sort: "closing",
          closesThisMonth: false,
        });
        for (const row of matches) {
          displayed++;
          const grant = byId.get(row.id);
          if (
            !grant ||
            grant.directoryOnly ||
            !isUnifiedGrantOpen(grant, noon) ||
            (row.openDate && row.openDate > today) ||
            (row.close_date && row.close_date < today)
          ) {
            mismatches.add([today, state, business.key, row.id].join(" "));
          }
        }
      }
    }
  }
  expect(displayed).toBeGreaterThan(0);
  expect([...mismatches]).toEqual([]);
});
