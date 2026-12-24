import { describe, expect, it } from "vitest";
import { grantSeasonNotice } from "@/lib/grants/grant-season-notice";
import { countWords, readingGrade, splitSentences } from "@/lib/plain-language";

describe("grant season notice", () => {
  it("gives each month its own notice and names the month", () => {
    const labels = [
      "January",
      "February",
      "March",
      "April",
      "May",
      "June",
      "July",
      "August",
      "September",
      "October",
      "November",
      "December",
    ];
    const titles = new Set<string>();
    for (let month = 0; month < 12; month += 1) {
      const notice = grantSeasonNotice(new Date(2026, month, 15));
      expect(notice.month).toBe(month);
      expect(notice.label).toBe(labels[month]);
      expect(notice.title.length).toBeGreaterThan(10);
      expect(notice.body.length).toBeGreaterThan(20);
      expect(notice.tip.length).toBeGreaterThan(10);
      titles.add(notice.title);
    }
    expect(titles.size).toBe(12);
  });

  it("says December is quiet and points to January and February", () => {
    const december = grantSeasonNotice("2026-12-23");
    expect(december.label).toBe("December");
    expect(december.title).toMatch(/quiet/iu);
    expect(december.body).toMatch(/January and February/u);
    expect(december.body).toMatch(/Fewer new rounds open in December/u);
    expect(december.tip).toMatch(/rolling/iu);

    const january = grantSeasonNotice("2027-01-05");
    expect(january.label).toBe("January");
    expect(january.title).not.toBe(december.title);
    expect(january.body).not.toBe(december.body);
  });

  it("rotates on the first day of the next month", () => {
    expect(grantSeasonNotice(new Date(2027, 0, 31)).label).toBe("January");
    expect(grantSeasonNotice(new Date(2027, 1, 1)).label).toBe("February");
    expect(grantSeasonNotice("2027-02-01").label).toBe("February");
  });

  it("keeps every sentence short and easy to read", () => {
    const failures: string[] = [];
    for (let month = 0; month < 12; month += 1) {
      const notice = grantSeasonNotice(new Date(2026, month, 15));
      for (const text of [notice.title, notice.body, notice.tip]) {
        for (const sentence of splitSentences(text)) {
          if (!sentence.trim()) continue;
          const words = countWords(sentence);
          const grade = readingGrade(sentence);
          if (words > 22 || grade > 9) {
            failures.push(
              `${notice.label}: grade ${grade}, ${words} words — "${sentence}"`,
            );
          }
        }
      }
    }
    expect(failures, failures.join("\n")).toEqual([]);
  });
});
