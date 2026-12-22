import { describe, expect, it } from "vitest";

import {
  deadlineInstantPassed,
  deadlineRepeatText,
  deadlineTimeText,
  extractDeadlineDetail,
  normalizeDeadlineDetail,
  resolveDeadlineDetail,
  storableDeadlineDetail,
} from "@/lib/grants/deadline-detail";
import { directoryPreviewPrograms, directoryPrograms } from "@/lib/grants/directory";
import { closeLabel } from "@/lib/grants/preview-fit";
import { isUnifiedGrantOpen } from "@/lib/grants";

describe("exact deadline time and time zone", () => {
  it("reads the stated time and zone without guessing a missing zone", () => {
    const eastern = extractDeadlineDetail("Submissions close January 14, 2027 at 5 p.m. Eastern.");
    expect(eastern.time).toBe("5 p.m.");
    expect(eastern.timeZone).toBe("Eastern");
    expect(deadlineTimeText(eastern)).toBe("5 p.m. Eastern");

    const noZone = extractDeadlineDetail(
      "Applications are open now and close January 10, 2027 at 11:59 p.m.",
    );
    expect(noZone.time).toBe("11:59 p.m.");
    expect(noZone.timeZone).toBeUndefined();
    expect(deadlineTimeText(noZone)).toBe("11:59 p.m. (time zone not stated)");
  });

  it("handles noon, 24-hour-looking 12:00 PM, compact 5pm and local time", () => {
    expect(extractDeadlineDetail("Apply by noon Central on January 15, 2027.").time).toBe("noon");
    expect(extractDeadlineDetail("Apply by noon Central on January 15, 2027.").timeZone).toBe(
      "Central",
    );
    expect(extractDeadlineDetail("Open until December 11, 2026 at 12:00 PM").time).toBe(
      "12:00 p.m.",
    );
    expect(
      extractDeadlineDetail("Open November 23 to December 23, 2026 at 5pm Pacific"),
    ).toMatchObject({
      time: "5 p.m.",
      timeZone: "Pacific",
    });
    expect(extractDeadlineDetail("Closes May 1 at 5 p.m. local time").timeZone).toBe("local time");
  });

  it("ignores an opening time and reads the closing time", () => {
    const detail = extractDeadlineDetail(
      "Applications open at 9 a.m. Eastern on January 5, 2027 and close at 5 p.m. Eastern on February 2, 2027.",
    );
    expect(detail.time).toBe("5 p.m.");
    expect(detail.timeZone).toBe("Eastern");
  });

  it("never hides two conflicting times for the same deadline", () => {
    const detail = extractDeadlineDetail(
      "Apply by December 17, 2026 at 11:59 p.m. ET; the page header lists December 18, 2026 at 4 a.m.",
    );
    expect(detail.time).toBe("11:59 p.m.");
    expect(detail.timeZone).toBe("Eastern");
    expect(detail.conflictingTimes).toEqual(["4 a.m."]);
    expect(deadlineTimeText(detail)).toContain("also lists 4 a.m.");
    expect(deadlineTimeText(detail)).toContain("confirm which time is correct");
  });
});

