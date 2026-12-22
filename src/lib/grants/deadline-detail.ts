/**
 * Exact deadline time, time zone and repeating cycle, read only from the
 * funder's own words. A missing time zone is stated as missing, never guessed,
 * and a next expected date comes only from a stated cycle or stated day. It is
 * always labelled expected and never a confirmed date.
 */

export type DeadlineCadence = "annual" | "quarterly" | "monthly" | "weekly";

export type DeadlineDetail = {
  /** Normalized clock time such as "11:59 p.m.", "5 p.m.", "noon". */
  time?: string;
  /** Normalized zone label such as "Eastern" or "Pacific"; absent when unstated. */
  timeZone?: string;
  /** Other times the same deadline text lists, so a conflict is never hidden. */
  conflictingTimes?: string[];
  /** The stated repeat cycle. */
  cadence?: DeadlineCadence;
  /** Plain rule in the funder's terms, such as "last day of each month". */
  repeatRule?: string;
  repeatDayOfMonth?: number;
  /** Two or more due days in a monthly cycle, such as the 1st and 15th. */
  repeatDaysOfMonth?: number[];
  repeatLastDay?: boolean;
  /** Fixed month/day dates for a quarterly or annual cycle. */
  repeatMonthDays?: Array<{ month: number; day: number }>;
  /** Computed for display only; never stored. */
  nextExpectedDate?: string;
};

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/u;
const CADENCES: readonly DeadlineCadence[] = ["annual", "quarterly", "monthly", "weekly"];
const TIME_ZONE_LABELS = new Set([
  "Eastern",
  "Central",
  "Mountain",
  "Pacific",
  "Alaska",
  "Hawaii",
  "Atlantic",
  "UTC",
  "GMT",
  "local time",
]);
const VALID_TIME = /^(?:noon|midnight|(?:[1-9]|1[0-2])(?::[0-5]\d)? [ap]\.m\.)$/u;
const VALID_ZONE = /^(?:UTC|GMT)[+-]\d{2}:\d{2}$/u;
const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};
const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;
const LONG_MONTHS = [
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
] as const;
const MONTH_TOKEN =
  "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";

