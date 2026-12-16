import { describe, expect, it } from "vitest";
import {
  buildPhoneReminders,
  formatReminderDate,
  reminderDateTime,
  reminderId,
} from "@/lib/native/reminders";

describe("phone reminders", () => {
  it("schedules 7, 3 and 1 day before a saved closing date at 9:00 local time", () => {
    const now = new Date(2026, 11, 16, 12, 0, 0);
    const reminders = buildPhoneReminders(
      [
        { id: "application:one", title: "Main Street Grant", date: "2026-12-25" },
        { id: "opportunity:two", title: "Opening Day Only", date: "2026-12-20", kind: "opens" },
        { id: "application:three", title: "Past Grant", date: "2026-12-10" },
        { id: "application:four", title: "Bad Date", date: "2026-02-30" },
      ],
      now,
    );

    expect(reminders).toHaveLength(3);
    expect(reminders.map((reminder) => reminder.daysBefore)).toEqual([7, 3, 1]);
    expect(reminders.map((reminder) => new Date(reminder.at).getDate())).toEqual([18, 22, 24]);
    for (const reminder of reminders) {
      expect(new Date(reminder.at).getHours()).toBe(9);
      expect(reminder.deadlineId).toBe("application:one");
      expect(reminder.body).toContain("Main Street Grant");
      expect(reminder.body).toContain("Dec 25, 2026");
      expect(reminder.body).toContain("Confirm the date on the funder's notice");
      expect(reminder.id).toBeGreaterThan(0);
      expect(reminder.id).toBeLessThanOrEqual(2_000_000_000);
    }
    expect(reminders[0]!.title).toBe("Grant deadline in 7 days");
    expect(reminders[2]!.title).toBe("Grant deadline tomorrow");
  });

  it("skips reminders that already passed today", () => {
    const midday = new Date(2026, 11, 16, 12, 0, 0);
    const earlyMorning = new Date(2026, 11, 16, 8, 0, 0);
    const items = [{ id: "application:tomorrow", title: "Tomorrow Grant", date: "2026-12-17" }];

    expect(buildPhoneReminders(items, midday)).toHaveLength(0);
    expect(buildPhoneReminders(items, earlyMorning)).toHaveLength(1);
    expect(buildPhoneReminders(items, earlyMorning)[0]!.daysBefore).toBe(1);
  });

  it("uses stable ids per deadline and offset", () => {
    expect(reminderId("application:one", 7)).toBe(reminderId("application:one", 7));
    expect(reminderId("application:one", 7)).not.toBe(reminderId("application:one", 3));
    expect(reminderId("application:two", 7)).not.toBe(reminderId("application:one", 7));
  });

  it("rejects impossible dates and formats real dates", () => {
    expect(reminderDateTime("2026-02-30", 7)).toBeNull();
    expect(reminderDateTime("not-a-date", 7)).toBeNull();
    expect(reminderDateTime("2026-12-25", 1)?.getDate()).toBe(24);
    expect(formatReminderDate("2026-12-25")).toBe("Dec 25, 2026");
  });
});