describe("repeat dates", () => {
  it("computes an expected monthly last-day date only from stated wording", () => {
    const detail = extractDeadlineDetail(
      "Monthly; applications due 11:59 PM Pacific on the last day of the month",
      { today: "2026-12-22" },
    );
    expect(detail.cadence).toBe("monthly");
    expect(detail.repeatLastDay).toBe(true);
    expect(detail.repeatRule).toBe("last day of each month");
    expect(detail.nextExpectedDate).toBe("2026-12-31");
    expect(deadlineRepeatText(detail)).toContain("Repeats monthly");
    expect(deadlineRepeatText(detail)).toContain("not confirmed by the funder");
  });

  it("computes a postmarked-by day and rolls to next month after the day", () => {
    const before = extractDeadlineDetail("Applications accepted monthly, postmarked by the 1st", {
      today: "2026-12-22",
    });
    expect(before.repeatDayOfMonth).toBe(1);
    expect(before.repeatRule).toBe("postmarked by the 1st of each month");
    expect(before.nextExpectedDate).toBe("2027-01-01");

    const onDay = extractDeadlineDetail("Applications accepted monthly, postmarked by the 1st", {
      today: "2027-01-01",
    });
    expect(onDay.nextExpectedDate).toBe("2027-01-01");
  });

  it("reads quarterly date lists and an annual window", () => {
    const quarterly = extractDeadlineDetail(
      "Quarterly cycles on March 1, June 1, September 1 and December 1",
      { today: "2026-12-22" },
    );
    expect(quarterly.cadence).toBe("quarterly");
    expect(quarterly.repeatMonthDays).toHaveLength(4);
    expect(quarterly.nextExpectedDate).toBe("2027-03-01");

    const annual = extractDeadlineDetail(
      "Open August 1 to May 1 each year, first come while funds last",
      { today: "2026-12-22" },
    );
    expect(annual.cadence).toBe("annual");
    expect(annual.repeatRule).toBe("closes May 1 each year");
    expect(annual.nextExpectedDate).toBe("2027-05-01");
  });

  it("uses a stated close date to roll a repeat cycle and labels it expected", () => {
    const quarterly = extractDeadlineDetail(
      "Quarterly; the current round closes December 31, 2026",
      { closeDate: "2026-12-31", today: "2026-12-22" },
    );
    expect(quarterly.cadence).toBe("quarterly");
    expect(quarterly.nextExpectedDate).toBe("2027-03-31");

    const annual = extractDeadlineDetail("October 1–7, 2026. Confirm the next annual window.", {
      closeDate: "2026-10-07",
      today: "2026-12-22",
    });
    expect(annual.cadence).toBe("annual");
    expect(annual.nextExpectedDate).toBe("2027-10-07");
  });

  it("does not read a review or selection cadence as an application deadline", () => {
    expect(
      extractDeadlineDetail(
        "Applications are open on a rolling basis; one grantee is picked each month",
      ).cadence,
    ).toBeUndefined();
    expect(
      extractDeadlineDetail("Rolling; applications reviewed each month", { today: "2026-12-22" })
        .cadence,
    ).toBeUndefined();
    expect(extractDeadlineDetail("Rolling; reviewed in quarterly cycles").cadence).toBeUndefined();
    expect(
      extractDeadlineDetail("Rolling; quarterly review (January 2027 next)").cadence,
    ).toBeUndefined();
    expect(
      extractDeadlineDetail("Rolling: live drawings several times each week").cadence,
    ).toBeUndefined();
  });

  it("reads 24-hour clocks and ISO timestamps with their zone", () => {
    const clock = extractDeadlineDetail("Applications are due March 15, 2027 at 17:00 Eastern.");
    expect(clock).toMatchObject({ time: "5 p.m.", timeZone: "Eastern" });
    expect(extractDeadlineDetail("Apply by 18:30 Pacific on March 15, 2027.").time).toBe(
      "6:30 p.m.",
    );
    const iso = extractDeadlineDetail("Deadline: 2027-03-15T17:00:00-05:00");
    expect(iso).toMatchObject({ time: "5 p.m.", timeZone: "UTC-05:00" });
    expect(iso.conflictingTimes).toBeUndefined();
    expect(extractDeadlineDetail("Deadline: 2027-03-15T17:30:00Z").timeZone).toBe("UTC");
  });

  it("reads due days of the month and annual close days, and lets a stated rule win", () => {
    const fifteenth = extractDeadlineDetail(
      "Applications are due on the 15th of each month at 5 p.m. Central.",
      { today: "2026-12-22" },
    );
    expect(fifteenth).toMatchObject({
      time: "5 p.m.",
      timeZone: "Central",
      cadence: "monthly",
      repeatDayOfMonth: 15,
    });
    expect(fifteenth.nextExpectedDate).toBe("2027-01-15");
    expect(
      extractDeadlineDetail("Applications are due each month on the 15th.", {
        today: "2026-12-22",
      }).repeatDayOfMonth,
    ).toBe(15);
    const twice = extractDeadlineDetail("Monthly; applications due on the 1st and 15th.", {
      today: "2026-12-22",
    });
    expect(twice).toMatchObject({ cadence: "monthly", repeatDaysOfMonth: [1, 15] });
    expect(twice.repeatRule).toBe("due the 1st and 15th of each month");
    expect(twice.nextExpectedDate).toBe("2027-01-01");
    const annually = extractDeadlineDetail("Applications close annually on March 1.", {
      today: "2026-12-22",
    });
    expect(annually).toMatchObject({ cadence: "annual", repeatMonthDays: [{ month: 3, day: 1 }] });
    expect(annually.nextExpectedDate).toBe("2027-03-01");
    const conflicting = extractDeadlineDetail(
      "Annual; applications close on March 1 at 5 p.m. Pacific.",
      { closeDate: "2027-03-15", today: "2026-12-22" },
    );
    expect(conflicting.repeatRule).toBe("closes March 1 each year");
    expect(conflicting.nextExpectedDate).toBe("2028-03-01");
    expect(
      extractDeadlineDetail("Annual deadline: March 1", { today: "2026-12-22" }),
    ).toMatchObject({
      repeatRule: "closes March 1 each year",
      nextExpectedDate: "2027-03-01",
    });
    expect(
      extractDeadlineDetail("Applications are due each year by March 1.", {
        today: "2026-12-22",
      }),
    ).toMatchObject({ repeatRule: "closes March 1 each year", nextExpectedDate: "2027-03-01" });
  });

  it("skips a recurring occurrence whose stated time has already passed", () => {
    const text = "Applications are due on the 15th of each month at 5 p.m. Central.";
    expect(
      resolveDeadlineDetail({ text, today: new Date("2027-01-15T23:30:00Z") }).nextExpectedDate,
    ).toBe("2027-02-15");
    expect(
      resolveDeadlineDetail({ text, today: new Date("2027-01-15T22:30:00Z") }).nextExpectedDate,
    ).toBe("2027-01-15");
    const pacific = "Applications are due on the 15th of each month at 5 p.m. Pacific.";
    expect(
      resolveDeadlineDetail({ text: pacific, today: new Date("2027-01-16T00:30:00Z") })
        .nextExpectedDate,
    ).toBe("2027-01-15");
    expect(
      resolveDeadlineDetail({ text: pacific, today: new Date("2027-01-16T01:05:00Z") })
        .nextExpectedDate,
    ).toBe("2027-02-15");
  });

  it("reads zero-padded and noon 24-hour times that carry a zone", () => {
    expect(
      extractDeadlineDetail("Applications close at 09:00 Pacific on March 1, 2027."),
    ).toMatchObject({ time: "9 a.m.", timeZone: "Pacific" });
    expect(
      extractDeadlineDetail("Applications close at 12:00 Eastern on March 1, 2027."),
    ).toMatchObject({ time: "12 p.m.", timeZone: "Eastern" });
  });

  it("reads the exact times and repeat dates from checked directory rows", () => {
    const rows = directoryPreviewPrograms("2026-12-22");
    const diamond = rows.find((row) => row.id === "diamond-challenge-2027");
    expect(diamond?.deadline_detail).toMatchObject({ time: "5 p.m.", timeZone: "Eastern" });
    const yippityProgram = directoryPrograms.find((row) => row.id === "yippitydoo-big-idea-grant");
    const yippity = resolveDeadlineDetail({
      text: yippityProgram?.deadline,
      closeDate: yippityProgram?.closeDate ?? null,
      today: "2026-12-22",
    });
    expect(yippity).toMatchObject({
      time: "11:59 p.m.",
      timeZone: "Pacific",
      cadence: "monthly",
      repeatLastDay: true,
    });
    expect(yippity.nextExpectedDate).toBe("2026-12-31");
    const ulster = rows.find((row) => row.id === "ulster-county-entrepreneur-employment-grant");
    expect(ulster?.deadline_detail?.time).toBe("11:59 p.m.");
    expect(ulster?.deadline_detail?.timeZone).toBeUndefined();
    const skip = directoryPrograms.find((row) => row.id === "skip-10k-growth-grant");
    expect(extractDeadlineDetail(skip?.deadline, { today: "2026-12-22" }).conflictingTimes).toEqual(
      ["4 a.m."],
    );
  });

  it("states a cycle with no stated date instead of inventing one", () => {
    const detail = extractDeadlineDetail("Annual application round — confirm the deadline", {
      today: "2026-12-22",
    });
    expect(detail.cadence).toBe("annual");
    expect(detail.nextExpectedDate).toBeUndefined();
    expect(deadlineRepeatText(detail)).toBe("Repeats annually; next date not stated");
  });
});

