import { describe, expect, it } from "vitest";

import { stateChangeWithoutCity } from "@/lib/location/location-edit";

describe("stateChangeWithoutCity", () => {
  it("blocks a state-only edit that would carry the old city along", () => {
    expect(stateChangeWithoutCity("Nashville, TN", { stateCode: "IA" })).toBe(true);
  });

  it("allows an edit that names the new city with the state", () => {
    expect(stateChangeWithoutCity("Nashville, TN", { city: "Davenport", stateCode: "IA" })).toBe(
      false,
    );
  });

  it("ignores edits that keep the state or touch something else", () => {
    expect(stateChangeWithoutCity("Nashville, TN", { stateCode: "TN" })).toBe(false);
    expect(stateChangeWithoutCity("Nashville, TN", {})).toBe(false);
    expect(stateChangeWithoutCity("", { stateCode: "IA" })).toBe(false);
  });
});
