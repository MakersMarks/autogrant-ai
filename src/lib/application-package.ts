import { strToU8, zipSync } from "fflate";
import {
  budgetCategoryLabel,
  buildBudgetJustification,
  formatMoney as money,
  type BudgetCalculation,
  type BudgetInput,
} from "@/lib/budget";
import type { GrantRequirementBOM } from "@/lib/ai/rfp-parser";
import { parseLocation } from "@/lib/grants-gov/rules";
import { grantDocumentLabel, sameGrantDocument } from "@/lib/grants/grant-needs";
import {
  portalFileNaming,
  portalFileSegment,
  portalSafeFileName,
  type PortalFileNamingInput,
} from "@/lib/grants/portal-file-names";

export type PackageApplicant = {
  name?: string;
  projectName?: string;
  email?: string;
  phone?: string;
  entityType?: string;
  industry?: string;
  sector?: string;
  lifecycleStage?: string;
  location?: string;
  state?: string;
  county?: string;
  fundingGoal?: string;
  fundingPurpose?: string;
  demographics?: readonly string[];
};

type PackageBlock =
  | { kind: "paragraph"; text: string }
  | {
      kind: "line";
      text: string;
      bold?: boolean;
      size?: number;
      align?: "left" | "center" | "right";
    }
  | { kind: "bullet"; text: string }
  | { kind: "spacer"; height?: number }
  | { kind: "rule" }
  | { kind: "signature"; name: string; title: string; date?: string };

type PackageTable = {
  columns: Array<{ label: string; width: number; align?: "left" | "right" }>;
  rows: string[][];
  /** Row indexes rendered in bold, such as totals. */
  emphasis?: number[];
  /** Row indexes preceded by a horizontal rule. */
  rulesBefore?: number[];
  /** Columns rendered in bold, used for form-style labels. */
  boldColumns?: number[];
  /** Set false for form grids that have no header row. */
  header?: boolean;
};

type PackageSection = {
  title: string;
  body?: string | undefined;
  blocks?: PackageBlock[] | undefined;
  table?: PackageTable | undefined;
  /** Start this section on a new page (used for long attachments such as a justification). */
  pageBreakBefore?: boolean | undefined;
};

type PackageMeta = {
  /** Reviewer-facing document name, e.g. "Executive Summary". */
  label?: string | undefined;
  program?: string | undefined;
  applicant?: string | undefined;
  project?: string | undefined;
  request?: string | undefined;
  preparedOn?: string | undefined;
};

export type PackageDocument = {
  fileName: string;
  sections: PackageSection[];
  meta?: PackageMeta;
  /** Letters supply their own letterhead; skip the generated identifying block. */
  suppressTitleBlock?: boolean;
};

type PackageAttachment = {
  fileName: string;
  bytes: Uint8Array;
};

const WIN_ANSI_SPECIALS: Record<string, number> = {
  "€": 0x80,
  "‚": 0x82,
  ƒ: 0x83,
  "„": 0x84,
  "…": 0x85,
  "†": 0x86,
  "‡": 0x87,
  ˆ: 0x88,
  "‰": 0x89,
  Š: 0x8a,
  "‹": 0x8b,
  Œ: 0x8c,
  Ž: 0x8e,
  "‘": 0x91,
  "’": 0x92,
  "“": 0x93,
  "”": 0x94,
  "•": 0x95,
  "–": 0x96,
  "—": 0x97,
  "˜": 0x98,
  "™": 0x99,
  š: 0x9a,
  "›": 0x9b,
  œ: 0x9c,
  ž: 0x9e,
  Ÿ: 0x9f,
};
const PDF_TEXT_SUBSTITUTIONS: Record<string, string> = {
  "≤": "<=",
  "≥": ">=",
  "−": "-",
  "→": "->",
  "×": "x",
};

function pdfLiteral(text: string) {
  let encoded = "";
  const normalized = [...text].map((char) => PDF_TEXT_SUBSTITUTIONS[char] ?? char).join("");
  for (const char of normalized) {
    const code = char.codePointAt(0)!;
    const byte =
      WIN_ANSI_SPECIALS[char] ?? (code <= 0xff && !(code >= 0x80 && code <= 0x9f) ? code : null);
    if (byte === null)
      throw new Error(
        `PDF export does not support the character "${char}". Remove it or use the DOCX export.`,
      );
    if (byte === 0x28 || byte === 0x29 || byte === 0x5c)
      encoded += `\\${String.fromCharCode(byte)}`;
    else if (byte < 0x20 || byte >= 0x7f) encoded += `\\${byte.toString(8).padStart(3, "0")}`;
    else encoded += String.fromCharCode(byte);
  }
  return `(${encoded})`;
}

// Standard AFM advance widths, in 1/1000 em, for characters 32-126. Exact metrics
// let the generator right-align money and size tables the way a typeset grant
// budget does, without shipping a full font parser.
const TIMES_ROMAN = [
  250, 333, 408, 500, 500, 833, 778, 333, 333, 333, 500, 564, 250, 333, 250, 278, 500, 500, 500,
  500, 500, 500, 500, 500, 500, 500, 278, 278, 564, 564, 564, 444, 921, 722, 667, 667, 722, 611,
  556, 722, 722, 333, 389, 722, 611, 889, 722, 722, 556, 722, 667, 556, 611, 722, 722, 944, 722,
  722, 611, 333, 278, 333, 469, 500, 333, 444, 500, 444, 500, 444, 333, 500, 500, 278, 278, 500,
  278, 778, 500, 500, 500, 500, 333, 389, 278, 500, 500, 722, 500, 500, 444, 480, 200, 480, 541,
];
const TIMES_BOLD = [
  250, 333, 555, 500, 500, 1000, 833, 278, 333, 333, 500, 570, 250, 333, 250, 278, 500, 500, 500,
  500, 500, 500, 500, 500, 500, 500, 333, 333, 570, 570, 570, 500, 930, 722, 667, 722, 722, 667,
  611, 778, 778, 389, 500, 778, 667, 944, 722, 778, 611, 778, 722, 556, 667, 722, 722, 1000, 722,
  722, 667, 333, 278, 333, 581, 500, 333, 500, 556, 444, 556, 444, 333, 500, 556, 278, 333, 556,
  278, 833, 556, 500, 556, 556, 444, 389, 333, 556, 500, 722, 500, 500, 444, 394, 220, 394, 520,
];
const HELVETICA = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
  556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667,
  611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
  667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500,
  222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const HELVETICA_BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
  556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667,
  611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
  667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556,
  278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
];

type PdfFontFamily = "times" | "helvetica" | "courier";
type PdfFace = "regular" | "bold";
type BodyPart =
  | { kind: "paragraph"; text: string }
  | { kind: "bullet"; text: string }
  | { kind: "table"; table: PackageTable };

/**
 * Remove inline Markdown a writer leaves in a body: headings, bold, italics,
 * code and links. The exporter lays text out itself, so a marker that survives
 * would print as literal asterisks or hashes in a funder's copy.
 */
