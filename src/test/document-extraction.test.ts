import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { extractDocumentText } from "@/lib/ai/documents.server";

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const PPTX_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const ODT_MIME = "application/vnd.oasis.opendocument.text";

describe("document text extraction", () => {
  it("reads shared strings and cell values from XLSX", async () => {
    const bytes = zipSync({
      "xl/sharedStrings.xml": strToU8(
        `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>EIN Letter</t></si><si><t>Business</t></si></sst>`,
      ),
      "xl/worksheets/sheet1.xml": strToU8(
        `<worksheet><sheetData><row><c t="s"><v>0</v></c><c t="s"><v>1</v></c></row><row><c><v>12345</v></c></row></sheetData></worksheet>`,
      ),
    });
    const text = await extractDocumentText(bytes, XLSX_MIME);
    expect(text).toContain("EIN Letter\tBusiness");
    expect(text).toContain("12345");
  });

  it("reads slide text from PPTX", async () => {
    const bytes = zipSync({
      "ppt/slides/slide1.xml": strToU8(
        `<p:sld xmlns:p="p" xmlns:a="a"><a:p><a:r><a:t>Project Narrative</a:t></a:r></a:p><a:p><a:t>Budget and milestones</a:t></a:p></p:sld>`,
      ),
    });
    const text = await extractDocumentText(bytes, PPTX_MIME);
    expect(text).toContain("Slide 1");
    expect(text).toContain("Project Narrative");
    expect(text).toContain("Budget and milestones");
  });

  it("reads Word paragraphs from DOCX", async () => {
    const bytes = zipSync({
      "word/document.xml": strToU8(
        `<w:document xmlns:w="w"><w:body><w:p><w:r><w:t>Business Plan</w:t></w:r></w:p><w:p><w:r><w:t>Market and team</w:t></w:r></w:p></w:body></w:document>`,
      ),
    });
    const text = await extractDocumentText(bytes, DOCX_MIME);
    expect(text).toContain("Business Plan");
    expect(text).toContain("Market and team");
  });

  it("reads Markdown and RTF text", async () => {
    expect(await extractDocumentText(strToU8("# Grant notes\nBudget"), "text/markdown")).toContain(
      "Grant notes",
    );
    const rtf = strToU8(
      "{\\rtf1\\ansi This is a \\b business\\b0  plan.\\par Budget and milestones.}",
    );
    const text = await extractDocumentText(rtf, "application/rtf");
    expect(text).toContain("This is a business plan.");
    expect(text).toContain("Budget and milestones.");
  });

  it("reads HTML and ODT documents", async () => {
    const html = strToU8(
      `<html><body><h1>Business Plan</h1><p>Market &amp; revenue</p><script>ignore()</script></body></html>`,
    );
    const htmlText = await extractDocumentText(html, "text/html");
    expect(htmlText).toContain("Business Plan");
    expect(htmlText).toContain("Market & revenue");
    expect(htmlText).not.toContain("ignore()");

    const odt = zipSync({
      "content.xml": strToU8(
        `<office:document-content xmlns:office="o" xmlns:text="t"><office:body><office:text><text:h>Grant Narrative</text:h><text:p>Budget &amp; milestones</text:p></office:text></office:body></office:document-content>`,
      ),
    });
    const odtText = await extractDocumentText(odt, ODT_MIME);
    expect(odtText).toContain("Grant Narrative");
    expect(odtText).toContain("Budget & milestones");
  });

  it("fails explicitly for a format it cannot read", async () => {
    await expect(extractDocumentText(strToU8("GIF89a"), "image/gif")).rejects.toThrow(
      /cannot be read/iu,
    );
  });
});
