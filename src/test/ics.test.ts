import { describe, expect, it } from "vitest";

import {
  buildDeadlineCalendar,
  foldIcsLine,
  googleCalendarUrl,
  icsEscapeText,
  icsFileName,
} from "@/lib/grants/ics";

const NOW = new Date(Date.UTC(2026, 11, 2, 12, 0, 0));

describe("icsEscapeText", () => {
  it("escapes backslashes before other characters, plus commas, semicolons and newlines", () => {
    expect(icsEscapeText("A\\B; C, D\nE")).toBe("A\\\\B\\; C\\, D\\nE");
  });
});

describe("foldIcsLine", () => {
  it("leaves short lines alone", () => {
    expect(foldIcsLine("SUMMARY:Short")).toBe("SUMMARY:Short");
  });

  it("folds long lines at 75 octets with a leading space on continuations", () => {
    const folded = foldIcsLine(`DESCRIPTION:${"x".repeat(200)}`);
    for (const line of folded.split("\r\n")) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
    expect(folded).toContain("\r\n ");
  });

  it("never splits a multi-byte character", () => {
    const folded = foldIcsLine(`SUMMARY:${"é".repeat(120)}`);
    const rejoined = folded.replaceAll("\r\n ", "");
    expect(rejoined).toBe(`SUMMARY:${"é".repeat(120)}`);
  });
});

describe("buildDeadlineCalendar", () => {
  it("writes a complete all-day event with reminders", () => {
    const calendar = buildDeadlineCalendar(
      [
        {
          uid: "application:abc",
          date: "2026-12-15",
          title: "Critical minerals grant",
          description: "Application · Example Fund",
          url: "https://example.gov/apply",
        },
      ],
      { now: NOW },
    );

    expect(calendar.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(calendar.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(calendar).toContain("VERSION:2.0");
    expect(calendar).toContain("DTSTAMP:20261202T120000Z");
    expect(calendar).toContain("DTSTART;VALUE=DATE:20261215");
    expect(calendar).toContain("DTEND;VALUE=DATE:20261216");
    expect(calendar).toContain("SUMMARY:Critical minerals grant");
    expect(calendar).toContain("URL:https://example.gov/apply");
    expect(calendar).toContain("TRIGGER:-P7D");
    expect(calendar).toContain("TRIGGER:-P3D");
    expect(calendar).toContain("TRIGGER:-P1D");
    expect(calendar.match(/BEGIN:VALARM/g)).toHaveLength(3);
  });

  it("keeps a stable UID for the same deadline across exports", () => {
    const first = buildDeadlineCalendar([
      { uid: "application:abc", date: "2026-12-15", title: "A" },
    ]);
    const second = buildDeadlineCalendar([
      { uid: "application:abc", date: "2026-12-15", title: "A" },
    ]);
    const uid = (value: string) => /UID:(.+)\r\n/.exec(value)?.[1];
    expect(uid(first)).toBeTruthy();
    expect(uid(first)).toBe(uid(second));
  });

  it("drops invalid dates, duplicate UIDs and unsafe URLs", () => {
    const calendar = buildDeadlineCalendar(
      [
        { uid: "bad", date: "Rolling", title: "No date" },
        { uid: "dup", date: "2026-12-15", title: "First" },
        { uid: "dup", date: "2026-12-20", title: "Second" },
        { uid: "unsafe", date: "2026-12-21", title: "Unsafe", url: "javascript:alert(1)" },
      ],
      { now: NOW },
    );
    expect(calendar.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(calendar).toContain("SUMMARY:First");
    expect(calendar).not.toContain("SUMMARY:Second");
    expect(calendar).not.toContain("javascript:");
  });

  it("advances a leap-day event to March 1", () => {
    const calendar = buildDeadlineCalendar([{ uid: "leap", date: "2028-02-29", title: "Leap" }], {
      now: NOW,
    });
    expect(calendar).toContain("DTSTART;VALUE=DATE:20280229");
    expect(calendar).toContain("DTEND;VALUE=DATE:20280301");
  });

  it("escapes titles and descriptions inside content lines", () => {
    const calendar = buildDeadlineCalendar(
      [
        {
          uid: "escape",
          date: "2026-12-15",
          title: "Mining, minerals; safety",
          description: "Line one\nLine two",
        },
      ],
      { now: NOW },
    );
    expect(calendar).toContain("SUMMARY:Mining\\, minerals\\; safety");
    expect(calendar).toContain("Line one\\nLine two");
  });

  it("allows reminders to be turned off", () => {
    const calendar = buildDeadlineCalendar(
      [{ uid: "none", date: "2026-12-15", title: "No alarms" }],
      { now: NOW, reminderDays: [] },
    );
    expect(calendar).not.toContain("BEGIN:VALARM");
  });
});

describe("googleCalendarUrl", () => {
  it("builds an all-day template link", () => {
    const url = googleCalendarUrl({
      date: "2026-12-15",
      title: "Mining grant",
      description: "Apply early",
    });
    expect(url).toContain("https://calendar.google.com/calendar/render?");
    expect(url).toContain("action=TEMPLATE");
    expect(url).toContain("dates=20261215%2F20261216");
    expect(url).toContain("text=Mining+grant");
  });

  it("returns null for an invalid date", () => {
    expect(googleCalendarUrl({ date: "Rolling", title: "No date" })).toBeNull();
  });
});

describe("icsFileName", () => {
  it("uses the export date", () => {
    expect(icsFileName(new Date(2026, 11, 2))).toBe("autogrant-deadlines-2026-12-02.ics");
  });
});
