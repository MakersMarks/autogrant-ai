/**
 * CSV export of the application pipeline.
 *
 * Spreadsheet apps treat cells starting with =, +, - or @ as formulas, so those
 * values are prefixed with an apostrophe (the same guard the application package
 * uses for its budget worksheet). Quoting follows RFC 4180.
 */

export type PipelineCsvRow = {
  title: string;
  funder?: string | undefined;
  amount?: string | undefined;
  status: string;
  deadline?: string | undefined;
  nextTask?: string | undefined;
  confirmation?: string | undefined;
};

const HEADER = [
  "Grant",
  "Funder",
  "Amount",
  "Status",
  "Deadline",
  "Next task",
  "Confirmation",
] as const;

function csvCell(value: string | undefined): string {
  const text = (value ?? "").replace(/\r\n|\r/g, "\n");
  const neutralized = /^[=+\-@\t]/.test(text) ? `'${text}` : text;
  return /[",\n]/.test(neutralized) ? `"${neutralized.replaceAll('"', '""')}"` : neutralized;
}

/** Full CSV text, including a BOM so Excel opens UTF-8 names correctly. */
export function pipelineCsv(rows: readonly PipelineCsvRow[]): string {
  const lines = [HEADER.join(",")];
  for (const row of rows) {
    lines.push(
      [
        csvCell(row.title),
        csvCell(row.funder),
        csvCell(row.amount),
        csvCell(row.status),
        csvCell(row.deadline),
        csvCell(row.nextTask),
        csvCell(row.confirmation),
      ].join(","),
    );
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export function pipelineCsvFileName(now: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `autogrant-pipeline-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.csv`;
}