function stripInlineMarkup(text: string) {
  return text
    .replace(/^#{1,6}\s+/u, "")
    .replace(/\*\*(.+?)\*\*/gu, "$1")
    .replace(/__(.+?)__/gu, "$1")
    .replace(/(^|\s)\*(\S(?:.*?\S)?)\*/gu, "$1$2")
    .replace(/(^|\s)_(\S(?:.*?\S)?)_(\s|$)/gu, "$1$2$3")
    .replace(/`([^`]+)`/gu, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/gu, "$1")
    .replace(/^\s{0,3}>\s?/u, "")
    .trim();
}

/**
 * Read the small amount of Markdown that narrative generators emit: block
 * paragraphs, dash bullets, and pipe tables. A pipe table is rendered as a real
 * table rather than a row of literal pipes, which is the difference between a
 * grant budget/work plan and a text dump.
 */
function parseBody(body: string): BodyPart[] {
  const parts: BodyPart[] = [];
  const lines = body.split(/\r?\n/u);
  let paragraph: string[] = [];
  const flush = () => {
    if (!paragraph.length) return;
    parts.push({ kind: "paragraph", text: paragraph.join(" ") });
    paragraph = [];
  };
  for (let index = 0; index < lines.length; index += 1) {
    const line = stripInlineMarkup(lines[index]!.trim());
    if (!line) {
      flush();
      continue;
    }
    if (/^\|.*\|$/u.test(line) && /^\|[\s:|-]+\|$/u.test(lines[index + 1]?.trim() ?? "")) {
      flush();
      const rows: string[][] = [];
      const first = line
        .split("|")
        .slice(1, -1)
        .map((cell) => stripInlineMarkup(cell.trim()));
      index += 2;
      while (index < lines.length && /^\|.*\|$/u.test(lines[index]!.trim())) {
        rows.push(
          lines[index]!.trim()
            .split("|")
            .slice(1, -1)
            .map((cell) => stripInlineMarkup(cell.trim())),
        );
        index += 1;
      }
      index -= 1;
      const numeric = first.map(
        (_, column) =>
          rows.length > 0 &&
          rows.every(
            (row) => !row[column] || /^[$€£]\s?[\d,.]+$|^\d+(?:\.\d+)?%$/u.test(row[column]!),
          ),
      );
      const weights = first.map((_, column) =>
        Math.min(
          420,
          Math.max(
            8,
            rows.reduce((total, row) => total + (row[column] ?? "").length, 0),
          ),
        ),
      );
      const totalWeight = weights.reduce((total, weight) => total + weight, 0);
      const minimum = 1 / (first.length * 3);
      const spare = 1 - minimum * first.length;
      parts.push({
        kind: "table",
        table: {
          columns: first.map((label, column) => ({
            label,
            width: minimum + (spare * weights[column]!) / totalWeight,
            ...(numeric[column] ? { align: "right" as const } : {}),
          })),
          rows,
        },
      });
      continue;
    }
    const bullet = /^[-•]\s+(.*)$/u.exec(line);
    if (bullet) {
      flush();
      parts.push({ kind: "bullet", text: bullet[1]! });
      continue;
    }
    paragraph.push(line);
  }
  flush();
  return parts;
}

function measure(text: string, family: PdfFontFamily, face: PdfFace, size: number) {
  if (family === "courier") return text.length * 0.6 * size;
  const table =
    family === "times"
      ? face === "bold"
        ? TIMES_BOLD
        : TIMES_ROMAN
      : face === "bold"
        ? HELVETICA_BOLD
        : HELVETICA;
  let width = 0;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    width += (code >= 32 && code <= 126 ? table[code - 32]! : 500) / 1000;
  }
  return width * size;
}

function wrapText(
  text: string,
  maxWidth: number,
  family: PdfFontFamily,
  face: PdfFace,
  size: number,
) {
  const words = text.split(/\s+/u).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && measure(candidate, family, face, size) > maxWidth) {
      lines.push(line);
      line = word;
    } else if (!line && measure(word, family, face, size) > maxWidth) {
      let fragment = "";
      for (const char of word) {
        if (measure(fragment + char, family, face, size) > maxWidth && fragment) {
          lines.push(fragment);
          fragment = char;
        } else fragment += char;
      }
      line = fragment;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

type PdfOptions = {
  /** Times is the common grant-review standard; Helvetica is the usual alternative. */
  fontFamily?: PdfFontFamily;
  fontSize?: number;
  /** Margin in PDF points; 72 points = one inch. */
  margin?: number;
  /** Left running header, usually the applicant and project. */
  header?: string;
  /** Right running header, usually the program name. */
  headerRight?: string;
  /** Left running footer; page numbers are printed opposite. */
  footer?: string;
  pageNumbers?: boolean;
};

const PDF_FONTS: Record<PdfFontFamily, { regular: string; bold: string }> = {
  times: { regular: "Times-Roman", bold: "Times-Bold" },
  helvetica: { regular: "Helvetica", bold: "Helvetica-Bold" },
  courier: { regular: "Courier", bold: "Courier-Bold" },
};

type PdfOp = { x: number; text: string; face: PdfFace; size: number };
type PdfLine = {
  ops: PdfOp[];
  height: number;
  gap: number;
  rule?: "thin" | "strong";
  keepWithNext?: boolean;
  keepTogether?: number;
  rowStart?: boolean;
  rowHeight?: number;
  header?: PdfLine[];
  pageBreak?: boolean;
  paraStart?: boolean;
  paraEnd?: boolean;
};

function num(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function countPdfPages(bytes: Uint8Array): number {
  const text = new TextDecoder("latin1").decode(bytes);
  return Number(/\/Count\s+(\d+)/u.exec(text)?.[1] ?? 0) || 1;
}

function formatDate(value?: string) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return value ?? "";
  return date.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function sentenceCase(text: string) {
  const trimmed = text.trim();
  if (!trimmed) return "";
  if (trimmed === trimmed.toUpperCase() && trimmed.length > 3) {
    return trimmed.charAt(0) + trimmed.slice(1).toLowerCase();
  }
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

/**
 * Lay out one reviewer-facing document. The visual grammar is the one grant
 * reviewers expect: an identifying block, numbered bold headings, block
 * paragraphs, real tables, a running header and "Page X of Y" footer.
 */
function layoutPdf(document: PackageDocument, options: PdfOptions) {
  const family = options.fontFamily ?? "times";
  const fontSize = Math.min(14, Math.max(9, options.fontSize ?? 11));
  const headingSize = Math.min(15, fontSize + 1.5);
  const smallSize = Math.max(8.5, fontSize - 1.5);
  const leading = Math.round(fontSize * 1.45);
  const margin = Math.min(108, Math.max(36, options.margin ?? 72));
  const contentWidth = 612 - margin * 2;
  const header = options.header?.trim() ?? "";
  const headerRight = options.headerRight?.trim() ?? "";
  const titleLead = Math.round(headingSize * 1.3);
  const contentTop = 792 - margin - (header ? titleLead : 0);
  const bottomLimit = margin + (options.pageNumbers === false ? 12 : leading);
  const meta = document.meta;
  const lines: PdfLine[] = [];

  const push = (line: PdfLine) => lines.push(line);
  const textLine = (
    text: string,
    face: PdfFace,
    size: number,
    gap = 0,
    x = margin,
    align?: "left" | "center" | "right",
  ) => {
    const width = measure(text, family, face, size);
    const position =
      align === "center"
        ? margin + (contentWidth - width) / 2
        : align === "right"
          ? margin + contentWidth - width
          : x;
    push({ ops: [{ x: position, text, face, size }], height: Math.round(size * 1.35), gap });
  };
  const paragraph = (text: string, gap: number, indent = 0, hanging = 0) => {
    const available = contentWidth - indent;
    const wrapped = wrapText(text, available, family, "regular", fontSize);
    const firstIndex = lines.length;
    wrapped.forEach((line, index) => {
      push({
        ops: [
          {
            x: margin + indent + (index > 0 ? hanging : 0),
            text: line,
            face: "regular",
            size: fontSize,
          },
        ],
        height: leading,
        gap: index === 0 ? gap : 0,
      });
    });
    // Mark paragraph boundaries so a single last line never starts a page alone.
    if (lines[firstIndex]) lines[firstIndex]!.paraStart = true;
    if (lines.length > firstIndex) lines[lines.length - 1]!.paraEnd = true;
  };

  if (meta && !document.suppressTitleBlock) {
    const label = meta.label ?? document.fileName.replace(/\.[^.]+$/u, "");
    const program = meta.program ? sentenceCase(meta.program) : "";
    push({
      ops: [{ x: margin, text: label.toUpperCase(), face: "bold", size: headingSize + 2 }],
      height: Math.round((headingSize + 2) * 1.3),
      gap: 0,
    });
    if (program)
      push({
        ops: [{ x: margin, text: program, face: "regular", size: fontSize + 0.5 }],
        height: Math.round((fontSize + 0.5) * 1.35),
        gap: 2,
      });
    push({ ops: [], height: 10, gap: 0, rule: "strong" });
    if (meta.applicant)
      push({
        ops: [{ x: margin, text: meta.applicant, face: "bold", size: fontSize }],
        height: leading,
        gap: 8,
      });
    const second = [meta.project, meta.request].filter(Boolean).join("  |  ");
    if (second)
      push({
        ops: [{ x: margin, text: second, face: "regular", size: smallSize }],
        height: Math.round(smallSize * 1.4),
        gap: 1,
      });
    if (meta.preparedOn)
      push({
        ops: [{ x: margin, text: `Prepared ${meta.preparedOn}`, face: "regular", size: smallSize }],
        height: Math.round(smallSize * 1.4),
        gap: 1,
      });
    push({ ops: [], height: 12, gap: 4, rule: "thin" });
  } else if (!document.suppressTitleBlock) {
    textLine(document.fileName.replace(/\.[^.]+$/u, ""), "bold", headingSize, 0);
    push({ ops: [], height: 8, gap: 0, rule: "thin" });
  }

  const renderTable = (table: PackageTable) => {
    const tableStart = lines.length;
    const positions: Array<{ x: number; width: number }> = [];
    let cursor = margin;
    for (const column of table.columns) {
      const width = contentWidth * column.width;
      positions.push({ x: cursor, width });
      cursor += width;
    }
    const cellLines = (row: string[], face: PdfFace, size: number) =>
      row.map((cell, index) => {
        const column = table.columns[index]!;
        return wrapText(cell, positions[index]!.width - 8, family, face, size);
      });
    const pushRow = (row: string[], face: PdfFace, rowIndex: number) => {
      const cells = cellLines(row, face, smallSize);
      const gap = rowIndex <= 0 ? 6 : 2;
      if (table.rulesBefore?.includes(rowIndex)) push({ ops: [], height: 2, gap: 8, rule: "thin" });
      const linesInRow = Math.max(...cells.map((cell) => cell.length));
      for (let lineIndex = 0; lineIndex < linesInRow; lineIndex += 1) {
        const ops: PdfOp[] = [];
        cells.forEach((cell, cellIndex) => {
          const text = cell[lineIndex];
          if (!text) return;
          const column = table.columns[cellIndex]!;
          const bold = face === "bold" || table.boldColumns?.includes(cellIndex);
          const width = measure(text, family, bold ? "bold" : "regular", smallSize);
          const x =
            column.align === "right"
              ? positions[cellIndex]!.x + positions[cellIndex]!.width - 4 - width
              : positions[cellIndex]!.x + (cellIndex === 0 ? 0 : 2);
          ops.push({ x, text, face: bold ? "bold" : "regular", size: smallSize });
        });
        push({ ops, height: Math.round(fontSize * 1.3), gap: lineIndex === 0 ? gap : 0 });
      }
      if (rowIndex < 0) push({ ops: [], height: 2, gap: 2, rule: "thin" });
    };
    let headerLines: PdfLine[] = [];
    if (table.header !== false) {
      const headerStart = lines.length;
      pushRow(
        table.columns.map((column) => column.label),
        "bold",
        -1,
      );
      headerLines = lines.slice(headerStart);
    }
    table.rows.forEach((row, index) => {
      const emphasis = table.emphasis?.includes(index);
      const rowStart = lines.length;
      pushRow(row, emphasis ? "bold" : "regular", index);
      const rowLines = lines.slice(rowStart);
      if (rowLines.length) {
        rowLines[0]!.rowStart = true;
        rowLines[0]!.rowHeight = rowLines.reduce(
          (total, line) => total + line.height + line.gap,
          0,
        );
        rowLines[0]!.header = headerLines;
      }
    });
    push({ ops: [], height: 4, gap: 0 });
    const tableHeight = lines
      .slice(tableStart)
      .reduce((total, line) => total + line.height + line.gap, 0);
    // Short tables stay together; longer ones split between rows and repeat the header.
    if (tableHeight < 150) lines[tableStart]!.keepTogether = tableHeight;
  };

  for (const section of document.sections) {
    if (section.pageBreakBefore && lines.length)
      push({ ops: [], height: 0, gap: 0, pageBreak: true });
    if (section.title.trim())
      push({
        ops: [{ x: margin, text: section.title.trim(), face: "bold", size: headingSize }],
        height: Math.round(headingSize * 1.35),
        gap: 14,
        keepWithNext: true,
      });

    if (section.blocks?.length) {
      for (const block of section.blocks) {
        if (block.kind === "spacer") {
          push({ ops: [], height: block.height ?? 8, gap: 0 });
        } else if (block.kind === "rule") {
          push({ ops: [], height: 6, gap: 6, rule: "thin" });
        } else if (block.kind === "line") {
          const size = block.size ?? fontSize;
          textLine(block.text, block.bold ? "bold" : "regular", size, 0, margin, block.align);
        } else if (block.kind === "bullet") {
          const wrapped = wrapText(block.text, contentWidth - 18, family, "regular", fontSize);
          push({
            ops: [
              { x: margin + 4, text: "•", face: "regular", size: fontSize },
              { x: margin + 18, text: wrapped[0] ?? "", face: "regular", size: fontSize },
            ],
            height: leading,
            gap: 2,
          });
          for (const line of wrapped.slice(1))
            push({
              ops: [{ x: margin + 18, text: line, face: "regular", size: fontSize }],
              height: leading,
              gap: 0,
            });
        } else if (block.kind === "signature") {
          push({ ops: [], height: 22, gap: 10 });
          push({ ops: [], height: 1, gap: 0, rule: "thin" });
          textLine(block.name, "bold", fontSize, 4);
          textLine(block.title, "regular", fontSize, 1);
          if (block.date) textLine(block.date, "regular", smallSize, 1);
        } else {
          paragraph(block.text, 0);
          push({ ops: [], height: 6, gap: 0 });
        }
      }
    } else if (section.body?.trim()) {
      for (const part of parseBody(section.body)) {
        if (part.kind === "paragraph") {
          paragraph(part.text, 0);
          push({ ops: [], height: 4, gap: 0 });
        } else if (part.kind === "bullet") {
          const wrapped = wrapText(part.text, contentWidth - 18, family, "regular", fontSize);
          push({
            ops: [
              { x: margin + 4, text: "•", face: "regular", size: fontSize },
              { x: margin + 18, text: wrapped[0] ?? "", face: "regular", size: fontSize },
            ],
            height: leading,
            gap: 3,
          });
          for (const item of wrapped.slice(1))
            push({
              ops: [{ x: margin + 18, text: item, face: "regular", size: fontSize }],
              height: leading,
              gap: 0,
            });
        } else {
          renderTable(part.table);
        }
      }
    }
    if (section.table) renderTable(section.table);
  }

  const pages: Array<Array<{ line: PdfLine; baseline: number }>> = [[]];
  let page = pages[0]!;
  let y = contentTop;
  const startPage = () => {
    page = [];
    pages.push(page);
    y = contentTop;
  };
  // Keep the last two lines of a paragraph together (widow control).
  for (let index = 1; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (!line.paraEnd || line.paraStart) continue;
    const previous = lines[index - 1]!;
    previous.keepTogether = Math.max(previous.keepTogether ?? 0, line.height + line.gap + 2);
  }
  for (const line of lines) {
    if (line.pageBreak) {
      if (page.length) startPage();
      continue;
    }
    const needed = line.height + (page.length ? line.gap : 0);
    const reserve = line.keepWithNext ? leading * 2 : (line.keepTogether ?? 0);
    const rowBreak = Boolean(line.rowStart && line.rowHeight && y - line.rowHeight < bottomLimit);
    if ((rowBreak || y - needed - reserve < bottomLimit) && page.length) {
      startPage();
      if (line.rowStart) {
        for (const headerLine of line.header ?? []) {
          y -= headerLine.gap;
          page.push({ line: headerLine, baseline: y });
          y -= headerLine.height;
        }
      }
    }
    const gap = page.length ? line.gap : 0;
    y -= gap;
    page.push({ line, baseline: y });
    y -= line.height;
  }
  return {
    pages,
    font: PDF_FONTS[family],
    family,
    fontSize,
    smallSize,
    margin,
    contentTop,
    header,
    headerRight,
    footer: options.footer?.trim() ?? "",
    pageNumbers: options.pageNumbers ?? true,
  };
}

export function createPdf(document: PackageDocument, options: PdfOptions = {}) {
  const layout = layoutPdf(document, options);
  const objects: string[] = [];
  const addObject = (value: string) => {
    objects.push(value);
    return objects.length;
  };
  const catalogId = addObject("");
  const pagesId = addObject("");
  const regularFontId = addObject(
    `<< /Type /Font /Subtype /Type1 /BaseFont /${layout.font.regular} /Encoding /WinAnsiEncoding >>`,
  );
  const boldFontId = addObject(
    `<< /Type /Font /Subtype /Type1 /BaseFont /${layout.font.bold} /Encoding /WinAnsiEncoding >>`,
  );
  const pageIds: number[] = [];

  for (const [index, page] of layout.pages.entries()) {
    const commands = ["BT"];
    for (const { line, baseline } of page) {
      for (const op of line.ops) {
        commands.push(
          `/${op.face === "bold" ? "F2" : "F1"} ${op.size} Tf 1 0 0 1 ${num(op.x)} ${num(baseline)} Tm ${pdfLiteral(op.text)} Tj`,
        );
      }
    }
    commands.push("ET");
    for (const { line, baseline } of page) {
      if (!line.rule) continue;
      const thickness = line.rule === "strong" ? 1 : 0.5;
      commands.push(
        `0.35 G ${thickness} w ${layout.margin} ${num(baseline + 6)} m ${612 - layout.margin} ${num(baseline + 6)} l S 0 G`,
      );
    }
    if (layout.header) {
      const headerY = 792 - layout.margin + 6;
      const right = layout.headerRight;
      commands.push(
        `BT /F1 8 Tf 1 0 0 1 ${layout.margin} ${headerY} Tm ${pdfLiteral(layout.header)} Tj ET`,
      );
      if (right) {
        const width = measure(right, layout.family, "regular", 8);
        commands.push(
          `BT /F1 8 Tf 1 0 0 1 ${num(612 - layout.margin - width)} ${headerY} Tm ${pdfLiteral(right)} Tj ET`,
        );
      }
      commands.push(
        `0.6 G 0.5 w ${layout.margin} ${headerY - 4} m ${612 - layout.margin} ${headerY - 4} l S 0 G`,
      );
    }
    if (layout.pageNumbers) {
      const footerY = Math.max(18, layout.margin / 2);
      if (layout.footer)
        commands.push(
          `BT /F1 8 Tf 1 0 0 1 ${layout.margin} ${footerY} Tm ${pdfLiteral(layout.footer)} Tj ET`,
        );
      const label = `Page ${index + 1} of ${layout.pages.length}`;
      const width = measure(label, layout.family, "regular", 8);
      commands.push(
        `BT /F1 8 Tf 1 0 0 1 ${num(612 - layout.margin - width)} ${footerY} Tm ${pdfLiteral(label)} Tj ET`,
      );
    }
    const stream = commands.join("\n");
    const contentId = addObject(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const pageId = addObject(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${regularFontId} 0 R /F2 ${boldFontId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    pageIds.push(pageId);
  }

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] =
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return strToU8(pdf);
}

function safeFileName(value: string) {
  const cleaned = value
    .replace(/[\\/:*?"<>|\p{Cc}]/gu, "_")
    .replace(/^\.+/u, "")
    .trim();
  return cleaned || "document";
}

function uniquePath(path: string, used: Set<string>) {
  const [base, ...extensionParts] = path.split(".");
  const extension = extensionParts.length ? `.${extensionParts.join(".")}` : "";
  let candidate = `${base}${extension}`;
  let index = 2;
  while (used.has(candidate.toLowerCase())) {
    candidate = `${base}-${index}${extension}`;
    index += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function escapeXml(text: string) {
  return text
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;")
    .replace(/'/gu, "&apos;");
}

const DOCX_FONTS = {
  times: "Times New Roman",
  helvetica: "Arial",
  courier: "Courier New",
} as const;

const EVIDENCE_MARKER = /(\[(?:Needs evidence|MISSING_USER_EVIDENCE):[^\]]*\])/gu;

function docxRun(
  text: string,
  options: { bold?: boolean | undefined; italic?: boolean | undefined; font: string; size: number },
) {
  return text
    .split(EVIDENCE_MARKER)
    .filter(Boolean)
    .map((part) => {
      const highlight = /^\[(?:Needs evidence|MISSING_USER_EVIDENCE):/u.test(part);
      return `<w:r><w:rPr><w:rFonts w:ascii="${options.font}" w:hAnsi="${options.font}"/>${options.bold ? "<w:b/>" : ""}${options.italic ? "<w:i/>" : ""}<w:sz w:val="${options.size}"/><w:szCs w:val="${options.size}"/>${highlight ? '<w:highlight w:val="yellow"/>' : ""}</w:rPr><w:t xml:space="preserve">${escapeXml(part)}</w:t></w:r>`;
    })
    .join("");
}

function docxParagraph(
  text: string,
  options: {
    font: string;
    size: number;
    style?: string | undefined;
    bold?: boolean | undefined;
    italic?: boolean | undefined;
    align?: "left" | "center" | "right" | undefined;
    after?: number;
    before?: number;
    indent?: number;
    hanging?: number;
    pageBreak?: boolean | undefined;
  },
) {
  const spacing = `<w:spacing w:before="${options.before ?? 0}" w:after="${options.after ?? 120}" w:line="276" w:lineRule="auto"/>`;
  const indent = options.indent
    ? `<w:ind w:left="${options.indent}"${options.hanging ? ` w:hanging="${options.hanging}"` : ""}/>`
    : "";
  return `<w:p><w:pPr>${options.style ? `<w:pStyle w:val="${options.style}"/>` : ""}${options.pageBreak ? "<w:pageBreakBefore/>" : ""}${spacing}${indent}${options.align ? `<w:jc w:val="${options.align}"/>` : ""}</w:pPr>${docxRun(text, { bold: options.bold, italic: options.italic, font: options.font, size: options.size })}</w:p>`;
}

function docxTable(table: PackageTable, font: string, size: number, contentWidth: number) {
  const widths = table.columns.map((column) => Math.round(contentWidth * column.width));
  const border = (edge: string) =>
    `<w:${edge} w:val="single" w:sz="4" w:space="0" w:color="808080"/>`;
  const cell = (text: string, index: number, bold: boolean, shaded = false) =>
    `<w:tc><w:tcPr><w:tcW w:w="${widths[index]}" w:type="dxa"/>${shaded ? '<w:shd w:val="clear" w:color="auto" w:fill="EFEFEF"/>' : ""}${index === 0 ? '<w:tcMar><w:left w:w="0" w:type="dxa"/></w:tcMar>' : ""}</w:tcPr><w:p><w:pPr><w:spacing w:before="40" w:after="40" w:line="240" w:lineRule="auto"/>${table.columns[index]!.align === "right" ? '<w:jc w:val="right"/>' : ""}</w:pPr><w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/>${bold ? "<w:b/>" : ""}</w:rPr><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p></w:tc>`;
  const headerRow =
    table.header === false
      ? ""
      : `<w:tr><w:trPr><w:tblHeader/></w:trPr>${table.columns
          .map((column, index) => cell(column.label.toUpperCase(), index, true, true))
          .join("")}</w:tr>`;
  const rows = table.rows
    .map((row, rowIndex) => {
      const emphasis = table.emphasis?.includes(rowIndex) ?? false;
      const cells = row
        .map((value, index) =>
          cell(value, index, emphasis || (table.boldColumns?.includes(index) ?? false)),
        )
        .join("");
      return `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cells}</w:tr>`;
    })
    .join("");
  return `<w:tbl><w:tblPr><w:tblW w:w="${contentWidth}" w:type="dxa"/><w:tblBorders>${border("top")}<w:left w:val="none" w:sz="0" w:space="0" w:color="auto"/>${border("bottom")}<w:right w:val="none" w:sz="0" w:space="0" w:color="auto"/><w:insideH w:val="single" w:sz="2" w:space="0" w:color="BFBFBF"/><w:insideV w:val="none" w:sz="0" w:space="0" w:color="auto"/></w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr>${headerRow}${rows}</w:tbl><w:p><w:pPr><w:spacing w:after="120" w:line="240" w:lineRule="auto"/></w:pPr></w:p>`;
}

function docxField(instruction: string, font: string) {
  return `<w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/><w:sz w:val="16"/></w:rPr><w:instrText xml:space="preserve"> ${instruction} </w:instrText></w:r><w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/><w:sz w:val="16"/></w:rPr><w:t>1</w:t></w:r><w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="end"/></w:r>`;
}

function createDocx(
  document: PackageDocument,
  options: { fontFamily?: PdfFontFamily; fontSize?: number } = {},
) {
  const font = DOCX_FONTS[options.fontFamily ?? "times"];
  const fontSize = options.fontSize ?? 11;
  const half = Math.round(fontSize * 2);
  const headingHalf = Math.round((fontSize + 1.5) * 2);
  const contentWidth = 12240 - 1440 * 2;
  const meta = document.meta;
  const body: string[] = [];

  if (meta && !document.suppressTitleBlock) {
    body.push(
      docxParagraph((meta.label ?? document.fileName.replace(/\.[^.]+$/u, "")).toUpperCase(), {
        font,
        size: Math.round((fontSize + 3) * 2),
        bold: true,
        after: 40,
      }),
      meta.program ? docxParagraph(meta.program, { font, size: half, after: 80 }) : "",
      meta.applicant
        ? docxParagraph(meta.applicant, { font, size: half, bold: true, after: 20 })
        : "",
      [meta.project, meta.request].filter(Boolean).length
        ? docxParagraph([meta.project, meta.request].filter(Boolean).join("  |  "), {
            font,
            size: half - 2,
            after: 0,
          })
        : "",
      meta.preparedOn
        ? docxParagraph(`Prepared ${meta.preparedOn}`, { font, size: half - 2, after: 160 })
        : "",
    );
  } else if (!document.suppressTitleBlock) {
    body.push(
      docxParagraph(document.fileName.replace(/\.[^.]+$/u, ""), {
        font,
        size: headingHalf,
        bold: true,
        after: 160,
      }),
    );
  }

  for (const section of document.sections) {
    if (section.pageBreakBefore)
      body.push(docxParagraph("", { font, size: half, after: 0, pageBreak: true }));
    if (section.title.trim())
      body.push(
        docxParagraph(section.title.trim(), {
          font,
          size: headingHalf,
          bold: true,
          before: 240,
          after: 100,
          style: "Heading1",
        }),
      );
    if (section.blocks?.length) {
      for (const block of section.blocks) {
        if (block.kind === "spacer") {
          body.push(docxParagraph("", { font, size: half, after: block.height ?? 80 }));
        } else if (block.kind === "rule") {
          body.push(
            `<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="4" w:space="1" w:color="808080"/></w:pBdr><w:spacing w:after="160"/></w:pPr></w:p>`,
          );
        } else if (block.kind === "line") {
          body.push(
            docxParagraph(block.text, {
              font,
              size: Math.round((block.size ?? fontSize) * 2),
              bold: block.bold,
              align: block.align,
              after: 0,
            }),
          );
        } else if (block.kind === "bullet") {
          body.push(
            docxParagraph(`•\t${block.text}`, {
              font,
              size: half,
              indent: 360,
              hanging: 240,
              after: 60,
            }),
          );
        } else if (block.kind === "signature") {
          body.push(
            `<w:p><w:pPr><w:spacing w:before="480" w:after="0"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/><w:sz w:val="${half}"/></w:rPr><w:t xml:space="preserve">________________________________________</w:t></w:r></w:p>`,
            docxParagraph(block.name, { font, size: half, bold: true, after: 0 }),
            docxParagraph(block.title, { font, size: half, after: 0 }),
            block.date ? docxParagraph(block.date, { font, size: half - 2, after: 0 }) : "",
          );
        } else {
          body.push(docxParagraph(block.text, { font, size: half, after: 140 }));
        }
      }
    } else if (section.body?.trim()) {
      for (const part of parseBody(section.body)) {
        if (part.kind === "paragraph") {
          body.push(docxParagraph(part.text, { font, size: half, after: 140 }));
        } else if (part.kind === "bullet") {
          body.push(
            docxParagraph(`•\t${part.text}`, {
              font,
              size: half,
              indent: 360,
              hanging: 240,
              after: 60,
            }),
          );
        } else {
          body.push(docxTable(part.table, font, half - 2, contentWidth));
        }
      }
    }
    if (section.table) body.push(docxTable(section.table, font, half - 2, contentWidth));
  }

  const headerText = [meta?.applicant, meta?.program].filter(Boolean).join("  |  ");
  const headerXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="4" w:space="2" w:color="808080"/></w:pBdr><w:spacing w:after="0"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/><w:sz w:val="16"/></w:rPr><w:t xml:space="preserve">${escapeXml(headerText)}</w:t></w:r></w:p></w:hdr>`;
  const footerXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:tabs><w:tab w:val="right" w:pos="${contentWidth}"/></w:tabs><w:spacing w:before="0" w:after="0"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/><w:sz w:val="16"/></w:rPr><w:t xml:space="preserve">${escapeXml(meta?.program ?? "")}</w:t></w:r><w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/><w:sz w:val="16"/></w:rPr><w:tab/></w:r><w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/><w:sz w:val="16"/></w:rPr><w:t xml:space="preserve">Page </w:t></w:r>${docxField("PAGE", font)}<w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/><w:sz w:val="16"/></w:rPr><w:t xml:space="preserve"> of </w:t></w:r>${docxField("NUMPAGES", font)}</w:p></w:ftr>`;
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/><w:sz w:val="${half}"/><w:szCs w:val="${half}"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="${headingHalf}"/></w:rPr></w:style></w:styles>`;
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body.join("")}<w:sectPr><w:headerReference w:type="default" r:id="rId2"/><w:footerReference w:type="default" r:id="rId3"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const title = meta?.label ?? document.fileName.replace(/\.[^.]+$/u, "");
  const entries = {
    "[Content_Types].xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`,
    ),
    "_rels/.rels": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`,
    ),
    "word/_rels/document.xml.rels": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>`,
    ),
    "docProps/core.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escapeXml(title)}</dc:title><dc:creator>${escapeXml(meta?.applicant ?? "Applicant")}</dc:creator></cp:coreProperties>`,
    ),
    "docProps/app.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>AutoGrant</Application></Properties>`,
    ),
    "word/styles.xml": strToU8(stylesXml),
    "word/header1.xml": strToU8(headerXml),
    "word/footer1.xml": strToU8(footerXml),
    "word/document.xml": strToU8(documentXml),
  };
  return zipSync(entries, { level: 6 });
}