function isIsoDate(value: string | null | undefined): value is string {
  if (typeof value !== "string") return false;
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

function isoOnly(value: Date | string | undefined): string {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (isIsoDate(trimmed)) return trimmed;
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  } else if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

function makeIso(year: number, month: number, day: number): string | null {
  if (year < 2000 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function addMonths(iso: string, months: number): string | null {
  const match = ISO_DATE.exec(iso);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const total = year * 12 + (month - 1) + months;
  const nextYear = Math.floor(total / 12);
  const nextMonth = (total % 12) + 1;
  const clamped = Math.min(day, daysInMonth(nextYear, nextMonth));
  return makeIso(nextYear, nextMonth, clamped);
}

function addDays(iso: string, days: number): string | null {
  const match = ISO_DATE.exec(iso);
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function formatDeadlineDate(iso: string | null | undefined): string {
  if (!iso || !isIsoDate(iso)) return iso ?? "";
  const [, month, day] = iso.split("-");
  return `${SHORT_MONTHS[Number(month) - 1]} ${Number(day)}, ${iso.slice(0, 4)}`;
}

function ordinal(day: number): string {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${day}th`;
  const mod10 = day % 10;
  if (mod10 === 1) return `${day}st`;
  if (mod10 === 2) return `${day}nd`;
  if (mod10 === 3) return `${day}rd`;
  return `${day}th`;
}

function zoneLabel(raw: string): string | undefined {
  const key = raw.trim().toLowerCase().replace(/\s+/gu, " ");
  if (["et", "est", "edt", "eastern", "eastern time"].includes(key)) return "Eastern";
  if (["ct", "cst", "cdt", "central", "central time"].includes(key)) return "Central";
  if (["mt", "mst", "mdt", "mountain", "mountain time"].includes(key)) return "Mountain";
  if (["pt", "pst", "pdt", "pacific", "pacific time"].includes(key)) return "Pacific";
  if (["akst", "akdt", "alaska", "alaska time"].includes(key)) return "Alaska";
  if (["hst", "hawaii", "hawaii time"].includes(key)) return "Hawaii";
  if (["ast", "adt", "atlantic", "atlantic time"].includes(key)) return "Atlantic";
  if (["utc", "gmt"].includes(key)) return key.toUpperCase();
  if (/^local\s+time$/u.test(key)) return "local time";
  return undefined;
}

const TIME_PATTERN =
  /(?:\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)(?![a-z])|\b(noon)\b|\b(midnight)\b)/giu;
const ZONE_PATTERN =
  /^\s*\(?\s*(Eastern(?:\s+Time)?|Central(?:\s+Time)?|Mountain(?:\s+Time)?|Pacific(?:\s+Time)?|Alaska(?:\s+Time)?|Hawaii(?:\s+Time)?|Atlantic(?:\s+Time)?|AKST|AKDT|HST|AST|ADT|EST|EDT|CST|CDT|MST|MDT|PST|PDT|ET|CT|MT|PT|UTC|GMT|local\s+time)\b/iu;

function normalizeTime(match: RegExpExecArray): string | null {
  if (match[4]) return "noon";
  if (match[5]) return "midnight";
  const hour = Number(match[1]);
  const minutes = match[2];
  const marker = (match[3] ?? "").toLowerCase();
  if (!Number.isInteger(hour) || hour < 1 || hour > 12) return null;
  if (minutes !== undefined && (Number(minutes) < 0 || Number(minutes) > 59)) return null;
  const meridiem = marker.startsWith("p") ? "p.m." : "a.m.";
  return minutes !== undefined ? `${hour}:${minutes} ${meridiem}` : `${hour} ${meridiem}`;
}

const CLOSE_CUE =
  /\b(?:clos(?:e|es|ed|ing)|due|deadline|apply\s+by|submit\s+by|must\s+be\s+(?:received|submitted)\s+by|postmarked\s+by|received\s+by|no\s+later\s+than|until|header\s+lists?)\b/giu;
const OPEN_CUE = /\b(?:open(?:s|ed|ing)?|begin(?:s|ning)?|starting|from)\b/giu;
const OPEN_RANGE = /\b(?:open|opens|opened|available)\b[^.;]{0,60}\b(?:to|through|until)\b/iu;

function cueBefore(before: string): "close" | "open" {
  let lastClose = -1;
  let lastOpen = -1;
  CLOSE_CUE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CLOSE_CUE.exec(before)) !== null) lastClose = match.index;
  OPEN_CUE.lastIndex = 0;
  while ((match = OPEN_CUE.exec(before)) !== null) lastOpen = match.index;
  if (lastClose >= 0 && lastClose >= lastOpen) return "close";
  if (OPEN_RANGE.test(before)) return "close";
  if (lastOpen >= 0) return "open";
  return "close";
}

type TimeCandidate = { index: number; time: string; timeZone?: string; label: string };

function timeFrom24Hour(hour: number, minute: number): string {
  const meridiem = hour >= 12 ? "p.m." : "a.m.";
  const hour12 = hour % 12 || 12;
  return minute > 0
    ? `${hour12}:${String(minute).padStart(2, "0")} ${meridiem}`
    : `${hour12} ${meridiem}`;
}

function timeCandidates(text: string): TimeCandidate[] {
  const out: TimeCandidate[] = [];
  const push = (index: number, time: string, timeZone: string | undefined) => {
    out.push({
      index,
      time,
      ...(timeZone ? { timeZone } : {}),
      label: timeZone ? `${time} ${timeZone}` : time,
    });
  };
  // ISO timestamps such as 2027-03-15T17:00:00-05:00 carry both time and zone.
  const isoPattern =
    /\b\d{4}-\d{2}-\d{2}T(\d{2}):(\d{2})(?::\d{2})?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})\b/giu;
  let match: RegExpExecArray | null;
  while ((match = isoPattern.exec(text)) !== null) {
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    if (hour > 23 || minute > 59) continue;
    const rawZone = (match[3] ?? "").toUpperCase();
    const timeZone =
      rawZone === "Z"
        ? "UTC"
        : `UTC${rawZone.length === 5 ? `${rawZone.slice(0, 3)}:${rawZone.slice(3)}` : rawZone}`;
    const before = text.slice(Math.max(0, match.index - 80), match.index);
    if (cueBefore(before) === "open") continue;
    push(match.index, timeFrom24Hour(hour, minute), timeZone);
  }
  TIME_PATTERN.lastIndex = 0;
  while ((match = TIME_PATTERN.exec(text)) !== null) {
    const time = normalizeTime(match);
    if (!time) continue;
    const before = text.slice(Math.max(0, match.index - 80), match.index);
    if (cueBefore(before) === "open") continue;
    const after = text.slice(match.index + match[0].length);
    const zoneMatch = after.match(ZONE_PATTERN);
    const timeZone = zoneMatch ? zoneLabel(zoneMatch[1] ?? "") : undefined;
    push(match.index, time, timeZone);
  }
  // A clear 24-hour clock time (13:00-23:59 or 00:xx) is never confused with noon.
  const clock24 = /\b([01]?\d|2[0-3]):([0-5]\d)\b/gu;
  while ((match = clock24.exec(text)) !== null) {
    const prior = text[match.index - 1] ?? "";
    if (prior === "T" || prior === ":" || /\d/u.test(prior)) continue;
    const rawHour = match[1] ?? "";
    const hour = Number(rawHour);
    const minute = Number(match[2]);
    const before = text.slice(Math.max(0, match.index - 80), match.index);
    if (cueBefore(before) === "open") continue;
    const after = text.slice(match.index + match[0].length);
    const zoneMatch = after.match(ZONE_PATTERN);
    const timeZone = zoneMatch ? zoneLabel(zoneMatch[1] ?? "") : undefined;
    // 01:00-12:59 is only read as a 24-hour clock when the zero-padded hour or
    // 12:00 is paired with a stated zone (09:00 Pacific is 9 a.m., not 9 p.m.).
    if (hour >= 1 && hour <= 12) {
      const clearly24 = hour === 12 || rawHour.startsWith("0");
      if (!clearly24 || !timeZone) continue;
    }
    push(match.index, timeFrom24Hour(hour, minute), timeZone);
  }
  return out.sort((left, right) => left.index - right.index);
}

function extractTime(text: string): Pick<DeadlineDetail, "time" | "timeZone" | "conflictingTimes"> {
  const candidates = timeCandidates(text);
  const seen = new Set<string>();
  const unique: TimeCandidate[] = [];
  for (const candidate of candidates) {
    if (seen.has(candidate.label)) continue;
    seen.add(candidate.label);
    unique.push(candidate);
  }
  const chosen = unique[0];
  if (!chosen) return {};
  const others = unique.slice(1).map((candidate) => candidate.label);
  return {
    time: chosen.time,
    ...(chosen.timeZone ? { timeZone: chosen.timeZone } : {}),
    ...(others.length ? { conflictingTimes: others.slice(0, 4) } : {}),
  };
}

const CADENCE_PATTERNS: ReadonlyArray<{ cadence: DeadlineCadence; pattern: RegExp }> = [
  {
    cadence: "monthly",
    pattern: /\b(?:monthly|each\s+month|every\s+month|per\s+month|once\s+a\s+month)\b/giu,
  },
  { cadence: "quarterly", pattern: /\b(?:quarterly|each\s+quarter|every\s+quarter)\b/giu },
  {
    cadence: "annual",
    pattern: /\b(?:annual(?:ly)?|yearly|each\s+year|every\s+year|once\s+a\s+year)\b/giu,
  },
  { cadence: "weekly", pattern: /\b(?:weekly|each\s+week|every\s+week|once\s+a\s+week)\b/giu },
];

function cadenceAccepted(text: string, index: number, end: number): boolean {
  const before = text.slice(Math.max(0, index - 36), index);
  const after = text.slice(end, end + 26);
  if (
    /\b(?:review(?:ed|s|ing)?|picked|selected|chosen|awarded|announced|grantee|winner|draw(?:ing|ings|s)?|report(?:ed|s|ing)?|meeting|board|call)\b[^.;]{0,26}$/iu.test(
      before,
    )
  ) {
    return false;
  }
  if (
    /^\s*(?:review(?:ed|s|ing)?|report(?:ed|s|ing)?|meeting|board|selection|award|announcement|call)\b/iu.test(
      after,
    )
  ) {
    return false;
  }
  return true;
}

function findCadence(text: string): { cadence?: DeadlineCadence; index: number } {
  let best: { cadence: DeadlineCadence; index: number } | undefined;
  for (const { cadence, pattern } of CADENCE_PATTERNS) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      if (!cadenceAccepted(text, match.index, match.index + match[0].length)) continue;
      if (!best || match.index < best.index) best = { cadence, index: match.index };
      break;
    }
  }
  return best ?? { index: -1 };
}

function monthNumber(token: string): number | undefined {
  return MONTHS[token.toLowerCase().replace(/\./gu, "")];
}

function parseMonthDays(text: string): Array<{ month: number; day: number }> {
  const pattern = new RegExp(`\\b(${MONTH_TOKEN})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, "giu");
  const seen = new Set<string>();
  const out: Array<{ month: number; day: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const month = monthNumber(match[1] ?? "");
    const day = Number(match[2]);
    if (!month || day < 1 || day > 31) continue;
    const key = `${month}-${day}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ month, day });
  }
  return out.sort((left, right) => left.month - right.month || left.day - right.day);
}

function monthDaysText(days: ReadonlyArray<{ month: number; day: number }>): string {
  return days.map((entry) => `${LONG_MONTHS[entry.month - 1]} ${entry.day}`).join(", ");
}

function parseOrdinalDays(raw: string): number[] {
  const days = new Set<number>();
  const pattern = /(\d{1,2})(?:st|nd|rd|th)?/gu;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(raw)) !== null) {
    const day = Number(match[1]);
    if (day >= 1 && day <= 31) days.add(day);
  }
  return [...days].sort((left, right) => left - right).slice(0, 8);
}

function listOrdinals(days: readonly number[]): string {
  const labels = days.map((day) => ordinal(day));
  if (labels.length <= 1) return labels[0] ?? "";
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`;
  return `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
}

function extractRepeatRule(
  text: string,
  cadence: DeadlineCadence | undefined,
): Pick<
  DeadlineDetail,
  "repeatRule" | "repeatDayOfMonth" | "repeatDaysOfMonth" | "repeatLastDay" | "repeatMonthDays"
> {
  if (!cadence) return {};
  if (cadence === "monthly") {
    if (/\blast\s+day\s+of\s+(?:the|each|every)\s+month\b/iu.test(text)) {
      return { repeatRule: "last day of each month", repeatLastDay: true };
    }
    const postmarked = /\bpostmarked\s+by\s+the\s+(\d{1,2})(?:st|nd|rd|th)?\b/iu.exec(text);
    if (postmarked) {
      const day = Number(postmarked[1]);
      if (day >= 1 && day <= 31) {
        return {
          repeatRule: `postmarked by the ${ordinal(day)} of each month`,
          repeatDayOfMonth: day,
        };
      }
    }
    const listPatterns = [
      /\b(?:due|apply(?:\s+by)?|closes?|closing|deadline|postmarked(?:\s+by)?)\s+(?:on\s+)?the\s+((?:\d{1,2})(?:st|nd|rd|th)?(?:\s*(?:,|and|&)\s*\d{1,2}(?:st|nd|rd|th)?)*)\b(?!\s+of\s+the\s+next\s+month)/giu,
      /\b(?:each|every)\s+month\s+on\s+the\s+((?:\d{1,2})(?:st|nd|rd|th)?(?:\s*(?:,|and|&)\s*\d{1,2}(?:st|nd|rd|th)?)*)\b(?!\s+of\s+the\s+next\s+month)/giu,
    ];
    for (const pattern of listPatterns) {
      const found = pattern.exec(text);
      const days = found ? parseOrdinalDays(found[1] ?? "") : [];
      if (!days.length) continue;
      if (days.length === 1) {
        return {
          repeatRule: `due the ${ordinal(days[0]!)} of each month`,
          repeatDayOfMonth: days[0]!,
        };
      }
      return {
        repeatRule: `due the ${listOrdinals(days)} of each month`,
        repeatDaysOfMonth: days,
      };
    }
    const bareDay =
      /\b(?:by|on)\s+the\s+((?:\d{1,2})(?:st|nd|rd|th)?(?:\s*(?:,|and|&)\s*\d{1,2}(?:st|nd|rd|th)?)*)\b(?!\s+of\s+the\s+next\s+month)/iu.exec(
        text,
      );
    if (bareDay) {
      const before = text.slice(Math.max(0, bareDay.index - 24), bareDay.index);
      if (
        !/\b(?:open(?:s|ed|ing)?|winner|announced|selected|picked)\b[^.;]{0,24}$/iu.test(before)
      ) {
        const days = parseOrdinalDays(bareDay[1] ?? "");
        if (days.length === 1) {
          return {
            repeatRule: `due the ${ordinal(days[0]!)} of each month`,
            repeatDayOfMonth: days[0]!,
          };
        }
        if (days.length > 1) {
          return {
            repeatRule: `due the ${listOrdinals(days)} of each month`,
            repeatDaysOfMonth: days,
          };
        }
      }
    }
    return {};
  }
  if (cadence === "annual") {
    const cueDay = new RegExp(
      `\\b(?:closes?|closing|due|deadline|annual(?:ly)?|yearly)\\b(?:\\s+(?:on|by|is|to\\s+apply|each\\s+year|every\\s+year|annually|yearly))*\\s*[:\\-–—]?\\s*(?:on\\s+)?(${MONTH_TOKEN})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`,
      "iu",
    ).exec(text);
    const windowEnd = new RegExp(
      `\\b(?:to|through|until)\\s+(?:on\\s+)?(${MONTH_TOKEN})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`,
      "iu",
    ).exec(text);
    const closeDay = cueDay ?? windowEnd;
    if (closeDay) {
      const month = monthNumber(closeDay[1] ?? "");
      const day = Number(closeDay[2]);
      if (month && day >= 1 && day <= 31) {
        return {
          repeatRule: `closes ${LONG_MONTHS[month - 1]} ${day} each year`,
          repeatMonthDays: [{ month, day }],
        };
      }
    }
    return {};
  }
  if (cadence === "quarterly") {
    const days = parseMonthDays(text);
    if (days.length >= 2) {
      return {
        repeatRule: monthDaysText(days),
        repeatMonthDays: days,
      };
    }
  }
  return {};
}

export function hasDeadlineDetail(detail: DeadlineDetail | null | undefined): boolean {
  return Boolean(detail && (detail.time || detail.cadence));
}

export function storableDeadlineDetail(detail: DeadlineDetail): DeadlineDetail {
  const copy: DeadlineDetail = { ...detail };
  delete copy.nextExpectedDate;
  return copy;
}

export function normalizeDeadlineDetail(value: unknown): DeadlineDetail {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const record = value as Record<string, unknown>;
  const out: DeadlineDetail = {};
  if (typeof record["time"] === "string" && VALID_TIME.test(record["time"].trim())) {
    out.time = record["time"].trim();
  }
  if (out.time && typeof record["timeZone"] === "string") {
    const zone = record["timeZone"].trim();
    if (TIME_ZONE_LABELS.has(zone) || VALID_ZONE.test(zone)) out.timeZone = zone;
  }
  if (out.time && Array.isArray(record["conflictingTimes"])) {
    const conflicts = record["conflictingTimes"]
      .filter((entry): entry is string => typeof entry === "string")
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0 && entry.length <= 60)
      .slice(0, 4);
    if (conflicts.length) out.conflictingTimes = conflicts;
  }
  if (
    typeof record["cadence"] === "string" &&
    (CADENCES as readonly string[]).includes(record["cadence"])
  ) {
    out.cadence = record["cadence"] as DeadlineCadence;
  }
  if (!out.cadence) return out;
  if (typeof record["repeatRule"] === "string") {
    const rule = record["repeatRule"].replace(/\s+/gu, " ").trim().slice(0, 120);
    if (rule) out.repeatRule = rule;
  }
  if (
    typeof record["repeatDayOfMonth"] === "number" &&
    Number.isInteger(record["repeatDayOfMonth"]) &&
    record["repeatDayOfMonth"] >= 1 &&
    record["repeatDayOfMonth"] <= 31
  ) {
    out.repeatDayOfMonth = record["repeatDayOfMonth"];
  }
  if (Array.isArray(record["repeatDaysOfMonth"])) {
    const days = [
      ...new Set(
        record["repeatDaysOfMonth"].filter(
          (entry): entry is number =>
            typeof entry === "number" && Number.isInteger(entry) && entry >= 1 && entry <= 31,
        ),
      ),
    ]
      .sort((left, right) => left - right)
      .slice(0, 8);
    if (days.length) out.repeatDaysOfMonth = days;
  }
  if (record["repeatLastDay"] === true) out.repeatLastDay = true;
  if (Array.isArray(record["repeatMonthDays"])) {
    const seen = new Set<string>();
    const days: Array<{ month: number; day: number }> = [];
    for (const entry of record["repeatMonthDays"].slice(0, 16)) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const item = entry as { month?: unknown; day?: unknown };
      if (
        typeof item.month !== "number" ||
        typeof item.day !== "number" ||
        !Number.isInteger(item.month) ||
        !Number.isInteger(item.day) ||
        item.month < 1 ||
        item.month > 12 ||
        item.day < 1 ||
        item.day > 31
      ) {
        continue;
      }
      const key = `${item.month}-${item.day}`;
      if (seen.has(key)) continue;
      seen.add(key);
      days.push({ month: item.month, day: item.day });
    }
    if (days.length) {
      out.repeatMonthDays = days.sort(
        (left, right) => left.month - right.month || left.day - right.day,
      );
    }
  }
  return out;
}

function monthlyRuleDays(detail: DeadlineDetail, year: number, month: number): number[] {
  const last = daysInMonth(year, month);
  if (detail.repeatLastDay) return [last];
  const raw = detail.repeatDaysOfMonth?.length
    ? detail.repeatDaysOfMonth
    : detail.repeatDayOfMonth
      ? [detail.repeatDayOfMonth]
      : [];
  return [...new Set(raw.map((day) => Math.min(day, last)))].sort((a, b) => a - b);
}

function nextExpectedDate(
  detail: DeadlineDetail,
  closeDate: string | null | undefined,
  today: string,
  now?: Date,
): string | undefined {
  if (!detail.cadence) return undefined;
  const cadence = detail.cadence;
  const fixed = detail.repeatMonthDays ?? [];
  const hasClose = isIsoDate(closeDate);
  const localToday = (now && deadlineLocalDate(detail, now)) || today;
  const passedToday = (candidate: string) =>
    Boolean(now && candidate === localToday && deadlineInstantPassed(candidate, detail, now));
  if (fixed.length && (cadence === "annual" || cadence === "quarterly")) {
    const activeClose = hasClose && closeDate! >= localToday;
    const baseline = activeClose ? closeDate! : localToday;
    const inclusive = !activeClose;
    const startYear = Number(localToday.slice(0, 4));
    for (let offset = 0; offset <= 3; offset += 1) {
      for (const entry of fixed) {
        const candidate = makeIso(startYear + offset, entry.month, entry.day);
        if (
          candidate &&
          (inclusive ? candidate >= baseline : candidate > baseline) &&
          !passedToday(candidate)
        ) {
          return candidate;
        }
      }
    }
    return undefined;
  }
  if (
    cadence === "monthly" &&
    (detail.repeatLastDay || detail.repeatDayOfMonth || detail.repeatDaysOfMonth?.length)
  ) {
    const activeClose = hasClose && closeDate! >= localToday;
    const baseline = activeClose ? closeDate! : localToday;
    const inclusive = !activeClose;
    const [baseYear, baseMonth] = baseline.split("-").map(Number);
    let year = baseYear ?? 0;
    let month = baseMonth ?? 0;
    if (!year || !month) return undefined;
    for (let step = 0; step < 24; step += 1) {
      for (const day of monthlyRuleDays(detail, year, month)) {
        const candidate = makeIso(year, month, day);
        if (
          candidate &&
          (inclusive ? candidate >= baseline : candidate > baseline) &&
          !passedToday(candidate)
        ) {
          return candidate;
        }
      }
      month += 1;
      if (month > 12) {
        month = 1;
        year += 1;
      }
    }
    return undefined;
  }
  if (hasClose) {
    const step = (date: string): string | null => {
      if (cadence === "weekly") return addDays(date, 7);
      if (cadence === "monthly") return addMonths(date, 1);
      if (cadence === "quarterly") return addMonths(date, 3);
      return addMonths(date, 12);
    };
    if (closeDate! >= localToday) return step(closeDate!) ?? undefined;
    let current = closeDate!;
    let next = step(current);
    let guard = 0;
    while (
      next &&
      (next < localToday || (next === localToday && passedToday(next))) &&
      guard < 600
    ) {
      current = next;
      next = step(current);
      guard += 1;
    }
    return next ?? undefined;
  }
  return undefined;
}

const ZONE_IDS: Record<string, string> = {
  Eastern: "America/New_York",
  Central: "America/Chicago",
  Mountain: "America/Denver",
  Pacific: "America/Los_Angeles",
  Alaska: "America/Anchorage",
  Hawaii: "Pacific/Honolulu",
  Atlantic: "America/Halifax",
  UTC: "UTC",
  GMT: "UTC",
};

const pad2 = (value: number) => String(value).padStart(2, "0");

function zonedNow(now: Date, zone: string): { date: string; minutes: number } | null {
  if (zone === "local time") {
    return {
      date: `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`,
      minutes: now.getHours() * 60 + now.getMinutes(),
    };
  }
  const iana = ZONE_IDS[zone];
  if (iana) {
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: iana,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).formatToParts(now);
      const read = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
      const year = read("year");
      const month = read("month");
      const day = read("day");
      let hour = Number(read("hour"));
      if (hour === 24) hour = 0;
      const minute = Number(read("minute"));
      if (!year || !month || !day || !Number.isFinite(hour) || !Number.isFinite(minute)) {
        return null;
      }
      return { date: `${year}-${month}-${day}`, minutes: hour * 60 + minute };
    } catch {
      return null;
    }
  }
  const offsetMatch = /^(?:UTC|GMT)([+-])(\d{2}):(\d{2})$/u.exec(zone);
  if (!offsetMatch) return null;
  const sign = offsetMatch[1] === "-" ? -1 : 1;
  const offset = sign * (Number(offsetMatch[2]) * 60 + Number(offsetMatch[3]));
  const shifted = new Date(now.getTime() + offset * 60_000);
  return {
    date: `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`,
    minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
  };
}

/** The calendar date in the stated time zone, or null when the zone is unknown. */
export function deadlineLocalDate(
  detail: DeadlineDetail | null | undefined,
  now: Date = new Date(),
): string | null {
  if (!detail?.timeZone) return null;
  return zonedNow(now, detail.timeZone)?.date ?? null;
}

function detailTimeMinutes(time: string): number | null {
  if (time === "noon") return 12 * 60;
  if (time === "midnight") return 0;
  const match = /^(\d{1,2})(?::(\d{2}))? ([ap])\.m\.$/u.exec(time);
  if (!match) return null;
  const hour = (Number(match[1]) % 12) + (match[3] === "p" ? 12 : 0);
  return hour * 60 + Number(match[2] ?? 0);
}

/**
 * True only when the deadline date, stated time and stated time zone all put
 * the deadline in the past. A missing zone means the exact instant is unknown.
 */
export function deadlineInstantPassed(
  closeDate: string | null | undefined,
  detail: DeadlineDetail | null | undefined,
  now: Date = new Date(),
): boolean {
  if (typeof closeDate !== "string") return false;
  const closeDay = closeDate.slice(0, 10);
  if (!isIsoDate(closeDay)) return false;
  if (!detail?.time || !detail.timeZone || detail.conflictingTimes?.length) return false;
  const minutes = detailTimeMinutes(detail.time);
  if (minutes === null) return false;
  const current = zonedNow(now, detail.timeZone);
  if (!current) return false;
  if (current.date > closeDay) return true;
  if (current.date < closeDay) return false;
  return current.minutes >= minutes;
}

/**
 * Read exact time and repeat wording from deadline text. A close date anchors
 * the cycle; today is used only to compute the next expected date.
 */
export function extractDeadlineDetail(
  text: string | null | undefined,
  options: {
    closeDate?: string | null | undefined;
    today?: Date | string | undefined;
    now?: Date | undefined;
  } = {},
): DeadlineDetail {
  const source = typeof text === "string" ? text.replace(/\s+/gu, " ").trim() : "";
  if (!source) return {};
  const time = extractTime(source);
  const cadenceMatch = findCadence(source);
  const repeat = extractRepeatRule(source, cadenceMatch.cadence);
  const base: DeadlineDetail = {
    ...time,
    ...(cadenceMatch.cadence ? { cadence: cadenceMatch.cadence } : {}),
    ...repeat,
  };
  const today = isoOnly(options.today);
  const now = options.now ?? (options.today instanceof Date ? options.today : undefined);
  const next = nextExpectedDate(base, options.closeDate ?? null, today, now);
  return {
    ...base,
    ...(next ? { nextExpectedDate: next } : {}),
  };
}

/**
 * Stored scan facts win over re-reading older rows, but the next expected date
 * is always recomputed against today so it never goes stale.
 */
export function resolveDeadlineDetail(input: {
  text?: string | null | undefined;
  closeDate?: string | null | undefined;
  stored?: unknown;
  today?: Date | string | undefined;
  now?: Date | undefined;
}): DeadlineDetail {
  const stored = normalizeDeadlineDetail(input.stored);
  const derived = storableDeadlineDetail(
    extractDeadlineDetail(input.text ?? "", {
      closeDate: input.closeDate ?? null,
      today: input.today,
      now: input.now,
    }),
  );
  const merged = normalizeDeadlineDetail({ ...derived, ...stored });
  const now = input.now ?? (input.today instanceof Date ? input.today : undefined);
  const next = nextExpectedDate(merged, input.closeDate ?? null, isoOnly(input.today), now);
  return {
    ...merged,
    ...(next ? { nextExpectedDate: next } : {}),
  };
}

/** "5 p.m. Eastern", or "11:59 p.m. (time zone not stated)". */
export function deadlineTimeText(detail: DeadlineDetail | null | undefined): string | null {
  if (!detail?.time) return null;
  const zone = detail.timeZone ? ` ${detail.timeZone}` : " (time zone not stated)";
  let label = `${detail.time}${zone}`;
  if (detail.conflictingTimes?.length) {
    label += ` (the page also lists ${detail.conflictingTimes.join(" and ")}; confirm which time is correct)`;
  }
  return label;
}

/** "Repeats monthly (last day of each month); next expected Dec 31, 2026 (...)" */
export function deadlineRepeatText(detail: DeadlineDetail | null | undefined): string | null {
  if (!detail?.cadence) return null;
  const words: Record<DeadlineCadence, string> = {
    annual: "annually",
    quarterly: "quarterly",
    monthly: "monthly",
    weekly: "weekly",
  };
  let label = `Repeats ${words[detail.cadence]}`;
  if (detail.repeatRule) label += ` (${detail.repeatRule})`;
  if (detail.nextExpectedDate) {
    label += `; next expected ${formatDeadlineDate(detail.nextExpectedDate)} (based on the stated ${detail.cadence} cycle, not confirmed by the funder)`;
  } else {
    label += "; next date not stated";
  }
  return label;
}