describe("deadline time status", () => {
  it("treats a stated local time as passed only after that time in that zone", () => {
    const detail = extractDeadlineDetail("Applications are due March 15, 2027 at 5 p.m. Eastern.", {
      closeDate: "2027-03-15",
      today: "2026-12-22",
    });
    expect(deadlineInstantPassed("2027-03-15", detail, new Date("2027-03-15T20:59:00Z"))).toBe(
      false,
    );
    expect(deadlineInstantPassed("2027-03-15", detail, new Date("2027-03-15T21:00:00Z"))).toBe(
      true,
    );
    expect(
      deadlineInstantPassed("2027-03-15", { time: "5 p.m." }, new Date("2027-03-15T23:00:00Z")),
    ).toBe(false);
    expect(
      closeLabel("2027-03-15", "2027-03-15", false, detail, new Date("2027-03-15T20:00:00Z")),
    ).toBe("Closes today at 5 p.m. Eastern, Mar 15, 2027");
    expect(
      closeLabel("2027-03-15", "2027-03-15", false, detail, new Date("2027-03-15T21:05:00Z")),
    ).toBe("Closed — deadline passed at 5 p.m. Eastern");
    const grant = {
      isRolling: false,
      closeDate: "2027-03-15",
      status: "open",
      deadlineDetail: detail,
    };
    expect(isUnifiedGrantOpen(grant, new Date("2027-03-15T20:00:00Z"))).toBe(true);
    expect(isUnifiedGrantOpen(grant, new Date("2027-03-15T21:05:00Z"))).toBe(false);
  });

  it("keeps a western-timezone deadline open until its local date and time", () => {
    const detail = extractDeadlineDetail(
      "Applications are due on January 15, 2027 at 5 p.m. Pacific.",
      { closeDate: "2027-01-15", today: new Date("2027-01-16T00:30:00Z") },
    );
    const grant = {
      isRolling: false,
      closeDate: "2027-01-15",
      status: "open",
      deadlineDetail: detail,
    };
    expect(isUnifiedGrantOpen(grant, new Date("2027-01-16T00:30:00Z"))).toBe(true);
    expect(isUnifiedGrantOpen(grant, new Date("2027-01-16T01:05:00Z"))).toBe(false);
    expect(
      closeLabel("2027-01-15", "2027-01-16", false, detail, new Date("2027-01-16T00:30:00Z")),
    ).toBe("Closes today at 5 p.m. Pacific, Jan 15, 2027");
  });

  it("shows the next expected date instead of no deadline for a recurring row", () => {
    const detail = extractDeadlineDetail("Monthly; due the 15th of each month", {
      today: "2026-12-22",
    });
    expect(closeLabel(null, "2026-12-22", false, detail)).toBe(
      "Next expected Jan 15, 2027 (recurring; not confirmed)",
    );
  });
});

describe("stored detail", () => {
  it("removes computed dates before storage and recomputes them on read", () => {
    const extracted = extractDeadlineDetail("Monthly; apply by the last day of the month", {
      today: "2026-12-22",
    });
    const stored = storableDeadlineDetail(extracted);
    expect(stored.nextExpectedDate).toBeUndefined();
    const resolved = resolveDeadlineDetail({
      text: "Monthly; apply by the last day of the month",
      stored,
      today: "2027-01-10",
    });
    expect(resolved.nextExpectedDate).toBe("2027-01-31");
  });

  it("drops invalid stored values and accepts valid ones", () => {
    expect(
      normalizeDeadlineDetail({ time: "25 p.m.", timeZone: "Mars", cadence: "hourly" }),
    ).toEqual({});
    expect(
      normalizeDeadlineDetail({
        time: "5 p.m.",
        timeZone: "Pacific",
        cadence: "monthly",
        repeatLastDay: true,
        nextExpectedDate: "2099-01-01",
      }),
    ).toEqual({
      time: "5 p.m.",
      timeZone: "Pacific",
      cadence: "monthly",
      repeatLastDay: true,
    });
  });
});
