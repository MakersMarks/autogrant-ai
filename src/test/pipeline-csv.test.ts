import { describe, expect, it } from "vitest";

import { pipelineCsv, pipelineCsvFileName, type PipelineCsvRow } from "@/lib/grants/pipeline-csv";

const row: PipelineCsvRow = {
  title: "Critical minerals grant",
  funder: "Example Fund",
  amount: "$25,000",
  status: "Draft",
  deadline: "2026-12-15",
  nextTask: "Request partner letter",
  confirmation: "CONF-123",
};

describe("pipelineCsv", () => {
  it("writes a BOM, a header and one row per application", () => {
    const csv = pipelineCsv([row]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toBe(
      "\uFEFFGrant,Funder,Amount,Status,Deadline,Next task,Confirmation\r\n" +
        'Critical minerals grant,Example Fund,"$25,000",Draft,2026-12-15,Request partner letter,CONF-123\r\n',
    );
  });

  it("quotes commas, quotes and newlines", () => {
    const csv = pipelineCsv([
      {
        ...row,
        title: 'Mining, "critical" minerals',
        nextTask: "Line one\nLine two",
      },
    ]);
    expect(csv).toContain('"Mining, ""critical"" minerals"');
    expect(csv).toContain('"Line one\nLine two"');
  });

  it("neutralizes spreadsheet formulas", () => {
    const csv = pipelineCsv([
      {
        ...row,
        title: '=HYPERLINK("http://evil")',
        funder: "+1 (555) 555-5555",
        nextTask: "-50",
        confirmation: "@SUM(A1)",
      },
    ]);
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(csv).toContain("'+1 (555) 555-5555");
    expect(csv).toContain("'-50");
    expect(csv).toContain("'@SUM(A1)");
  });

  it("writes only the header for an empty pipeline", () => {
    expect(pipelineCsv([])).toBe(
      "\uFEFFGrant,Funder,Amount,Status,Deadline,Next task,Confirmation\r\n",
    );
  });
});

describe("pipelineCsvFileName", () => {
  it("uses the export date", () => {
    expect(pipelineCsvFileName(new Date(2026, 11, 2))).toBe("autogrant-pipeline-2026-12-02.csv");
  });
});
