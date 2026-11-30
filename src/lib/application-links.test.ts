import { describe, expect, it } from "vitest";
import { linkedApplicationTitles } from "./application-links";

const applications = [
  { grantId: "grant-a", grantTitle: "Community Grant" },
  { grantId: "grant-a", grantTitle: "Community Grant" },
  { grantId: "grant-a", grantTitle: "Community Grant (resubmission)" },
  { grantId: "grant-b", grantTitle: "Rural Grant" },
];

describe("linkedApplicationTitles", () => {
  it("returns every distinct title for the grant", () => {
    expect(linkedApplicationTitles("grant-a", applications)).toEqual([
      "Community Grant",
      "Community Grant (resubmission)",
    ]);
  });

  it("returns nothing for a missing or unmatched grant", () => {
    expect(linkedApplicationTitles(undefined, applications)).toEqual([]);
    expect(linkedApplicationTitles("grant-z", applications)).toEqual([]);
  });
});