function csvCell(value: string | number) {
  let text = String(value);
  if (typeof value === "string" && /^[\s]*[=+\-@]/u.test(value)) text = `'${text}`;
  return `"${text.replace(/"/gu, '""')}"`;
}

/** Applicant-facing label for the free-text budget category. */
/**
 * The amount to print in reviewer-facing copy. A budget calculation wins; a
 * numeric listed amount is used as-is; an unknown value ("Check current cycle")
 * returns empty so the sentence is omitted instead of reading as prose.
 */
function requestLabel(
  budget: { input: BudgetInput; calculation: BudgetCalculation } | undefined,
  amount: string | undefined,
) {
  if (budget?.calculation.valid) return money(budget.calculation.grantRequest);
  const raw = amount?.trim() ?? "";
  // Only a stated dollar figure is an amount requested. Labels such as
  // "Award not stated; 50% cash match required" contain digits but are not the ask.
  return /(?:\$|usd)\s?\d/iu.test(raw) ? raw : "";
}

export function createBudgetCsv(input: BudgetInput, calculation: BudgetCalculation) {
  const rows: Array<Array<string | number>> = [
    [
      "Cost category",
      "Item / vendor",
      "Basis of estimate",
      "Quantity",
      "Unit cost",
      "Freight",
      "Tax",
      "Amount",
    ],
  ];
  if (input.track === "federal" && input.federalCosts) {
    for (const [category, amount] of Object.entries(input.federalCosts)) {
      if (amount > 0) rows.push(["Direct costs", category, "", "", "", "", "", amount]);
    }
  } else {
    for (const item of input.equipment) {
      const amount = item.quantity * item.unitCost + item.freight + item.tax;
      if (amount > 0)
        rows.push([
          "Equipment",
          item.vendor,
          item.purpose ?? "",
          item.quantity,
          item.unitCost,
          item.freight,
          item.tax,
          amount,
        ]);
    }
    for (const item of input.institutional) {
      if (item.amount > 0)
        rows.push([
          budgetCategoryLabel(item.category),
          item.category,
          item.basis,
          1,
          item.amount,
          "",
          "",
          item.amount,
        ]);
    }
  }
  rows.push(["", "Total project cost", "", "", "", "", "", calculation.totalProjectCost]);
  rows.push(["", "Amount requested", "", "", "", "", "", calculation.grantRequest]);
  rows.push(["", "Applicant cost share", "", "", "", "", "", calculation.requiredMatch]);
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}

