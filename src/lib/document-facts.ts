import { US_STATE_OPTIONS } from "@/lib/intake-choices";

/**
 * Facts an uploaded document prints about the business: legal name, EIN, UEI,
 * formation date, address, size and revenue. Each fact keeps the line it came
 * from, so the applicant can check it. Nothing is inferred from a file name, a
 * description, or the AI review: only from text the document itself prints.
 */
export type DocumentFactKey =
  | "legal_name"
  | "ein"
  | "uei"
  | "formation_date"
  | "state_of_formation"
  | "business_address"
  | "naics_code"
  | "annual_revenue"
  | "employee_count"
  | "months_in_business";

export type DocumentFact = {
  key: DocumentFactKey;
  label: string;
  /** The value as printed, cleaned of extra spacing. */
  value: string;
  /** Number for a numeric profile column; absent for text columns. */
  numberValue?: number;
  /** The document line that carries the value, for the applicant to check. */
  evidence: string;
};

/** The `profiles` column each fact fills. A missing column means "not added yet". */
export const DOCUMENT_FACT_COLUMNS: Record<DocumentFactKey, string> = {
  legal_name: "legal_name",
  ein: "ein",
  uei: "uei",
  formation_date: "formation_date",
  state_of_formation: "state_of_formation",
  business_address: "business_address",
  naics_code: "naics_code",
  annual_revenue: "annual_revenue",
  employee_count: "employee_count",
  months_in_business: "months_in_business",
};

const FACT_LABELS: Record<DocumentFactKey, string> = {
  legal_name: "Legal business name",
  ein: "EIN",
  uei: "UEI",
  formation_date: "Formation date",
  state_of_formation: "State of formation",
  business_address: "Business address",
  naics_code: "NAICS code",
  annual_revenue: "Annual revenue",
  employee_count: "Employees",
  months_in_business: "Months in business",
};

const MAX_EVIDENCE = 160;

function cleanLine(line: string): string {
  return line.replace(/\s+/g, " ").trim();
}

function evidence(line: string): string {
  const cleaned = cleanLine(line);
  return cleaned.length > MAX_EVIDENCE ? `${cleaned.slice(0, MAX_EVIDENCE - 1)}…` : cleaned;
}

function lines(text: string): string[] {
  return text
    .split(/\r\n|\r|\n/)
    .map(cleanLine)
    .filter((line) => line.length > 0);
}

/** Money and counts are read only from a labelled line, never from a total. */
function firstMoney(value: string): number | null {
  const match = /\$?\s*([0-9][0-9,]{3,})(?:\.\d{2})?/u.exec(value);
  if (!match) return null;
  const amount = Number(match[1]!.replaceAll(",", ""));
  if (!Number.isFinite(amount) || amount <= 0 || amount >= 1_000_000_000_000) return null;
  return amount;
}

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

