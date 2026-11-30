import { strToU8, zipSync } from "fflate";
import { buildBudgetJustification, type BudgetCalculation, type BudgetInput } from "@/lib/budget";
import type { GrantRequirementBOM } from "@/lib/ai/rfp-parser";
import { parseLocation } from "@/lib/grants-gov/rules";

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
  fundingGoal?: string;
  fundingPurpose?: string;
  demographics?: readonly string[];
};

export type PackageDocument = {
  fileName: string;
  sections: Array<{ title: string; body: string }>;
};

export type PackageAttachment = {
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

function wrapPdfLine(text: string, maxLength = 92) {
  const words = text.split(/\s+/u);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (!word) continue;
    if (line && line.length + word.length + 1 > maxLength) {
      lines.push(line);
      line = "";
    }
    if (word.length > maxLength) {
      if (line) lines.push(line);
      for (let offset = 0; offset < word.length; offset += maxLength) {
        const fragment = word.slice(offset, offset + maxLength);
        if (offset + maxLength < word.length) lines.push(fragment);
        else line = fragment;
      }
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

export type PdfOptions = {
  /** Times is the common grant-review standard; Helvetica is the usual alternative. */
  fontFamily?: "times" | "helvetica" | "courier";
  fontSize?: number;
  /** Margin in PDF points; 72 points = one inch. */
  margin?: number;
  /** Small running header printed on every page. */
  header?: string;
  pageNumbers?: boolean;
};

const PDF_FONTS = {
  times: { regular: "Times-Roman", bold: "Times-Bold", widthFactor: 0.5 },
  helvetica: { regular: "Helvetica", bold: "Helvetica-Bold", widthFactor: 0.5 },
  courier: { regular: "Courier", bold: "Courier-Bold", widthFactor: 0.6 },
} as const;

/**
 * Create a review-friendly PDF: standard 11pt serif text, one-inch margins,
 * bold headings and page numbers. Grant reviewers read hundreds of pages, so
 * legibility beats squeezing content onto fewer pages.
 */
function countPdfPages(bytes: Uint8Array): number {
  const text = new TextDecoder("latin1").decode(bytes);
  return Number(/\/Count\s+(\d+)/u.exec(text)?.[1] ?? 0) || 1;
}

export function createPdf(document: PackageDocument, options: PdfOptions = {}) {
  const font = PDF_FONTS[options.fontFamily ?? "times"];
  const fontSize = Math.min(14, Math.max(9, options.fontSize ?? 11));
  const headingSize = Math.min(16, fontSize + 1);
  const leading = Math.round(fontSize * 1.4);
  const margin = Math.min(108, Math.max(36, options.margin ?? 72));
  const header = options.header?.trim() ?? "";
  const pageNumbers = options.pageNumbers ?? true;
  const maxChars = Math.max(
    40,
    Math.floor((612 - margin * 2) / Math.max(0.4, font.widthFactor * fontSize)),
  );
  const contentTop = 792 - margin - (header ? leading + 6 : 0);
  const bottomLimit = margin + (pageNumbers ? leading : 0);
  const linesPerPage = Math.max(12, Math.floor((contentTop - bottomLimit) / leading));

  const pageLines: Array<Array<{ text: string; heading: boolean }>> = [[]];
  let page = 0;
  const addLine = (text: string, heading = false) => {
    if (pageLines[page]!.length >= linesPerPage) {
      page += 1;
      pageLines.push([]);
    }
    pageLines[page]!.push({ text, heading });
  };
  addLine(document.fileName.replace(/\.[^.]+$/u, ""), true);
  addLine("");
  for (const section of document.sections) {
    addLine(section.title, true);
    for (const paragraphText of section.body.split(/\r?\n/u)) {
      for (const line of wrapPdfLine(paragraphText, maxChars)) addLine(line);
      addLine("");
    }
  }

  const objects: string[] = [];
  const addObject = (value: string) => {
    objects.push(value);
    return objects.length;
  };
  const catalogId = addObject("");
  const pagesId = addObject("");
  const regularFontId = addObject(
    `<< /Type /Font /Subtype /Type1 /BaseFont /${font.regular} /Encoding /WinAnsiEncoding >>`,
  );
  const boldFontId = addObject(
    `<< /Type /Font /Subtype /Type1 /BaseFont /${font.bold} /Encoding /WinAnsiEncoding >>`,
  );
  const pageIds: number[] = [];

  for (const [index, lines] of pageLines.entries()) {
    const commands = ["BT"];
    let y = contentTop;
    for (const line of lines) {
      const lineSize = line.heading ? headingSize : fontSize;
      commands.push(
        `/${line.heading ? "F2" : "F1"} ${lineSize} Tf 1 0 0 1 ${margin} ${y} Tm ${pdfLiteral(line.text)} Tj`,
      );
      y -= leading;
    }
    commands.push("ET");
    if (header) {
      commands.push(
        `BT /F1 8 Tf 1 0 0 1 ${margin} ${792 - margin + 4} Tm ${pdfLiteral(header)} Tj ET`,
      );
    }
    if (pageNumbers) {
      commands.push(
        `BT /F1 8 Tf 1 0 0 1 ${margin} ${Math.max(18, margin / 2)} Tm ${pdfLiteral(`Page ${index + 1} of ${pageLines.length}`)} Tj ET`,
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

function paragraph(
  text: string,
  options: { bold?: boolean; heading?: boolean; font?: string; fontSize?: number } = {},
) {
  const bodyPoints = options.fontSize ?? 11;
  const size = (options.heading ? bodyPoints + 2 : bodyPoints) * 2;
  const font = options.font ?? DOCX_FONTS.times;
  return `<w:p><w:pPr><w:spacing w:after="${options.heading ? 160 : 120}" w:line="276" w:lineRule="auto"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/>${options.bold || options.heading ? "<w:b/>" : ""}</w:rPr><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
}

export function createDocx(
  document: PackageDocument,
  options: { fontFamily?: PdfOptions["fontFamily"]; fontSize?: number } = {},
) {
  const font = DOCX_FONTS[options.fontFamily ?? "times"];
  const fontSize = options.fontSize ?? 11;
  const content = [
    paragraph(document.fileName.replace(/\.[^.]+$/u, ""), {
      heading: true,
      font,
      fontSize,
    }),
    ...document.sections.flatMap((section) => [
      paragraph(section.title, { heading: true, font, fontSize }),
      ...section.body.split(/\r?\n/u).map((line) => paragraph(line, { font, fontSize })),
    ]),
  ].join("");
  const entries = {
    "[Content_Types].xml": strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    ),
    "_rels/.rels": strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    ),
    "word/document.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${content}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`,
    ),
  };
  return zipSync(entries, { level: 6 });
}

function csvCell(value: string | number) {
  let text = String(value);
  if (typeof value === "string" && /^[\s]*[=+\-@]/u.test(value)) text = `'${text}`;
  return `"${text.replace(/"/gu, '""')}"`;
}

export function createBudgetCsv(input: BudgetInput, calculation: BudgetCalculation) {
  const rows: Array<Array<string | number>> = [
    [
      "Type",
      "Category / vendor",
      "Basis / description",
      "Quantity",
      "Unit cost",
      "Freight",
      "Tax",
      "Amount",
    ],
  ];
  if (input.track === "federal" && input.federalCosts) {
    for (const [category, amount] of Object.entries(input.federalCosts)) {
      if (amount > 0) rows.push(["Federal cost", category, "", "", "", "", "", amount]);
    }
  } else {
    for (const item of input.equipment) {
      const amount = item.quantity * item.unitCost + item.freight + item.tax;
      if (amount > 0)
        rows.push([
          "Equipment",
          item.vendor,
          "",
          item.quantity,
          item.unitCost,
          item.freight,
          item.tax,
          amount,
        ]);
    }
    for (const item of input.institutional) {
      if (item.amount > 0)
        rows.push(["Institutional", item.category, item.basis, "", "", "", "", item.amount]);
    }
  }
  rows.push(["Total project cost", "", "", "", "", "", "", calculation.totalProjectCost]);
  rows.push(["Grant request", "", "", "", "", "", "", calculation.grantRequest]);
  rows.push(["Required match", "", "", "", "", "", "", calculation.requiredMatch]);
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}

function applicantProfileText(input: {
  applicant?: PackageApplicant;
  grantTitle: string;
  funder: string;
  amount: string;
  portalUrl?: string;
  guidelinesUrl?: string;
}) {
  const applicant = input.applicant ?? {};
  const place = parseLocation(applicant.location);
  const or = (value: string | undefined | null) => value?.trim() || "Not provided";
  return [
    "APPLICANT PROFILE",
    "This sheet records the profile values used to match this program and draft the documents in this package. Values are applicant-reported unless a Vault document verifies them.",
    "",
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
    "",
    "REVIEW NOTES",
    "- Replace every [Needs evidence: ...] marker with verified applicant information before submission.",
    "- Confirm the city, state, county and ZIP against the funder's eligibility rules; local programs often define a service area.",
    "- Attach only documents the applicant is authorized to share. Do not add SSNs, full tax returns, or signatures to a draft.",
    "- AI-assisted drafts are working documents, not certifications, signatures, or official filings.",
  ].join("\n");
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
  attachments?: PackageAttachment[];
  /** All saved intake/settings fields the applicant wants reflected in the package. */
  applicant?: PackageApplicant;
  /** Extracted solicitation font rules; PDFs use a legible standard when absent. */
  formatting?: { fontFamily?: PdfOptions["fontFamily"]; fontSize?: number };
}) {
  const files: Record<string, Uint8Array> = {};
  const used = new Set<string>();
  const narrativePaths: string[] = [];
  const formattingRows: Array<{ file: string; pages: number; words: number }> = [];
  const pdfOptions: PdfOptions | undefined = input.formatting
    ? {
        ...(input.formatting.fontFamily ? { fontFamily: input.formatting.fontFamily } : {}),
        ...(input.formatting.fontSize ? { fontSize: input.formatting.fontSize } : {}),
      }
    : undefined;

  for (const document of input.documents) {
    const baseName = safeFileName(document.fileName).replace(/\.[^.]+$/u, "");
    const path = uniquePath(`narratives/${baseName}.docx`, used);
    files[path] = createDocx(document, {
      ...(input.formatting?.fontFamily ? { fontFamily: input.formatting.fontFamily } : {}),
      ...(input.formatting?.fontSize ? { fontSize: input.formatting.fontSize } : {}),
    });
    const pdfPath = uniquePath(`narratives/${baseName}.pdf`, used);
    files[pdfPath] = createPdf(document, pdfOptions);
    const textPath = uniquePath(`narratives/${baseName}.txt`, used);
    files[textPath] = strToU8(
      document.sections.map((section) => `${section.title}\n\n${section.body}`).join("\n\n"),
    );
    narrativePaths.push(path, pdfPath, textPath);
    formattingRows.push({
      file: pdfPath,
      pages: countPdfPages(files[pdfPath]!),
      words: document.sections.reduce(
        (total, section) =>
          total +
          section.body.trim().split(/\s+/u).filter(Boolean).length +
          section.title.split(/\s+/u).length,
        0,
      ),
    });
  }
  if (input.budget?.calculation.valid) {
    const budgetCsv = createBudgetCsv(input.budget.input, input.budget.calculation);
    files["budget/budget.csv"] = strToU8(budgetCsv);
    files["budget/budget.pdf"] = createPdf(
      {
        fileName: "Grant budget",
        sections: [{ title: "Budget worksheet (CSV rows)", body: budgetCsv }],
      },
      pdfOptions,
    );
    files["budget/budget-justification.txt"] = strToU8(
      buildBudgetJustification(input.budget.input, input.budget.calculation),
    );
  }
  for (const [index, attachment] of (input.attachments ?? []).entries()) {
    const safeName = safeFileName(attachment.fileName);
    const path = uniquePath(`vault/${index + 1}-${safeName}`, used);
    files[path] = attachment.bytes;
  }
  if (input.requirements) {
    const checklist = [
      `Program: ${input.requirements.grantTitle}`,
      `Submission method: ${input.requirements.formatting.submissionMedium}`,
      `Page limit: ${input.requirements.formatting.pageLimit ?? "Not stated"}`,
      `Word limit: ${input.requirements.formatting.wordCountLimit ?? "Not stated"}`,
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
      "Verified application prompts:",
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
          "Page counts come from the generated PDF layout; confirm the final file in the funder's portal before submitting.",
        ].join("\n"),
      );
    }
  }

  files["submission-checklist.txt"] = strToU8(
    [
      `Program: ${input.grantTitle}`,
      `Applicant: ${input.applicant?.name?.trim() || input.applicant?.projectName?.trim() || "Not provided"}`,
      `Location: ${input.applicant?.location?.trim() || "Not provided"}`,
      `Official application portal: ${input.portalUrl?.trim() || "Not listed; verify the official funder site."}`,
      `Official guidelines: ${input.guidelinesUrl?.trim() || "Not listed; locate the current official notice before drafting or submitting."}`,
      "",
      "Before submitting:",
      "- Confirm the program is open and that this notice is the current funding cycle.",
      "- Verify applicant eligibility, deadline, award limits, and all submission instructions on the official notice.",
      "- Review every generated draft and replace each [Needs evidence: ...] note with verified applicant information.",
      "- Attach every mandatory form and evidence item required by the current solicitation.",
      "- Confirm budget totals, matching funds, file formats, and page or word limits.",
      "- Match the funder's required font, margins, line spacing and page limit; the PDFs default to 11pt serif, one-inch margins and page numbers unless the parsed notice names another font.",
      "- Answer the rubric criteria in the funder's order, with one measurable outcome per objective and evidence behind every claim.",
      "- Verify exact prompt wording and rubric weights directly in the funder's official guidelines before submitting.",
      "- Submit through the official portal and save the submission confirmation.",
    ].join("\n"),
  );

  const place = parseLocation(input.applicant?.location);
  const coverPage: PackageDocument = {
    fileName: `Application Cover Page - ${input.grantTitle}.txt`,
    sections: [
      {
        title: "Applicant",
        body: [
          `Applicant / business: ${input.applicant?.name?.trim() || "Not provided"}`,
          `Project / venture: ${input.applicant?.projectName?.trim() || "Not provided"}`,
          `Legal entity: ${input.applicant?.entityType?.trim() || "Not provided"}`,
          `Contact: ${[input.applicant?.email?.trim(), input.applicant?.phone?.trim()].filter(Boolean).join(" · ") || "Not provided"}`,
        ].join("\n"),
      },
      {
        title: "Program & Funding Request",
        body: [
          `Funder: ${input.funder}`,
          `Program: ${input.grantTitle}`,
          `Listed award: ${input.amount}`,
          `Applicant funding goal: ${input.applicant?.fundingGoal?.trim() || "Not provided"}`,
          `Purpose: ${input.applicant?.fundingPurpose?.trim() || "Not provided"}`,
          `Official portal: ${input.portalUrl?.trim() || "Not listed; verify the funder site."}`,
        ].join("\n"),
      },
      {
        title: "Location & Eligibility",
        body: [
          `City: ${place.city || "Not provided"}`,
          `State: ${place.stateName || place.stateCode || "Not provided"}`,
          `ZIP: ${place.postalCode || "Not provided"}`,
          `County/parish/borough: ${place.county || "Not provided"}`,
          "Confirm this location against the funder's service area and eligibility rules before submission.",
        ].join("\n"),
      },
      {
        title: "Package Contents",
        body: [
          ...narrativePaths.map((path) => `- ${path}`),
          ...(input.budget
            ? ["- budget/budget.csv", "- budget/budget.pdf", "- budget/budget-justification.txt"]
            : []),
          ...(input.requirements
            ? [
                "- requirements/compliance-checklist.txt",
                ...(files["requirements/formatting-report.txt"]
                  ? ["- requirements/formatting-report.txt"]
                  : []),
              ]
            : []),
          "- submission-checklist.txt",
          "- applicant-profile.txt",
          ...(input.attachments?.length
            ? [`- ${input.attachments.length} Vault evidence file(s) under vault/`]
            : []),
        ].join("\n"),
      },
      {
        title: "Review & Submission",
        body: [
          "This package contains applicant-reviewed working drafts, not a certified filing, signature, or official submission.",
          "Check the current official notice for required forms, page or word limits, formatting, attachments, signatures, and cost share.",
          "The authorized applicant signs and submits through the funder's official system.",
        ].join("\n"),
      },
    ],
  };
  files["cover/cover-page.txt"] = strToU8(
    coverPage.sections.map((section) => `${section.title}\n\n${section.body}`).join("\n\n"),
  );
  files["cover/cover-page.pdf"] = createPdf(coverPage, {
    ...(pdfOptions ?? {}),
    header: `${input.grantTitle} — ${input.applicant?.name?.trim() || input.applicant?.projectName?.trim() || "Applicant"}`,
  });
  files["applicant-profile.txt"] = strToU8(applicantProfileText(input));

  files["README.txt"] = strToU8(
    [
      `Grant application working package`,
      `Funder: ${input.funder}`,
      `Program: ${input.grantTitle}`,
      `Listed award: ${input.amount}`,
      `Official application portal: ${input.portalUrl?.trim() || "Not listed; verify the official funder site."}`,
      `Official guidelines: ${input.guidelinesUrl?.trim() || "Not listed; locate the current official notice before drafting or submitting."}`,
      "",
      "Use submission-checklist.txt before filing.",
      "Applicant profile: see applicant-profile.txt for every saved intake and settings value used to match this program and draft these files.",
      "Cover page: see cover/cover-page.pdf for the reviewer-facing applicant, program, location, request and package contents.",
      "Generated narratives are editable working drafts. Review all facts, headings, limits, and evidence against the current official solicitation.",
      "Verify exact prompt wording and rubric weights directly in the funder's official guidelines before submitting; unavailable or gated instructions are never inferred.",
      "Narrative drafts are exported as PDF, DOCX, and TXT. Budget exports are PDF, CSV, and plain-text justification. Other required formats must be prepared in the funder's official system or with an approved tool.",
      "These are working drafts, not official SF-424/SF-424A forms. Verify SAM.gov registration and submit through the funder's official portal.",
      "Any included compliance checklist is AI-extracted from publicly fetched guidelines or user-provided text and must be checked against the current official notice.",
      "Vault attachments are included only when the user selected the include-evidence option.",
    ].join("\n"),
  );

  return zipSync(files, { level: 6 });
}