function budgetTables(
  input: BudgetInput,
  calculation: BudgetCalculation,
): [PackageTable, PackageTable] {
  const detail: PackageTable = {
    columns: [
      { label: "Cost category", width: 0.22 },
      { label: "Item and basis of estimate", width: 0.42 },
      { label: "Qty", width: 0.06, align: "right" },
      { label: "Unit cost", width: 0.14, align: "right" },
      { label: "Amount", width: 0.16, align: "right" },
    ],
    rows: [],
  };
  if (input.track === "federal" && input.federalCosts) {
    for (const [category, amount] of Object.entries(input.federalCosts)) {
      if (amount > 0)
        detail.rows.push([
          budgetCategoryLabel(category),
          "As budgeted in the SF-424A worksheet",
          "",
          "",
          money(amount),
        ]);
    }
  } else {
    for (const item of input.equipment) {
      const amount = item.quantity * item.unitCost + item.freight + item.tax;
      if (amount <= 0) continue;
      const basis = [
        item.purpose?.trim().replace(/\.$/u, ""),
        item.freight > 0 ? `${money(item.freight)} freight` : "",
        item.tax > 0 ? `${money(item.tax)} tax` : "",
      ]
        .filter(Boolean)
        .join("; ");
      detail.rows.push([
        "Equipment",
        `${item.vendor}${basis ? ` — ${basis}` : ""}`,
        String(item.quantity),
        money(item.unitCost),
        money(amount),
      ]);
    }
    for (const item of input.institutional) {
      if (item.amount <= 0) continue;
      const basis = [
        item.basis.trim(),
        item.purpose?.trim() ? `Purpose: ${item.purpose.trim().replace(/\.$/u, "")}` : "",
        item.milestone?.trim() ? `Milestone: ${item.milestone.trim().replace(/\.$/u, "")}` : "",
      ]
        .filter(Boolean)
        .join("; ");
      detail.rows.push([
        budgetCategoryLabel(item.category),
        basis,
        "1",
        money(item.amount),
        money(item.amount),
      ]);
    }
  }
  detail.rows.push(["", "Total project cost", "", "", money(calculation.totalProjectCost)]);
  detail.emphasis = [detail.rows.length - 1];
  detail.rulesBefore = [detail.rows.length - 1];

  const summary: PackageTable = {
    header: false,
    columns: [
      { label: "Line", width: 0.7 },
      { label: "Amount", width: 0.3, align: "right" },
    ],
    boldColumns: [0],
    rows: [
      ["Amount requested", money(calculation.grantRequest)],
      [
        input.costSharingPercentage === null
          ? "Applicant cost share"
          : `Applicant cost share (${input.costSharingPercentage}%)`,
        money(calculation.requiredMatch),
      ],
      ["Total project cost", money(calculation.totalProjectCost)],
    ],
    rulesBefore: [2],
    emphasis: [2],
  };
  return [summary, detail];
}

