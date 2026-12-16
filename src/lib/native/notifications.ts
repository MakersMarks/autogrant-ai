import type { DeadlineItem } from "@/lib/grants/deadlines";
import { nativePlatform } from "./platform";
import { buildPhoneReminders } from "./reminders";

const PREF_KEY = "autogrant.native.reminders.v1";
const IDS_KEY = "autogrant.native.reminderIds.v1";
const CHANNEL_ID = "deadlines";

export type PhoneReminderResult = {
  status: "scheduled" | "disabled" | "permission-denied" | "unsupported" | "error";
  scheduled: number;
  message?: string;
};

function readIds(): number[] {
  try {
    const raw = window.localStorage.getItem(IDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter(
          (value): value is number =>
            typeof value === "number" && Number.isInteger(value) && value > 0,
        )
      : [];
  } catch {
    return [];
  }
}

function writeIds(ids: number[]): void {
  try {
    window.localStorage.setItem(IDS_KEY, JSON.stringify(ids));
  } catch {
    // Storage can be unavailable in private tabs; reminders still schedule.
  }
}

function setPreferred(enabled: boolean): void {
  try {
    if (enabled) window.localStorage.setItem(PREF_KEY, "1");
    else window.localStorage.removeItem(PREF_KEY);
  } catch {
    // Ignore blocked storage.
  }
}

export function phoneRemindersPreferred(): boolean {
  try {
    return window.localStorage.getItem(PREF_KEY) === "1";
  } catch {
    return false;
  }
}

async function cancelIds(ids: number[]): Promise<void> {
  if (!ids.length || nativePlatform() === "web") return;
  try {
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    await LocalNotifications.cancel({ notifications: ids.map((id) => ({ id })) });
  } catch {
    // Already delivered, already cancelled, or plugin unavailable.
  }
}

/**
 * Requests notification permission if needed, cancels the reminders this app
 * scheduled before, and schedules fresh 7/3/1-day reminders for saved closing
 * dates. Returns a plain status the Settings panel can show.
 */
export async function syncPhoneReminders(
  items: readonly DeadlineItem[],
  now: Date = new Date(),
): Promise<PhoneReminderResult> {
  if (nativePlatform() === "web") {
    return {
      status: "unsupported",
      scheduled: 0,
      message: "Phone reminders are available in the AutoGrant phone app.",
    };
  }
  try {
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    let permission = await LocalNotifications.checkPermissions();
    if (permission.display !== "granted") {
      permission = await LocalNotifications.requestPermissions();
    }
    if (permission.display !== "granted") {
      setPreferred(false);
      return {
        status: "permission-denied",
        scheduled: 0,
        message:
          "Notifications are off for AutoGrant. Turn them on in your phone settings, then try again.",
      };
    }

    await cancelIds(readIds());

    const reminders = buildPhoneReminders(items, now);
    const unique = [...new Map(reminders.map((reminder) => [reminder.id, reminder])).values()];
    if (!unique.length) {
      writeIds([]);
      setPreferred(true);
      return {
        status: "scheduled",
        scheduled: 0,
        message: "No upcoming closing dates to remind you about yet.",
      };
    }

    if (nativePlatform() === "android") {
      try {
        await LocalNotifications.createChannel({
          id: CHANNEL_ID,
          name: "Grant deadlines",
          description: "Reminders for saved grant closing dates",
          importance: 4,
          visibility: 1,
          vibration: true,
          lights: true,
          lightColor: "#0f766e",
        });
      } catch {
        // The default channel still delivers the notification.
      }
    }

    await LocalNotifications.schedule({
      notifications: unique.map((reminder) => ({
        id: reminder.id,
        title: reminder.title,
        body: reminder.body,
        schedule: { at: new Date(reminder.at), allowWhileIdle: true },
        channelId: CHANNEL_ID,
        smallIcon: "ic_stat_autogrant",
        iconColor: "#0f766e",
        extra: { deadlineId: reminder.deadlineId, daysBefore: reminder.daysBefore },
      })),
    });
    writeIds(unique.map((reminder) => reminder.id));
    setPreferred(true);
    return { status: "scheduled", scheduled: unique.length };
  } catch {
    return {
      status: "error",
      scheduled: 0,
      message: "Could not set phone reminders. Try again.",
    };
  }
}

export async function turnOffPhoneReminders(): Promise<PhoneReminderResult> {
  setPreferred(false);
  await cancelIds(readIds());
  writeIds([]);
  return { status: "disabled", scheduled: 0, message: "Phone reminders are off." };
}
