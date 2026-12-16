/**
 * A standards-shaped iCalendar (RFC 5545) export for grant deadlines.
 *
 * The file is built locally, so no calendar account or secret is involved.
 * All-day events use `DTSTART;VALUE=DATE`, include display alarms, and keep a
 * stable UID derived from the deadline id so re-importing an updated file
 * replaces the event instead of duplicating it.
 */

import { saveBlobToDevice } from "@/lib/native/files";
import { nativePlatform } from "@/lib/native/platform";
import { isIsoDate } from "./deadlines";

export type CalendarEvent = {
  /** Stable identity from the app, e.g. `application:<uuid>`. */
  uid: string;
  /** A real calendar day in `YYYY-MM-DD`. */
  date: string;
  title: string;
  description?: string;
  url?: string;
};

export type DeadlineCalendarOptions = {
  now?: Date;
  /** Days before the deadline for each display alarm. Defaults to 7, 3 and 1. */
  reminderDays?: readonly number[];
  calendarName?: string;
};

const CRLF = "\r\n";
const MAX_LINE_OCTETS = 75;

/** Escapes a TEXT value per RFC 5545: backslash, semicolon, comma, newline. */
export function icsEscapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

/**
 * Folds one content line so no physical line exceeds 75 octets. Continuation
 * lines start with a single space, and multi-byte characters are never split.
 */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= MAX_LINE_OCTETS) return line;
  const parts: string[] = [];
  let current = "";
  let currentBytes = 0;
  for (const character of line) {
    const bytes = encoder.encode(character).length;
    // Continuation lines carry a leading space, leaving 74 octets for content.
    const limit = parts.length === 0 ? MAX_LINE_OCTETS : MAX_LINE_OCTETS - 1;
    if (currentBytes + bytes > limit) {
      parts.push(current);
      current = "";
      currentBytes = 0;
    }
    current += character;
    currentBytes += bytes;
  }
  if (current) parts.push(current);
  return parts.join(`${CRLF} `);
}

/** FNV-1a, enough to make a deterministic UID without a crypto dependency. */
function stableHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function compactDate(date: string): string {
  return date.replaceAll("-", "");
}

function nextDay(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const next = new Date(Date.UTC(year!, month! - 1, day! + 1));
  return `${next.getUTCFullYear()}${String(next.getUTCMonth() + 1).padStart(2, "0")}${String(
    next.getUTCDate(),
  ).padStart(2, "0")}`;
}

function utcStamp(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(
    now.getUTCHours(),
  )}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
}

function safeUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Serializes deadlines into a complete VCALENDAR document. Invalid dates and
 * duplicate UIDs are dropped; events are ordered by date and title.
 */
export function buildDeadlineCalendar(
  events: readonly CalendarEvent[],
  options: DeadlineCalendarOptions = {},
): string {
  const now = options.now ?? new Date();
  const reminders = (options.reminderDays ?? [7, 3, 1]).filter(
    (days) => Number.isInteger(days) && days > 0,
  );
  const stamp = utcStamp(now);
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//AutoGrant AI//Deadline Calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsEscapeText(options.calendarName ?? "AutoGrant deadlines")}`,
    "X-WR-TIMEZONE:UTC",
  ];

  const seen = new Set<string>();
  const usable = events
    .filter((event) => {
      if (!isIsoDate(event.date) || !event.uid.trim() || seen.has(event.uid)) return false;
      seen.add(event.uid);
      return true;
    })
    .sort((a, b) =>
      a.date === b.date ? a.title.localeCompare(b.title) : a.date < b.date ? -1 : 1,
    );

  for (const event of usable) {
    const title = event.title.trim().slice(0, 200) || "Grant deadline";
    const uid = `${stableHash(event.uid)}@autogrant.local`;
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${uid}`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`DTSTART;VALUE=DATE:${compactDate(event.date)}`);
    lines.push(`DTEND;VALUE=DATE:${nextDay(event.date)}`);
    lines.push(`SUMMARY:${icsEscapeText(title)}`);
    const description = [event.description?.trim(), "Deadline saved in AutoGrant."]
      .filter(Boolean)
      .join("\n");
    lines.push(`DESCRIPTION:${icsEscapeText(description)}`);
    const url = safeUrl(event.url);
    if (url) lines.push(`URL:${url}`);
    lines.push("STATUS:CONFIRMED");
    lines.push("TRANSP:TRANSPARENT");
    for (const days of reminders) {
      lines.push("BEGIN:VALARM");
      lines.push("ACTION:DISPLAY");
      lines.push(
        `DESCRIPTION:${icsEscapeText(`Reminder: ${title} is due in ${days} day${days === 1 ? "" : "s"}.`)}`,
      );
      lines.push(`TRIGGER:-P${days}D`);
      lines.push("END:VALARM");
    }
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return lines.map(foldIcsLine).join(CRLF) + CRLF;
}

/** A Google Calendar "add event" link for a single all-day deadline. */
export function googleCalendarUrl(event: {
  date: string;
  title: string;
  description?: string;
  url?: string;
}): string | null {
  if (!isIsoDate(event.date)) return null;
  const title = event.title.trim().slice(0, 200) || "Grant deadline";
  const details = [event.description?.trim(), event.url?.trim()].filter(Boolean).join("\n");
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    dates: `${compactDate(event.date)}/${nextDay(event.date)}`,
  });
  if (details) params.set("details", details.slice(0, 1500));
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

type FileShareNavigator = Navigator & {
  canShare?: (data: { files?: File[] }) => boolean;
  share?: (data: { files?: File[]; title?: string }) => Promise<void>;
};

/**
 * Saves an .ics file with a path that works on a phone.
 *
 * A blob download can fail with no message in mobile Safari. When the browser
 * can share files, the share sheet opens instead, so the founder can send the
 * file to Calendar, Files or Mail in one step. A cancelled share is not an
 * error, and a browser without file sharing still gets the download.
 */
export async function saveIcsFile(
  fileName: string,
  content: string,
  options: { title?: string } = {},
): Promise<"shared" | "downloaded" | "cancelled"> {
  const type = "text/calendar;charset=utf-8";
  if (nativePlatform() !== "web") {
    return saveBlobToDevice(fileName, content, {
      mimeType: type,
      title: options.title ?? "AutoGrant deadlines",
    });
  }
  const file = typeof File === "function" ? new File([content], fileName, { type }) : null;
  const shareNavigator =
    typeof navigator === "undefined" ? null : (navigator as FileShareNavigator);
  const canShare = Boolean(
    file && shareNavigator?.share && shareNavigator.canShare?.({ files: [file!] }),
  );
  if (file && canShare) {
    try {
      await shareNavigator!.share!({
        files: [file],
        title: options.title ?? "AutoGrant deadlines",
      });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
    }
  }
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return "downloaded";
}

/** `autogrant-deadlines-2026-12-02.ics` */
export function icsFileName(now: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `autogrant-deadlines-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.ics`;
}
