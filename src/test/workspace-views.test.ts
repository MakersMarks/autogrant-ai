import { describe, expect, it } from "vitest";

import { DEFAULT_WORKSPACE_VIEW, WORKSPACE_VIEWS, viewLabel } from "@/lib/workspace-views";

describe("workspace view names", () => {
  it("gives every page exactly one user-facing name", () => {
    const labels = WORKSPACE_VIEWS.map((view) => view.label);

    expect(new Set(labels).size).toBe(labels.length);
    expect(labels).toHaveLength(8);
  });

  it("keeps the names users could not tell apart out of the rail", () => {
    const labels = WORKSPACE_VIEWS.map((view) => view.label);

    // "Proposals" pointed at the tracker while the studio drafted proposals;
    // "Overview & Grants" pointed at the dashboard while "Grants" was a page.
    expect(labels).not.toContain("Proposals");
    expect(labels).not.toContain("Overview & Grants");
    expect(labels).not.toContain("Smart Vault");
    expect(labels).not.toContain("Tippie Studio");
  });

  it("orders the rail as the applicant's journey rather than by feature age", () => {
    expect(WORKSPACE_VIEWS.map((view) => view.key)).toEqual([
      "Dashboard",
      "Grants",
      "Profile",
      "Studio",
      "Budget",
      "Vault",
      "Tracker",
      "Settings",
    ]);
    expect(viewLabel(DEFAULT_WORKSPACE_VIEW)).toBe("Overview");
  });

  it("returns the registered label for every page key", () => {
    for (const view of WORKSPACE_VIEWS) {
      expect(viewLabel(view.key)).toBe(view.label);
    }

    expect(viewLabel("Grants")).toBe("Find grants");
    expect(viewLabel("Tracker")).toBe("Application tracker");
  });
});