/** Plain-text export with the same reading order as the laid-out document. */
function plainTextDocument(document: PackageDocument): string {
  const lines: string[] = [];
  if (!document.suppressTitleBlock && document.meta) {
    lines.push(
      (document.meta.label ?? document.fileName.replace(/\.[^.]+$/u, "")).toUpperCase(),
      document.meta.program ?? "",
      document.meta.applicant ?? "",
      "",
    );
  }
  for (const section of document.sections) {
    if (section.title.trim()) lines.push(section.title, "");
    if (section.body?.trim()) {
      for (const part of parseBody(section.body)) {
        if (part.kind === "paragraph") lines.push(part.text, "");
        else if (part.kind === "bullet") lines.push(`- ${part.text}`);
        else {
          lines.push(
            part.table.columns.map((column) => column.label).join("  |  "),
            ...part.table.rows.map((row) => row.filter(Boolean).join("  |  ")),
          );
        }
      }
      lines.push("");
    }
    for (const block of section.blocks ?? []) {
      if (block.kind === "bullet") lines.push(`- ${block.text}`);
      else if (block.kind === "signature") lines.push(block.name, block.title, block.date ?? "");
      else if (block.kind === "line" || block.kind === "paragraph") lines.push(block.text);
      else if (block.kind === "rule") lines.push("");
    }
    if (section.blocks?.length) lines.push("");
    if (section.table) {
      if (section.table.header !== false)
        lines.push(section.table.columns.map((column) => column.label).join("  |  "));
      lines.push(...section.table.rows.map((row) => row.filter(Boolean).join("  |  ")));
      lines.push("");
    }
  }
  return lines
    .join("\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}

function applicantProfileText(input: {
  applicant?: PackageApplicant;
  grantTitle: string;
  funder: string;
  amount: string;
  portalUrl?: string;
  guidelinesUrl?: string;
  preparedOn: string;
}) {
  const applicant = input.applicant ?? {};
  const place = parseLocation(applicant.location);
  const or = (value: string | undefined | null) => value?.trim() || "Not provided";
  return [
    "APPLICANT PROFILE (INTERNAL)",
    "This is the working record for the application, not a reviewer-facing document. It lists every intake value used to match the program and draft the package. Correct any value that is wrong before submitting.",
    "",
    `Prepared: ${input.preparedOn}`,
    `Applicant / business name: ${or(applicant.name)}`,
    `Project / venture name: ${or(applicant.projectName)}`,
    `Email: ${or(applicant.email)}`,
    `Phone: ${or(applicant.phone)}`,
    `Legal entity type: ${or(applicant.entityType)}`,
    `Industry: ${or(applicant.industry)}`,
    `Sector: ${or(applicant.sector)}`,
    `Business stage: ${or(applicant.lifecycleStage)}`,
    `City: ${or(place.city)}`,
    `State: ${or(place.stateName || place.stateCode)}`,
    `ZIP: ${or(place.postalCode)}`,
    `County/parish/borough: ${or(place.county)}`,
    `Street address: ${or(place.street)}`,
    `Saved location string: ${or(applicant.location)}`,
    `Funding goal: ${or(applicant.fundingGoal)}`,
    `Funding purpose: ${or(applicant.fundingPurpose)}`,
    `Self-reported demographics: ${applicant.demographics?.length ? applicant.demographics.join(", ") : "None provided"}`,
    "",
    "PROGRAM",
    `Funder: ${or(input.funder)}`,
    `Program: ${or(input.grantTitle)}`,
    `Listed award: ${or(input.amount)}`,
    `Official application portal: ${or(input.portalUrl)}`,
    `Official guidelines: ${or(input.guidelinesUrl)}`,
  ].join("\n");
}

/** True when any draft still carries an inline review marker. */
function containsReviewMarker(documents: PackageDocument[]) {
  return documents.some((document) =>
    document.sections.some((section) =>
      /\[(?:Needs evidence|MISSING_USER_EVIDENCE):/u.test(
        [
          section.body ?? "",
          ...(section.blocks ?? []).map((block) => ("text" in block ? block.text : "")),
        ].join("\n"),
      ),
    ),
  );
}

/** Documents the funder's page asks for, in the page's own words, without repeats. */
function pageDocumentLabels(documents: readonly string[] | null | undefined): string[] {
  const labels = [
    ...new Set(
      (documents ?? []).map((item) => grantDocumentLabel(String(item ?? ""))).filter(Boolean),
    ),
  ];
  return labels.filter(
    (label, index) => labels.findIndex((other) => sameGrantDocument(other, label)) === index,
  );
}

function applicantActionList(input: {
  documents: PackageDocument[];
  applicant?: PackageApplicant;
  requirements?: GrantRequirementBOM;
  /** Documents the funder's page names, saved on the grant when admitted. */
  requiredDocuments?: readonly string[];
  budget?: { input: BudgetInput; calculation: BudgetCalculation };
  reviewNotes?: readonly string[];
  hasMarkers: boolean;
  preparedOn: string;
}) {
  const place = parseLocation(input.applicant?.location);
  const markers = new Set<string>();
  for (const document of input.documents) {
    for (const section of document.sections) {
      const text = [
        section.body ?? "",
        ...(section.blocks ?? []).map((block) => ("text" in block ? block.text : "")),
      ].join("\n");
      for (const match of text.matchAll(/\[(?:Needs evidence|MISSING_USER_EVIDENCE):[^\]]*\]/gu))
        markers.add(match[0]);
    }
  }
  const missing = [
    !input.applicant?.name?.trim() ? "Applicant legal name" : "",
    !input.applicant?.phone?.trim() ? "Contact phone number" : "",
    !place.street ? "Street address" : "",
    !place.postalCode ? "ZIP code" : "",
    !place.county ? "County (used by some funders to confirm service area)" : "",
  ].filter(Boolean);
  const notes = input.reviewNotes ?? [];
  // The notice's mandatory attachments belong on the action list even when the
  // AI never classified them as requested evidence: the full-text scan finds
  // them, and the README points the applicant here first.
  const noticeDocuments = [
    ...(input.requirements?.userRequiredEvidence ?? []).map((item) => ({
      name: item.name,
      required: item.isMandatory,
      formats: item.fileFormats,
    })),
    ...(input.requirements?.administrativeRequirements ?? [])
      .filter((item) => item.category === "attachment")
      .map((item) => ({
        name: item.label.replace(/^Required document:\s*/iu, ""),
        required: true,
        formats: undefined as string[] | undefined,
      })),
  ];
  // Keep the funder page's own wording for a page document, and carry the
  // notice's format detail when the same file appears in both places.
  const requiredDocuments = [
    ...pageDocumentLabels(input.requiredDocuments).map((name) => {
      const notice = noticeDocuments.find((item) => sameGrantDocument(item.name, name));
      return { name, required: true, formats: notice?.formats };
    }),
    ...noticeDocuments,
  ].filter(
    (item, index, all) =>
      all.findIndex((other) => sameGrantDocument(other.name, item.name)) === index,
  );
  const facts = [
    ...new Set([
      ...markers,
      ...missing.map((item) => `${item} is missing from the profile.`),
      ...(input.budget?.input.institutional ?? [])
        // A line already backed by a vendor quote is not an open estimate.
        .filter(
          (item) => item.amount > 0 && /\bestimate|\bpending\b|\bplanning\b/iu.test(item.basis),
        )
        .map(
          (item) =>
            `Replace the planning estimate for "${item.category}" (${money(item.amount)}) with a vendor quote or a documented basis of estimate.`,
        ),
      ...notes,
    ]),
  ];

  // Numbering is generated so a package without requested evidence never
  // prints "1, 2, 4".
  const sections: Array<{ title: string; lines: string[] }> = [
    {
      title: "Facts the application still needs",
      lines: facts.length
        ? facts.map((item, index) => `   ${index + 1}. ${item}`)
        : ["   None: every claim in the drafts is supported by supplied information."],
    },
    {
      title: "Eligibility and program checks",
      lines: [
        "   - Confirm the program is open and that this is the current funding cycle.",
        "   - Confirm the applicant meets every published eligibility rule, including any course, event, or location requirement.",
        "   - Confirm the deadline, award amount, and allowable uses of funds.",
      ],
    },
    ...(requiredDocuments.length
      ? [
          {
            title: "Documents to have ready",
            lines: requiredDocuments.map(
              (item) =>
                `   - ${item.name}${item.required ? " (required)" : " (requested)"}${item.formats?.length ? ` — ${item.formats.join(", ")}` : ""}`,
            ),
          },
        ]
      : []),
    {
      title: "Before filing",
      lines: [
        input.hasMarkers
          ? "   - Replace every highlighted note with verified information and re-export."
          : "   - Resolve every open item above and re-export if the drafts change.",
        "   - Read the narrative aloud once; cut any sentence that describes the drafting process rather than the project.",
        "   - Confirm names, amounts, and dates match across the cover letter, narrative, and budget.",
        "   - Sign the cover sheet and submit through the funder's official portal. Save the confirmation.",
      ],
    },
  ];

  return [
    "APPLICANT ACTION LIST (INTERNAL — DO NOT SUBMIT)",
    input.hasMarkers
      ? "Everything below must be resolved before the application is filed. Bracketed notes in the narrative are highlighted in the DOCX files so they are easy to find."
      : "Everything below must be resolved before the application is filed.",
    "",
    `Prepared: ${input.preparedOn}`,
    ...sections.flatMap((section, index) => [
      "",
      `${index + 1}. ${section.title}`,
      ...section.lines,
    ]),
    "",
    "This list is generated from the current drafts. It is not a compliance determination.",
  ].join("\n");
}

function coverLetterDocument(input: {
  applicant?: PackageApplicant;
  grantTitle: string;
  funder: string;
  amount: string;
  portalUrl?: string;
  preparedOn: string;
  budget?: { input: BudgetInput; calculation: BudgetCalculation };
}): PackageDocument {
  const applicant = input.applicant ?? {};
  const place = parseLocation(applicant.location);
  const location = [place.city, place.stateName || place.stateCode].filter(Boolean).join(", ");
  const request = requestLabel(input.budget, input.amount);
  const purpose = input.applicant?.fundingPurpose?.trim();
  const purposePhrase = (() => {
    const value = purpose?.toLowerCase() ?? "";
    if (/r&d|research|prototype/u.test(value))
      return "research, development, and prototype construction";
    if (/equipment/u.test(value)) return "equipment";
    if (/marketing/u.test(value)) return "marketing";
    if (/working capital/u.test(value)) return "working capital";
    return value || "the work described in the enclosed narrative";
  })();
  const project = applicant.projectName?.trim() || "the proposed project";
  const entityLabel = applicant.entityType?.trim().split("/")[0]?.trim();
  const entity = entityLabel
    ?.toLowerCase()
    .replace(/\bllc\b/gu, "limited liability company")
    .replace(/\bllp\b/gu, "limited liability partnership")
    .replace(/\binc\b/gu, "incorporated")
    .replace(/\bcorp\b/gu, "corporation");
  const eligible = [entity, location].filter(Boolean).join(" based in ");
  const contact = [applicant.email?.trim(), applicant.phone?.trim()].filter(Boolean).join(" · ");
  // A letter with no sender block reads as a form letter. The bracketed name is
  // an explicit fill-in, and the action list reports the missing legal name.
  const sender = applicant.name?.trim() || "[Applicant name]";
  const letterhead = [
    sender,
    project !== "the proposed project" ? project : "",
    location,
    contact,
  ].filter(Boolean);

  const budgetLine = input.budget
    ? input.budget.calculation.grantRequest === input.budget.calculation.totalProjectCost
      ? `The enclosed budget totals ${money(input.budget.calculation.totalProjectCost)}, all of which is requested from ${input.funder}.`
      : `The enclosed budget totals ${money(input.budget.calculation.totalProjectCost)}, of which ${money(input.budget.calculation.grantRequest)} is requested from ${input.funder}${input.budget.calculation.requiredMatch > 0 ? ` and ${money(input.budget.calculation.requiredMatch)} is contributed by the applicant` : ""}.`
    : "";

  return {
    fileName: "Cover Letter",
    suppressTitleBlock: true,
    sections: [
      {
        title: "",
        blocks: [
          ...letterhead.map((line, index) => ({
            kind: "line" as const,
            text: line,
            bold: index === 0,
            size: index === 0 ? 12 : 10.5,
          })),
          { kind: "rule" },
          { kind: "line", text: input.preparedOn, size: 10.5 },
          { kind: "spacer", height: 10 },
          { kind: "line", text: "Selection Committee", size: 10.5 },
          { kind: "line", text: input.grantTitle, bold: true, size: 10.5 },
          { kind: "line", text: input.funder, size: 10.5 },
          { kind: "spacer", height: 12 },
          {
            kind: "line",
            text: `Re: Application for the ${input.grantTitle} — ${project}`,
            bold: true,
            size: 11,
          },
          { kind: "spacer", height: 10 },
          { kind: "line", text: "Dear Members of the Selection Committee:", size: 11 },
          { kind: "spacer", height: 8 },
          {
            kind: "paragraph",
            text: `I am submitting an application to the ${input.grantTitle}${project !== "the proposed project" ? ` for the ${project} project` : ""}. ${request ? `I am requesting ${request} to fund ${purposePhrase}.` : `I am requesting support to fund ${purposePhrase}.`}${eligible ? ` I am a ${eligible}.` : ""}`,
          },
          {
            kind: "paragraph",
            text: `The attached narrative states the need, the proposed work, the milestones I will report against, and how I will measure results.${budgetLine ? ` ${budgetLine}` : ""}`,
          },
          {
            kind: "paragraph",
            text: input.budget
              ? `Every cost in the budget is tied to a milestone. I will use the award only for the activities described and will report on the milestones on the schedule the program requires.`
              : `I will use the award only for the activities described in the narrative and will report on the schedule the program requires.`,
          },
          {
            kind: "paragraph",
            text: contact
              ? `Thank you for reviewing my application. I can be reached at ${contact} if any part of the submission needs clarification.`
              : `Thank you for reviewing my application. I am glad to answer any questions the committee may have.`,
          },
          { kind: "spacer", height: 6 },
          { kind: "line", text: "Sincerely,", size: 11 },
          {
            kind: "signature",
            name: applicant.name?.trim() || "[Applicant name]",
            title: `${entityLabel || "Applicant"}${project !== "the proposed project" ? `, ${project}` : ""}`,
          },
          { kind: "spacer", height: 10 },
          {
            kind: "line",
            text: `Enclosures: Application cover sheet; project narrative${
              input.budget ? "; budget and budget justification" : ""
            }`,
            size: 9.5,
          },
        ],
      },
    ],
  };
}

function coverSheetDocument(input: {
  applicant?: PackageApplicant;
  grantTitle: string;
  funder: string;
  amount: string;
  portalUrl?: string;
  guidelinesUrl?: string;
  preparedOn: string;
  budget?: { input: BudgetInput; calculation: BudgetCalculation };
  attachments?: PackageAttachment[];
}): PackageDocument {
  const applicant = input.applicant ?? {};
  const place = parseLocation(applicant.location);
  const blank = "________________________________";
  const request = requestLabel(input.budget, input.amount);
  const total = input.budget ? money(input.budget.calculation.totalProjectCost) : "";
  const rows: string[][] = [
    ["Program", input.grantTitle],
    ["Funder", input.funder],
    ["Applicant legal name", applicant.name?.trim() || blank],
    ["Project title", applicant.projectName?.trim() || blank],
    ["Legal entity type", applicant.entityType?.trim() || blank],
    ["Street address", place.street || blank],
    [
      "City, state, ZIP",
      [place.city, place.stateCode, place.postalCode].filter(Boolean).join(", ") || blank,
    ],
    ["County", place.county || blank],
    ["Contact name", applicant.name?.trim() || blank],
    ["Email", applicant.email?.trim() || blank],
    ["Phone", applicant.phone?.trim() || blank],
    ["Amount requested", request || blank],
    ["Total project cost", total || blank],
    ["Project period", "____________________ to ____________________"],
    ["Date submitted", "____________________"],
  ];

  return {
    fileName: "Application Cover Sheet",
    meta: {
      label: "Application Cover Sheet",
      program: input.grantTitle,
      preparedOn: input.preparedOn,
    },
    sections: [
      {
        title: "",
        body: `Submit this sheet immediately after the cover letter, or enter the same information in the funder's portal. Fields left blank are completed by the applicant at signing.`,
      },
      {
        title: "Applicant and request",
        table: {
          header: false,
          columns: [
            { label: "Field", width: 0.32 },
            { label: "Value", width: 0.68 },
          ],
          rows,
          boldColumns: [0],
        },
      },
      {
        title: "Certification",
        body: `I certify that the information in this application is true and complete to the best of my knowledge, that I am authorized to submit it on behalf of the applicant, and that the funds will be used only for the purposes described in the enclosed narrative and budget.`,
      },
      {
        title: "",
        blocks: [
          {
            kind: "line",
            text: "Signature of authorized representative: ________________________________",
            size: 11,
          },
          { kind: "spacer", height: 4 },
          { kind: "line", text: "Printed name: ______________________________________", size: 11 },
          { kind: "spacer", height: 4 },
          { kind: "line", text: "Title: _____________________________________________", size: 11 },
          { kind: "spacer", height: 4 },
          { kind: "line", text: "Date: ______________________________________________", size: 11 },
          { kind: "spacer", height: 6 },
          {
            kind: "line",
            text: `Program contact: ${input.portalUrl?.trim() || input.guidelinesUrl?.trim() || "see the official funder site"}`,
            size: 9,
          },
        ],
      },
    ],
  };
}

/**
 * Build the reviewer-facing application package. Every generated document uses
 * the layout conventions grant reviewers expect: an identifying block, numbered
 * headings, aligned tables, a running header and page numbers. Internal notes
 * live in a separate action list so no reviewer ever sees them.
 */
/** Words in one section, counting prose, bullets and table cells but not pipe syntax. */
function sectionWords(section: PackageSection) {
  const prose = [
    section.title,
    section.body ?? "",
    ...(section.blocks ?? []).flatMap((block) =>
      block.kind === "signature" ? [block.name, block.title] : "text" in block ? [block.text] : [],
    ),
  ]
    .join(" ")
    .replace(/\|/gu, " ")
    .replace(/(?:^|\s)-{3,}(?=\s|$)/gu, " ");
  let words = prose.split(/\s+/u).filter(Boolean).length;
  if (section.table) {
    if (section.table.header !== false)
      words += section.table.columns.reduce(
        (total, column) => total + column.label.split(/\s+/u).filter(Boolean).length,
        0,
      );
    for (const row of section.table.rows)
      for (const cell of row) words += cell.split(/\s+/u).filter(Boolean).length;
  }
  return words;
}

export function buildApplicationPackage(input: {
  grantTitle: string;
  funder: string;
  amount: string;
  documents: PackageDocument[];
  portalUrl?: string;
  guidelinesUrl?: string;
  budget?: { input: BudgetInput; calculation: BudgetCalculation };
  requirements?: GrantRequirementBOM;
  /** Documents the funder's own page asks for, saved on the grant when admitted. */
  requiredDocuments?: readonly string[];
  attachments?: PackageAttachment[];
  /** All saved intake/settings fields the applicant wants reflected in the package. */
  applicant?: PackageApplicant;
  /** Extracted solicitation font rules; PDFs use a legible standard when absent. */
  formatting?: { fontFamily?: PdfFontFamily; fontSize?: number };
  /** Open items to carry into the internal action list (e.g. from a saved draft). */
  reviewNotes?: readonly string[];
  /** Display date for the cover letter and sheet; defaults to today. */
  preparedOn?: string;
  /** The notice's own file naming rule, when the playbook read one. */
  fileNaming?: PortalFileNamingInput;
}) {
  const files: Record<string, Uint8Array> = {};
  const used = new Set<string>();
  const { separator: fileSeparator, prefix: filePrefix } = portalFileNaming(input.fileNaming);
  const narrativePaths: string[] = [];
  const formattingRows: Array<{ file: string; pages: number; words: number }> = [];
  const preparedOn = formatDate(input.preparedOn);
  const applicantName =
    input.applicant?.name?.trim() || input.applicant?.projectName?.trim() || "Applicant";
  const place = parseLocation(input.applicant?.location);
  const pdfOptions: PdfOptions | undefined = input.formatting
    ? {
        ...(input.formatting.fontFamily ? { fontFamily: input.formatting.fontFamily } : {}),
        ...(input.formatting.fontSize ? { fontSize: input.formatting.fontSize } : {}),
      }
    : undefined;
  const request = requestLabel(input.budget, input.amount);
  const hasReviewMarkers = containsReviewMarker(input.documents);
  const funderDocuments = pageDocumentLabels(input.requiredDocuments);
  const headerRight = input.grantTitle;
  const footer = `${applicantName} — Application ${formatDate(input.preparedOn)}`;

  const writeDocument = (path: string, document: PackageDocument, prefix?: string) => {
    const docxDocument: PackageDocument = {
      ...document,
      meta: {
        ...document.meta,
        program: document.meta?.program ?? input.grantTitle,
        applicant: document.meta?.applicant ?? applicantName,
        request: document.meta?.request ?? (request ? `${request} requested` : undefined),
        preparedOn: document.meta?.preparedOn ?? preparedOn,
      },
    };
    files[`${path}.docx`] = createDocx(docxDocument, {
      ...(input.formatting?.fontFamily ? { fontFamily: input.formatting.fontFamily } : {}),
      ...(input.formatting?.fontSize ? { fontSize: input.formatting.fontSize } : {}),
    });
    files[`${path}.pdf`] = createPdf(docxDocument, {
      ...(pdfOptions ?? {}),
      header:
        prefix ??
        `${applicantName}${input.applicant?.projectName ? ` — ${input.applicant.projectName}` : ""}`,
      headerRight,
      footer,
    });
    files[`${path}.txt`] = strToU8(plainTextDocument(docxDocument));
  };

  for (const document of input.documents) {
    const baseName = safeFileName(document.fileName).replace(/\.(?:docx?|pdf|txt|md)$/iu, "");
    const [labelPart, ...programParts] = baseName.split(/\s+-\s+/u);
    const programPart = programParts.join(" - ");
    // A drafted cover letter is already a letter: the package title block would
    // push it onto a second page and contradict its one-page spec.
    const isCoverLetter = /cover[- ]letter/iu.test(document.fileName);
    const professional: PackageDocument = {
      ...document,
      ...(isCoverLetter ? { suppressTitleBlock: true } : {}),
      meta: {
        label: labelPart?.trim() || baseName,
        ...(programPart ? { program: programPart } : {}),
        ...(document.meta ?? {}),
      },
    };
    const safeBaseName = portalFileSegment(baseName, fileSeparator) || "Document";
    const path = uniquePath(`narratives/${safeBaseName}`, used);
    writeDocument(path, professional);
    narrativePaths.push(`${path}.docx`, `${path}.pdf`, `${path}.txt`);
    const pdfPath = `${path}.pdf`;
    formattingRows.push({
      file: pdfPath,
      pages: countPdfPages(files[pdfPath]!),
      words: document.sections.reduce((total, section) => total + sectionWords(section), 0),
    });
  }

  if (input.budget?.calculation.valid) {
    const budgetCsv = createBudgetCsv(input.budget.input, input.budget.calculation);
    files["budget/budget.csv"] = strToU8(budgetCsv);
    const [summary, detail] = budgetTables(input.budget.input, input.budget.calculation);
    const budgetDocument: PackageDocument = {
      fileName: "Budget and Budget Justification",
      meta: {
        label: "Budget and Budget Justification",
        program: input.grantTitle,
        applicant: applicantName,
        project: input.applicant?.projectName,
        request: `${money(input.budget.calculation.grantRequest)} requested`,
        preparedOn,
      },
      sections: [
        {
          title: "Budget summary",
          body:
            input.budget.input.costSharingPercentage === null
              ? `The table below states the amount requested from ${input.funder}, the applicant's cost share, and the total project cost. No cost-sharing percentage was stated in the terms provided, so no match is included in this estimate.`
              : `The table below states the total project cost, the amount requested from ${input.funder}, and the applicant's required cost share at ${input.budget.input.costSharingPercentage}% of total project costs.`,
          table: summary,
        },
        {
          title: "Itemized costs",
          body: "Each line states its basis of estimate. Quantities, unit costs, and totals are the figures used to calculate the request.",
          table: detail,
        },
        {
          title: "Budget justification",
          pageBreakBefore: true,
          body: [
            buildBudgetJustification(input.budget.input, input.budget.calculation),
            ...(input.budget.input.track === "federal"
              ? [
                  "This worksheet follows the SF-424A cost categories for planning purposes. It is not the official SF-424A form; enter the final figures in the federal system.",
                ]
              : input.budget.input.equipment.some(
                    (item) => item.quantity * item.unitCost + item.freight + item.tax > 0,
                  )
                ? ["Equipment lines include freight and tax in the line total."]
                : []),
          ].join("\n\n"),
        },
      ],
    };
    writeDocument("budget/budget", budgetDocument, `${applicantName} — Budget`);
    files["budget/budget-justification.txt"] = strToU8(
      [
        "BUDGET JUSTIFICATION",
        `${input.grantTitle} — ${applicantName}`,
        `Prepared ${preparedOn}`,
        "",
        buildBudgetJustification(input.budget.input, input.budget.calculation),
      ].join("\n"),
    );
  }

  for (const [index, attachment] of (input.attachments ?? []).entries()) {
    const safeName = portalSafeFileName(
      attachment.fileName,
      index,
      fileSeparator,
      filePrefix,
    );
    const path = uniquePath(`vault/${safeName}`, used);
    files[path] = attachment.bytes;
  }

  if (input.requirements) {
    const checklist = [
      "PROGRAM REQUIREMENTS (INTERNAL — NOT FOR SUBMISSION)",
      `Program: ${input.requirements.grantTitle}`,
      `Submission method: ${input.requirements.formatting.submissionMedium.replaceAll("_", " ")}`,
      `Page limit: ${input.requirements.formatting.pageLimit ?? "Not stated"}`,
      `Word limit: ${input.requirements.formatting.wordCountLimit?.toLocaleString("en-US") ?? "Not stated"}`,
      `Required font: ${input.requirements.formatting.fontFamilyRequired ?? "Not stated"}${
        input.requirements.formatting.fontSizePoints
          ? ` at ${input.requirements.formatting.fontSizePoints} pt`
          : ""
      }`,
      ...(input.requirements.formatting.evidenceQuote
        ? [
            `Formatting source quote: "${input.requirements.formatting.evidenceQuote}"${input.requirements.formatting.sourceUrl ? ` — ${input.requirements.formatting.sourceUrl}` : ""}`,
          ]
        : []),
      "",
      "AI-draftable documents:",
      ...input.requirements.aiDraftableDocuments.flatMap((document) => [
        `- ${document.documentType.replaceAll("_", " ")}${document.fileFormats?.length ? ` (formats: ${document.fileFormats.join(", ")})` : " (file format not stated)"}`,
        ...document.requiredHeadings.map((heading) => {
          const words = document.wordLimitsPerSection?.[heading];
          const pages = document.pageLimitsPerSection?.[heading];
          const limit = [
            words === undefined ? "" : `up to ${words} words`,
            pages === undefined ? "" : `up to ${pages} pages`,
          ]
            .filter(Boolean)
            .join(", ");
          return `  - ${heading}${limit ? ` (${limit})` : ""}`;
        }),
        ...(document.evidenceQuote
          ? [
              `  Source quote: "${document.evidenceQuote}"${document.sourceUrl ? ` — ${document.sourceUrl}` : ""}`,
            ]
          : []),
      ]),
      "",
      ...(funderDocuments.length
        ? [
            "Required documents named on the funder page:",
            ...funderDocuments.map((name) => `- ${name}`),
            "",
          ]
        : []),
      "Applicant-provided evidence:",
      ...(input.requirements.userRequiredEvidence.length
        ? input.requirements.userRequiredEvidence.flatMap((item) => [
            `- ${item.isMandatory ? "Mandatory" : "Requested"}: ${item.name}${item.fileFormats?.length ? ` (formats: ${item.fileFormats.join(", ")})` : ""} — ${item.reason}`,
            ...(item.evidenceQuote
              ? [
                  `  Source quote: "${item.evidenceQuote}"${item.sourceUrl ? ` — ${item.sourceUrl}` : ""}`,
                ]
              : []),
          ])
        : ["- No evidence attachments were identified by the parser."]),
      "",
      "Administrative and formatting requirements (scanned from the full document):",
      ...(input.requirements.administrativeRequirements?.length
        ? input.requirements.administrativeRequirements.map(
            (item) => `- [${item.category}] ${item.label}: ${item.evidenceQuote}`,
          )
        : [
            "- No administrative requirements were detected automatically; read the official notice yourself.",
          ]),
      ...(input.requirements.coverage
        ? [
            "",
            `Document coverage: ${input.requirements.coverage.characters.toLocaleString("en-US")} characters from ${input.requirements.coverage.documents} document(s), ${input.requirements.coverage.sections} sections; AI reviewed ${input.requirements.coverage.aiChunks} of ${input.requirements.coverage.chunks} sections.`,
            ...(input.requirements.coverage.fullyRead
              ? []
              : [
                  "Warning: reading stopped at the safety cap, so part of the notice was not analyzed.",
                ]),
            ...(input.requirements.coverage.notes ?? []).map((note) => `Coverage note: ${note}`),
          ]
        : []),
      "",
      input.requirements.extractionStatus === "partial"
        ? "Application prompts/questions found in the notice (verify wording):"
        : "Verified application prompts:",
      ...(input.requirements.extractedPrompts?.length
        ? input.requirements.extractedPrompts.flatMap((item) => [
            `- ${item.question}${item.maxWords ? ` (max ${item.maxWords} words)` : ""}${item.maxCharacters ? ` (max ${item.maxCharacters} characters)` : ""}${item.maxPages ? ` (max ${item.maxPages} pages)` : ""}`,
            `  Source quote: "${item.evidenceQuote}"${item.sourceUrl ? ` — ${item.sourceUrl}` : ""}`,
          ])
        : ["- No exact application prompts were verified."]),
      "",
      "Verified evaluation criteria:",
      ...(input.requirements.rubricCriteria?.length
        ? input.requirements.rubricCriteria.map(
            (item) =>
              `- ${item.criterion}${item.weightPercent === undefined ? "" : ` (${item.weightPercent}%)`} — "${item.evidenceQuote}"${item.sourceUrl ? ` — ${item.sourceUrl}` : ""}`,
          )
        : ["- No exact scoring criteria or weights were verified."]),
      "",
      `Extraction status: ${input.requirements.extractionStatus ?? "partial"}.`,
      ...(input.requirements.extractionNotes ?? []).map((note) => `Extraction note: ${note}`),
      "Verify exact prompt wording and rubric weights directly in the funder's official guidelines before submitting. This checklist is not an authoritative compliance determination.",
    ].join("\n");
    files["requirements/compliance-checklist.txt"] = strToU8(checklist);

    const pageLimit = input.requirements.formatting.pageLimit;
    const wordLimit = input.requirements.formatting.wordCountLimit;
    if (pageLimit !== undefined || wordLimit !== undefined) {
      const warnings = formattingRows.flatMap((row) => [
        ...(pageLimit !== undefined && row.pages > pageLimit
          ? [`- ${row.file} is ${row.pages} pages and exceeds the ${pageLimit}-page limit.`]
          : []),
        ...(wordLimit !== undefined && row.words > wordLimit
          ? [
              `- ${row.file} is ${row.words.toLocaleString("en-US")} words and exceeds the ${wordLimit.toLocaleString("en-US")}-word limit.`,
            ]
          : []),
      ]);
      files["requirements/formatting-report.txt"] = strToU8(
        [
          "FORMATTING CHECK",
          `Required font: ${input.requirements.formatting.fontFamilyRequired ?? "Not stated"}${
            input.requirements.formatting.fontSizePoints
              ? ` at ${input.requirements.formatting.fontSizePoints} pt`
              : ""
          }`,
          `Page limit: ${pageLimit ?? "Not stated"}`,
          `Word limit: ${wordLimit ?? "Not stated"}`,
          "",
          "Generated narrative PDFs:",
          ...formattingRows.map(
            (row) =>
              `- ${row.file}: ${row.pages} page(s), ${row.words.toLocaleString("en-US")} words`,
          ),
          "",
          ...(warnings.length
            ? ["Warnings:", ...warnings]
            : ["No generated PDF exceeds the stated limit."]),
          "",
          "Page counts come from the generated PDF layout; confirm the final file in the funder's portal before submitting.",
        ].join("\n"),
      );
    }
  }

  files["requirements/action-list.txt"] = strToU8(
    applicantActionList({
      documents: input.documents,
      ...(input.applicant ? { applicant: input.applicant } : {}),
      ...(input.requirements ? { requirements: input.requirements } : {}),
      ...(funderDocuments.length ? { requiredDocuments: funderDocuments } : {}),
      ...(input.budget ? { budget: input.budget } : {}),
      ...(input.reviewNotes?.length ? { reviewNotes: input.reviewNotes } : {}),
      hasMarkers: hasReviewMarkers,
      preparedOn,
    }),
  );

  files["submission-checklist.txt"] = strToU8(
    [
      "SUBMISSION CHECKLIST (INTERNAL)",
      `Program: ${input.grantTitle}`,
      `Applicant: ${input.applicant?.name?.trim() || input.applicant?.projectName?.trim() || "Not provided"}`,
      `Location: ${input.applicant?.location?.trim() || "Not provided"}`,
      `Official application portal: ${input.portalUrl?.trim() || "Not listed; verify the official funder site."}`,
      `Official guidelines: ${input.guidelinesUrl?.trim() || "Not listed; locate the current official notice before drafting or submitting."}`,
      "",
      "Before submitting:",
      "- Confirm the program is open and that this notice is the current funding cycle.",
      "- Verify applicant eligibility, deadline, award limits, and all submission instructions on the official notice.",
      hasReviewMarkers
        ? "- Work through requirements/action-list.txt and replace every highlighted [Needs evidence: ...] note with verified information."
        : "- Work through requirements/action-list.txt and resolve every open item before filing.",
      "- Attach every mandatory form and evidence item required by the current solicitation.",
      "- Confirm budget totals, matching funds, file formats, and page or word limits.",
      "- Confirm the generated PDFs match the funder's required font, margins, spacing and page limit.",
      "- Answer the rubric criteria in the funder's order, with one measurable outcome per objective and evidence behind every claim.",
      "- Sign the cover sheet, submit through the official portal, and save the submission confirmation.",
      ...(funderDocuments.length
        ? ["", "Documents the funder page asks for:", ...funderDocuments.map((name) => `- ${name}`)]
        : []),
    ].join("\n"),
  );

  files["applicant-profile.txt"] = strToU8(applicantProfileText({ ...input, preparedOn }));

  const coverLetter = coverLetterDocument({ ...input, preparedOn });
  writeDocument("cover/cover-letter", coverLetter, `${applicantName} — Cover Letter`);
  const coverSheet = coverSheetDocument({ ...input, preparedOn });
  writeDocument("cover/cover-sheet", coverSheet, `${applicantName} — Application Cover Sheet`);

  const contentsDocument: PackageDocument = {
    fileName: "Application Package Contents",
    meta: {
      label: "Application Package Contents",
      program: input.grantTitle,
      applicant: applicantName,
      ...(request ? { request: `${request} requested` } : {}),
      preparedOn,
    },
    sections: [
      {
        title: "",
        body: [
          `Prepared for ${applicantName}${input.applicant?.projectName ? ` (${input.applicant.projectName})` : ""}${
            [place.city, place.stateName || place.stateCode].filter(Boolean).length
              ? `, ${[place.city, place.stateName || place.stateCode].filter(Boolean).join(", ")}`
              : ""
          }${request ? `. Amount requested: ${request}` : ""}.`,
          "This page lists every document in the package. File the reviewer-facing documents in the order shown; the internal working files are for the applicant only.",
        ].join("\n\n"),
      },
      {
        title: "Reviewer-facing documents, in filing order",
        blocks: [
          { kind: "bullet", text: "Cover Letter — cover/cover-letter.pdf" },
          { kind: "bullet", text: "Application Cover Sheet — cover/cover-sheet.pdf" },
          ...narrativePaths
            .filter((path) => path.endsWith(".pdf"))
            .map((path) => ({
              kind: "bullet" as const,
              text: `${
                path
                  .split("/")
                  .at(-1)
                  ?.replace(/\.pdf$/u, "") ?? "Project narrative"
              } — ${path}`,
            })),
          ...(input.budget
            ? [
                {
                  kind: "bullet" as const,
                  text: "Budget and Budget Justification — budget/budget.pdf",
                },
              ]
            : []),
        ],
      },
      {
        title: "Internal working files (do not submit)",
        blocks: [
          {
            kind: "bullet",
            text: "requirements/action-list.txt — every fact and check still open",
          },
          ...(input.requirements
            ? [
                {
                  kind: "bullet" as const,
                  text: "requirements/compliance-checklist.txt — what the notice requires",
                },
              ]
            : []),
          {
            kind: "bullet",
            text: "applicant-profile.txt — the intake values used to draft this package",
          },
          { kind: "bullet", text: "submission-checklist.txt and README.txt" },
          { kind: "bullet", text: "Editable DOCX and CSV versions of each document" },
        ],
      },
      {
        title: "Before filing",
        body: hasReviewMarkers
          ? "Open requirements/action-list.txt first. It lists every fact the application still needs and every eligibility check to confirm. Replace each highlighted note, re-export, then sign the cover sheet and submit through the funder's official portal."
          : "Open requirements/action-list.txt first. It lists every fact the application still needs and every eligibility check to confirm. Resolve every open item, then sign the cover sheet and submit through the funder's official portal.",
      },
    ],
  };
  writeDocument(
    "cover/cover-page",
    contentsDocument,
    `${applicantName} — Application Package Contents`,
  );

  const isFederal = input.budget?.input.track === "federal";
  files["README.txt"] = strToU8(
    [
      "GRANT APPLICATION PACKAGE",
      `Program: ${input.grantTitle}`,
      `Funder: ${input.funder}`,
      `Applicant: ${applicantName}`,
      ...(request ? [`Amount requested: ${request}`] : []),
      `Prepared: ${preparedOn}`,
      `Official application portal: ${input.portalUrl?.trim() || "Not listed; verify the official funder site."}`,
      `Official guidelines: ${input.guidelinesUrl?.trim() || "Not listed; locate the current official notice before drafting or submitting."}`,
      "",
      "HOW TO USE THIS PACKAGE",
      "1. Read requirements/action-list.txt. It lists the facts and checks the application still needs.",
      "2. Edit the DOCX files, or edit the narrative in AutoGrant and export again.",
      hasReviewMarkers
        ? "3. Replace every highlighted [Needs evidence: ...] note with verified information."
        : "3. Resolve every open item in requirements/action-list.txt.",
      "4. Re-export, confirm the figures match across the letter, narrative and budget, then sign the cover sheet.",
      "5. Submit through the funder's official portal and save the confirmation.",
      "",
      "WHAT IS INSIDE",
      "- cover/cover-letter.pdf — one-page letter introducing the application and the request.",
      "- cover/cover-sheet.pdf — form-style face sheet with the applicant, project, request and signature block.",
      "- cover/cover-page.pdf — contents page listing every file in filing order.",
      ...(narrativePaths.some((path) => path.endsWith(".pdf"))
        ? [
            `- narratives/ — ${narrativePaths.filter((path) => path.endsWith(".pdf")).length} document(s) in PDF, DOCX and TXT: ${narrativePaths
              .filter((path) => path.endsWith(".pdf"))
              .map(
                (path) =>
                  path
                    .split("/")
                    .at(-1)
                    ?.replace(/\.pdf$/u, "") ?? "",
              )
              .join("; ")}.`,
          ]
        : []),
      ...(input.budget
        ? [
            "- budget/budget.pdf — budget summary, itemized costs and justification; budget/budget.csv for editing.",
          ]
        : []),
      "- requirements/action-list.txt — internal list of missing facts and eligibility checks.",
      "- requirements/compliance-checklist.txt — internal record of what the notice requires.",
      "- applicant-profile.txt — internal record of the intake values used.",
      "",
      "LIMITS",
      "Generated narratives are editable drafts, not a certified filing. Verify every fact, heading, limit and attachment against the current official solicitation.",
      "Verify exact prompt wording and rubric weights directly in the funder's official guidelines before submitting; unavailable or gated instructions are never inferred.",
      ...(isFederal
        ? ["This is not an official SF-424 or SF-424A. Enter final figures in the federal system."]
        : []),
      "Any included compliance checklist is AI-extracted from publicly fetched guidelines or user-provided text and must be checked against the current official notice.",
      "Vault attachments are included only when the user selected the include-evidence option.",
    ].join("\n"),
  );

  return zipSync(files, { level: 6 });
}
