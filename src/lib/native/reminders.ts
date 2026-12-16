import { isIsoDate, type DeadlineItem } from "@/lib/grants/deadlines";

export const REMINDER_DAYS_BEFORE = [7, 3, 1] as const;
export const REMINDER_HOUR = 9;

export type PhoneReminder = {
  /** A stable positive 32-bit Android notification id. */
  id: number;
  title: string;
  body: string;
  /** Milliseconds since the epoch, at 9:00 local time. */
  at: number;
  deadlineId: string;
  date: string;
  daysBefore: number;
};

/**
 * A stable positive id in the Android 32-bit range, built from the deadline id
 * and the reminder offset so updating one deadline does not shuffle the others.
 */
export function reminderId(deadlineId: string, daysBefore: number): number {
  const input = `${deadlineId}|${daysBefore}`;
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (Math.abs(hash) % 2_000_000_000) + 1;
}

/** 9:00 local time, `daysBefore` days before a real YYYY-MM-DD date. */
export function reminderDateTime(date: string, daysBefore: number): Date | null {
  if (!isIsoDate(date)) return null;
  const [year, month, day] = date.split("-").map(Number);
  const when = new Date(year!, month! - 1, day! - daysBefore, REMINDER_HOUR, 0, 0, 0);
  return Number.isNaN(when.getTime()) ? null : when;
}

export function formatReminderDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year!, month! - 1, day!).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * Builds local phone reminders for saved closing dates: 7, 3 and 1 day before
 * at 9:00 local time. Opening days and past dates are skipped. Funder dates
 * are reminders only; the notification body asks the applicant to confirm the
 * date on the official notice.
 */
export function buildPhoneReminders(
  items: readonly Pick<DeadlineItem, "id" | "title" | "date" | "kind">[],
  now: Date = new Date(),
): PhoneReminder[] {
  const nowMs = now.getTime();
  const reminders: PhoneReminder[] = [];
  for (const item of items) {
    if (item.kind === "opens") continue;
    for (const daysBefore of REMINDER_DAYS_BEFORE) {
      const when = reminderDateTime(item.date, daysBefore);
      if (!when || when.getTime() <= nowMs) continue;
      const title =
        daysBefore === 1 ? "Grant deadline tomorrow" : `Grant deadline in ${daysBefore} days`;
      const name = item.title.trim() || "Saved grant";
      reminders.push({
        id: reminderId(item.id, daysBefore),
        title,
        body: `${name} closes on ${formatReminderDate(item.date)}. Confirm the date on the funder's notice before you submit.`,
        at: when.getTime(),
        deadlineId: item.id,
        date: item.date,
        daysBefore,
      });
    }
  }
  return reminders.sort(
    (a, b) =>
      a.at - b.at || a.deadlineId.localeCompare(b.deadlineId) || a.daysBefore - b.daysBefore,
  );
}