/** Only a complete date is accepted, so a bare year cannot become a date. */
function parseFullDate(value: string): Date | null {
  const numeric = /\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/u.exec(value);
  if (numeric) {
    const [, month, day, year] = numeric;
    const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    if (!Number.isNaN(date.getTime()) && date.getUTCMonth() === Number(month) - 1) return date;
  }
  const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/u.exec(value);
  if (iso) {
    const [, year, month, day] = iso;
    const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    if (!Number.isNaN(date.getTime()) && date.getUTCMonth() === Number(month) - 1) return date;
  }
  const named = new RegExp(`\\b(${MONTHS.join("|")})\\s+(\\d{1,2}),?\\s+(\\d{4})\\b`, "iu").exec(
    value,
  );
  if (named) {
    const month = MONTHS.indexOf(named[1]!.toLowerCase());
    const date = new Date(Date.UTC(Number(named[3]), month, Number(named[2])));
    if (!Number.isNaN(date.getTime()) && date.getUTCMonth() === month) return date;
  }
  return null;
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function monthsBetween(from: Date, to: Date): number | null {
  if (from.getTime() > to.getTime()) return null;
  const months =
    (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth());
  return months >= 0 && months <= 1_200 ? months : null;
}

function stateCode(value: string): string | null {
  // A full state name is checked first, so "South Carolina" is not read as the
  // two-letter code of another state.
  for (const [code, name] of US_STATE_OPTIONS) {
    if (new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}\\b`, "iu").test(value))
      return code;
  }
  const upper = value.toUpperCase();
  for (const [code] of US_STATE_OPTIONS) {
    if (new RegExp(`\\b${code}\\b`, "u").test(upper)) return code;
  }
  return null;
}

const EIN_CONTEXT =
  /\b(?:e\.?i\.?n\.?|eid|employer identification(?: number)?|employer id(?:entification)?(?: number)?|taxpayer identification(?: number)?|federal tax id|tax id|tin)\b/iu;
const EIN_NUMBER = /(?:^|\D)(\d{2})[-\s\u2010-\u2015]?(\d{7})(?=\D|$)/u;
const UEI_CONTEXT = /\b(?:uei|unique entity id|unique entity identifier)\b/iu;
const UEI_NUMBER = /\b([A-HJ-NP-Z0-9]{12})\b/u;
const LEGAL_NAME_INLINE =
  /^(?:legal(?:\s+business)?\s+name|business\s+name|entity\s+name|organization\s+name|name\s+of\s+(?:the\s+)?(?:organization|company|business|applicant)|(?:applicant|taxpayer)\s+(?:legal\s+)?name)\s*[:#-]\s*(.+)$/iu;
const LEGAL_NAME_LABEL_ONLY =
  /^(?:legal(?:\s+business)?\s+name|business\s+name|entity\s+name|organization\s+name|name\s+of\s+(?:the\s+)?(?:organization|company|business|applicant)|(?:applicant|taxpayer)\s+(?:legal\s+)?name)\s*[:#-]?\s*$/iu;
const LEGAL_NAME_HEADING =
  /\b(?:employer|identification|address|revenue|employees|headcount|naics|formation|incorporat|signature|date|tax|uei|ein|telephone|phone|email|fax|city|state|zip)\b/iu;
const ENTITY_SUFFIX =
  /\b(?:llc|l\.l\.c\.?|pllc|p\.l\.l\.c\.?|inc\.?|incorporated|corp\.?|corporation|co\.?|company|ltd\.?|limited|lp|l\.p\.|llp|l\.l\.p\.|pc|p\.c\.|plc|nonprofit|non-profit|association|foundation)\b/iu;
const ADDRESS_LABEL =
  /^(?:principal\s+(?:place\s+of\s+business|office|address)|business\s+address|physical\s+address|street\s+address|mailing\s+address|address)(?:\s*,?\s*(?:city|state|zip).*)?\s*[:#-]?\s*$/iu;
const ADDRESS_INLINE =
  /^(?:principal\s+(?:place\s+of\s+business|office|address)|business\s+address|physical\s+address|street\s+address|mailing\s+address|address)\s*[:#-]\s*(.+)$/iu;

function findEin(value: string): string | null {
  const match = EIN_NUMBER.exec(value);
  return match ? `${match[1]}-${match[2]}` : null;
}

function cleanEntityName(value: string): string {
  return value
    .replace(/\s*\(.*?\)\s*$/u, "")
    .replace(/[.,;]+$/u, "")
    .trim();
}

/**
 * Reads the facts a document prints. The first match for each key wins, and the
 * key is dropped when the line does not carry a usable value.
 */
export function extractDocumentFacts(text: string, options: { now?: Date } = {}): DocumentFact[] {
  const now = options.now ?? new Date();
  const found = new Map<DocumentFactKey, DocumentFact>();
  const add = (key: DocumentFactKey, value: string, line: string, numberValue?: number) => {
    if (found.has(key)) return;
    const trimmed = cleanLine(value);
    if (!trimmed) return;
    found.set(key, {
      key,
      label: FACT_LABELS[key],
      value: trimmed,
      ...(numberValue === undefined ? {} : { numberValue }),
      evidence: evidence(line),
    });
  };

  const documentLines = lines(text);
  for (const [index, line] of documentLines.entries()) {
    const nextLine = documentLines[index + 1];
    if (!found.has("legal_name")) {
      const match = LEGAL_NAME_INLINE.exec(line);
      let value = match ? cleanEntityName(match[1]!) : "";
      let valueLine = line;
      if (!match && LEGAL_NAME_LABEL_ONLY.test(line) && nextLine) {
        const candidate = cleanEntityName(nextLine);
        if (
          candidate.length >= 2 &&
          candidate.length <= 120 &&
          /[a-z]/iu.test(candidate) &&
          !LEGAL_NAME_HEADING.test(candidate)
        ) {
          value = candidate;
          valueLine = nextLine;
        }
      }
      if (value.length >= 2 && value.length <= 120) add("legal_name", value, valueLine);
      // IRS letters often print the business name on its own line above the
      // EIN. Accept a standalone line that carries a clear entity suffix.
      if (!found.has("legal_name")) {
        const standalone = cleanEntityName(line);
        if (
          standalone.length >= 2 &&
          standalone.length <= 120 &&
          ENTITY_SUFFIX.test(standalone) &&
          !LEGAL_NAME_HEADING.test(standalone) &&
          !EIN_NUMBER.test(standalone)
        )
          add("legal_name", standalone, line);
      }
    }

    if (!found.has("ein")) {
      if (EIN_CONTEXT.test(line)) {
        const fromLine = findEin(line);
        if (fromLine) add("ein", fromLine, line);
        else if (nextLine) {
          const fromNext = findEin(nextLine);
          if (fromNext) add("ein", fromNext, nextLine);
        }
      }
    }

    if (!found.has("uei") && UEI_CONTEXT.test(line)) {
      const fromLine = UEI_NUMBER.exec(line.toUpperCase());
      if (fromLine) add("uei", fromLine[1]!, line);
      else if (nextLine) {
        const fromNext = /^\s*(?:uei\s*[:#-]?\s*)?([A-HJ-NP-Z0-9]{12})(?:\s|$)/iu.exec(
          nextLine.toUpperCase(),
        );
        if (fromNext) add("uei", fromNext[1]!, nextLine);
      }
    }

    if (
      !found.has("formation_date") ||
      !found.has("state_of_formation") ||
      !found.has("months_in_business")
    ) {
      const formationLabel =
        /\b(?:date\s+of\s+formation|formation\s+date|formed(?:\s+on)?|date\s+incorporated|incorporated\s+on|organized\s+on|date\s+of\s+organization|effective\s+date|registered\s+on)\b/iu.test(
          line,
        );
      const startedLabel =
        /\b(?:founded(?:\s+in)?|established(?:\s+in)?|in\s+business\s+since|started\s+operations(?:\s+in|\s+on)?|opened\s+(?:in|on))\b/iu.test(
          line,
        );
      if (formationLabel || startedLabel) {
        const date = parseFullDate(line) ?? (nextLine ? parseFullDate(nextLine) : null);
        const dateLine = parseFullDate(line) ? line : nextLine ?? line;
        if (date) {
          if ((formationLabel || startedLabel) && !found.has("formation_date"))
            add("formation_date", isoDate(date), dateLine);
          if (startedLabel && !found.has("months_in_business")) {
            const months = monthsBetween(date, now);
            if (months !== null) add("months_in_business", `${months}`, dateLine, months);
          }
        }
      }
      if (!found.has("state_of_formation")) {
        const stateLabel =
          /\b(?:state\s+of\s+formation|state\s+of\s+organization|state\s+of\s+incorporation|jurisdiction\s+of\s+(?:formation|incorporation)|organized\s+under\s+the\s+laws\s+of|formed\s+in)\b/iu.test(
            line,
          );
        if (stateLabel) {
          const inlineCode = stateCode(line);
          const nextCode =
            !inlineCode && nextLine && nextLine.length <= 40 ? stateCode(nextLine) : null;
          const code = inlineCode ?? nextCode;
          if (code)
            add("state_of_formation", code, inlineCode ? line : nextLine ?? line);
        }
      }
    }

    if (!found.has("business_address")) {
      const inline = ADDRESS_INLINE.exec(line);
      let value = inline ? inline[1]!.trim() : "";
      let valueLine = line;
      if (!inline && ADDRESS_LABEL.test(line) && nextLine) {
        value = nextLine.trim();
        valueLine = nextLine;
      }
      if (/\d/u.test(value) && value.length >= 8 && value.length <= 160)
        add("business_address", value, valueLine);
    }

    if (!found.has("naics_code")) {
      const match = /\bNAICS(?:\s*(?:code|#))?\s*[:#-]?\s*(\d{6})\b/iu.exec(line);
      if (match) add("naics_code", match[1]!, line);
    }

    if (!found.has("annual_revenue")) {
      const revenueLabel =
        /\b(?:annual\s+revenue|annual\s+(?:gross\s+)?revenue|gross\s+receipts|gross\s+revenue|total\s+revenue|annual\s+sales|total\s+income)\b/iu;
      if (
        revenueLabel.test(line) &&
        !/\b(?:request(?:ed)?|grant|loan|budget|project(?:ed)?|forecast)\b/iu.test(line)
      ) {
        const amount = firstMoney(line.replace(revenueLabel, " "));
        if (amount !== null && amount >= 1_000)
          add("annual_revenue", `$${amount.toLocaleString("en-US")}`, line, amount);
      }
    }

    if (!found.has("employee_count")) {
      const match =
        /\b(\d{1,5})\s+(?:full[- ]time|part[- ]time|total)?\s*(?:employees|staff\s+members|workers)\b/iu.exec(
          line,
        ) ??
        /\b(?:employees|number\s+of\s+employees|headcount|employee\s+count)\s*[:#-]?\s*(\d{1,5})\b/iu.exec(
          line,
        );
      if (match) {
        const count = Number(match[1]);
        if (Number.isFinite(count) && count > 0 && count <= 1_000_000)
          add("employee_count", `${count}`, line, count);
      }
    }

    if (found.size === Object.keys(DOCUMENT_FACT_COLUMNS).length) break;
  }

  return [...found.values()];
}

export type DocumentFactUpdate = {
  /** Column values to write. Empty when nothing can be written yet. */
  update: Record<string, string | number>;
  /** The facts this update writes, for the applicant-facing message. */
  applied: DocumentFact[];
  /** Facts found but held back because the field already has an answer. */
  kept: DocumentFact[];
};

/**
 * Builds the profile update for the facts the profile row can hold. It fills an
 * empty column only, so an answer the applicant gave is never replaced. A column
 * that the database has not added yet is skipped, not written blind.
 */
export function documentFactUpdate(
  facts: readonly DocumentFact[],
  profileRow: object | null | undefined,
): DocumentFactUpdate {
  const source = (profileRow ?? {}) as Record<string, unknown>;
  const update: Record<string, string | number> = {};
  const applied: DocumentFact[] = [];
  const kept: DocumentFact[] = [];
  for (const fact of facts) {
    const column = DOCUMENT_FACT_COLUMNS[fact.key];
    if (!(column in source)) continue;
    const current = source[column];
    if (current !== null && current !== undefined && String(current).trim() !== "") {
      kept.push(fact);
      continue;
    }
    update[column] = fact.numberValue ?? fact.value;
    applied.push(fact);
  }
  return { update, applied, kept };
}
