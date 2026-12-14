import { describe, expect, it } from "vitest";

import { signupRows } from "@/lib/analytics/board";

describe("signupRows", () => {
  it("lists every account newest first with its name and saved business type", () => {
    const rows = signupRows(
      [
        {
          id: "u-1",
          email: " Older@Example.com ",
          name: " Jordan Lee ",
          createdAt: "2026-12-01T10:00:00.000Z",
        },
        {
          id: "u-2",
          email: "new@example.com",
          name: "",
          createdAt: "2026-12-10T10:00:00.000Z",
        },
      ],
      [
        {
          id: "u-1",
          industry: "Bakery",
          sectorCode: "BC",
          projectName: "Jordan's Bread",
          onboarded: true,
        },
      ],
    );

    expect(rows.map((row) => row.email)).toEqual(["new@example.com", "older@example.com"]);
    expect(rows[1]!.name).toBe("Jordan Lee");
    expect(rows[1]!.industry).toBe("Bakery");
    expect(rows[1]!.onboarded).toBe(true);
  });

  it("keeps an account with no profile row and no name", () => {
    const rows = signupRows(
      [{ id: "u-3", email: "quiet@example.com", name: "", createdAt: null }],
      [],
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]!.name).toBe("");
    expect(rows[0]!.industry).toBeNull();
    expect(rows[0]!.sectorCode).toBeNull();
  });

  it("never invents a business type from an empty profile field", () => {
    const rows = signupRows(
      [{ id: "u-4", email: "blank@example.com", name: "Sam Ray", createdAt: null }],
      [
        {
          id: "u-4",
          industry: "   ",
          sectorCode: "",
          projectName: "",
          onboarded: false,
        },
      ],
    );

    expect(rows[0]!.industry).toBeNull();
    expect(rows[0]!.sectorCode).toBeNull();
    expect(rows[0]!.projectName).toBeNull();
  });
});
