import { describe, expect, it } from "vitest";

import { grantDeadlinePassed } from "@/lib/grants";

describe("draft deadline guard", () => {
  const today = new Date(2026, 11, 11, 9, 0, 0);

  it("blocks a draft after a stated calendar deadline", () => {
    expect(grantDeadlinePassed({ deadline: "2026-12-10" }, today)).toBe(true);
    expect(grantDeadlinePassed({ deadline: "2025-01-01" }, today)).toBe(true);
  });

  it("allows the deadline day and future dates", () => {
    expect(grantDeadlinePassed({ deadline: "2026-12-11" }, today)).toBe(false);
    expect(grantDeadlinePassed({ deadline: "2027-01-15" }, today)).toBe(false);
  });

  it("does not turn descriptive or rolling deadlines into a closed date", () => {
    expect(grantDeadlinePassed({ deadline: "Rolling" }, today)).toBe(false);
    expect(grantDeadlinePassed({ deadline: "Check current cycle" }, today)).toBe(false);
    expect(grantDeadlinePassed({ deadline: "Deadline not stated" }, today)).toBe(false);
  });
});
