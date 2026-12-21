import { describe, expect, it } from "vitest";
import {
  completedMonthsBetween,
  monthsInBusinessFromProfile,
  monthsSinceSavedAnswer,
  startDateForMonths,
} from "@/lib/business-age";

describe("business age", () => {
  it("counts whole calendar months, including month-end dates", () => {
    expect(
      completedMonthsBetween(
        new Date("2026-12-13T12:00:00.000Z"),
        new Date("2027-01-13T12:00:00.000Z"),
      ),
    ).toBe(1);
    expect(
      completedMonthsBetween(
        new Date("2026-12-13T12:00:00.000Z"),
        new Date("2027-01-12T12:00:00.000Z"),
      ),
    ).toBe(0);
    expect(completedMonthsBetween(new Date("2027-01-31T00:00:00Z"), new Date("2027-02-28T00:00:00Z"))).toBe(1);
  });

  it("advances saved months from the account creation date", () => {
    const row = {
      months_in_business: 1,
      created_at: "2026-12-13T15:00:00.000Z",
    };
    expect(monthsInBusinessFromProfile(row, new Date("2026-12-20T00:00:00.000Z"))).toBe(1);
    expect(monthsInBusinessFromProfile(row, new Date("2027-01-13T15:00:00.000Z"))).toBe(2);
    expect(monthsInBusinessFromProfile(row, new Date("2027-02-13T15:00:00.000Z"))).toBe(3);
  });

  it("uses a saved formation date as the start date", () => {
    expect(
      monthsInBusinessFromProfile(
        {
          formation_date: "2026-11-20",
          months_in_business: 1,
          created_at: "2026-12-13T15:00:00.000Z",
        },
        new Date("2027-01-20T00:00:00.000Z"),
      ),
    ).toBe(2);
  });

  it("leaves zero and missing values alone", () => {
    const now = new Date("2027-06-01T00:00:00.000Z");
    expect(
      monthsInBusinessFromProfile({ months_in_business: 0, created_at: "2026-12-13T00:00:00Z" }, now),
    ).toBe(0);
    expect(monthsInBusinessFromProfile({ created_at: "2026-12-13T00:00:00Z" }, now)).toBeNull();
    expect(monthsInBusinessFromProfile({ months_in_business: 4 }, now)).toBe(4);
    expect(monthsInBusinessFromProfile(null, now)).toBeNull();
  });

  it("turns a saved month count into a stable start date", () => {
    expect(startDateForMonths(1, new Date("2026-12-21T12:00:00Z"))).toBe("2026-11-21");
    expect(startDateForMonths(1, new Date("2027-03-31T12:00:00Z"))).toBe("2027-02-28");
  });

  it("advances an eligibility-screen answer from the day it was saved", () => {
    expect(monthsSinceSavedAnswer(24, "2026-12-13", new Date("2027-01-13T00:00:00Z"))).toBe(25);
    expect(monthsSinceSavedAnswer(24, undefined, new Date("2027-01-13T00:00:00Z"))).toBe(24);
    expect(monthsSinceSavedAnswer(0, "2026-12-13", new Date("2027-06-13T00:00:00Z"))).toBe(0);
  });
});
