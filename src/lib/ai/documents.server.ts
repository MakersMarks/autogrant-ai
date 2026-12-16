// These libraries are large (the PDF engine is over 2 MB) and load on demand.
// A server request that only reads plain text or calls AI should not pay to
// parse them into the Worker, which pushed Cloudflare into error 1102.
type ZipTools = {
  unzipSync: typeof import("fflate").unzipSync;
  strFromU8: typeof import("fflate").strFromU8;
};

async function zipTools(): Promise<ZipTools> {
  const fflate = await import("fflate");
  return { unzipSync: fflate.unzipSync, strFromU8: fflate.strFromU8 };
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/giu, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/gu, (_, decimal: string) => String.fromCodePoint(Number(decimal)))
    .replace(/&lt;/gu, "<")
    .replace(/&gt;/gu, ">")
    .replace(/&quot;/gu, '"')
    .replace(/&apos;/gu, "'")
    .replace(/&nbsp;/gu, " ")
    .replace(/&amp;/gu, "&");
}

function stripWordXml(xml: string): string {
  return decodeXmlEntities(
    xml
      .replace(/<w:tab\/>/gu, "\t")
      .replace(/<\/w:tc>/gu, "\t")
      .replace(/<\/w:p>/gu, "\n")
      .replace(/<\/w:tr>/gu, "\n")
      .replace(/<[^>]*>/gu, ""),
  );
}

async function extractDocxText(bytes: Uint8Array): Promise<string> {
  const { unzipSync, strFromU8 } = await zipTools();
  const entries = unzipSync(bytes, {
    filter: (entry) => {
      if (entry.originalSize > 30 * 1024 * 1024)
        throw new Error("Word document expands beyond safe processing size.");
      return /^word\/(document|header\d+|footer\d+|footnotes|endnotes)\.xml$/.test(entry.name);
    },
  });
  return Object.values(entries)
    .map((entry) => stripWordXml(strFromU8(entry)))
    .join("\n");
}

async function sharedStringsForSpreadsheet(
  bytes: Uint8Array,
  strFromU8: ZipTools["strFromU8"],
): Promise<string[]> {
  const { unzipSync } = await zipTools();
  const entries = unzipSync(bytes, {
    filter: (entry) => entry.name === "xl/sharedStrings.xml",
  });
  const xml = entries["xl/sharedStrings.xml"] ? strFromU8(entries["xl/sharedStrings.xml"]) : "";
  if (!xml) return [];
  return [...xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/gu)].map((match) => {
    const texts = [...match[1]!.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/gu)].map((part) =>
      decodeXmlEntities(part[1]!),
    );
    return texts.join("");
  });
}

async function extractXlsxText(bytes: Uint8Array): Promise<string> {
  const { unzipSync, strFromU8 } = await zipTools();
  const entries = unzipSync(bytes, {
    filter: (entry) => {
      if (entry.originalSize > 30 * 1024 * 1024)
        throw new Error("Spreadsheet expands beyond safe processing size.");
      return /^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/.test(entry.name);
    },
  });
  const shared = await sharedStringsForSpreadsheet(bytes, strFromU8);
  const sheets = Object.entries(entries)
    .filter(([name]) => name.startsWith("xl/worksheets/"))
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));
  const output = sheets.map(([name, data], index) => {
    const xml = strFromU8(data);
    const rows = [...xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/gu)].map((row) => {
      const cells = [...row[1]!.matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/gu)].map((cell) => {
        const attributes = cell[1]!;
        const inner = cell[2]!;
        const type = /\bt="([^"]+)"/u.exec(attributes)?.[1];
        const value = /<v\b[^>]*>([\s\S]*?)<\/v>/u.exec(inner)?.[1];
        const inline = /<is\b[^>]*>[\s\S]*?<t\b[^>]*>([\s\S]*?)<\/t>/u.exec(inner)?.[1];
        if (inline !== undefined) return decodeXmlEntities(inline);
        if (type === "s" && value !== undefined) return shared[Number(value)] ?? "";
        return value === undefined ? "" : decodeXmlEntities(value);
      });
      return cells.join("\t");
    });
    const body = rows.filter((row) => row.trim()).join("\n");
    return body ? `Sheet ${index + 1} (${name.replace(/^xl\/worksheets\//u, "")})\n${body}` : "";
  });
  return output.filter(Boolean).join("\n\n");
}

function stripHtmlText(html: string): string {
  return decodeXmlEntities(
    html
      .replace(/<script\b[\s\S]*?<\/script>/giu, " ")
      .replace(/<style\b[\s\S]*?<\/style>/giu, " ")
      .replace(/<br\s*\/?>/giu, "\n")
      .replace(/<\/(?:p|div|li|tr|h[1-6])>/giu, "\n")
      .replace(/<[^>]*>/gu, " "),
  )
    .replace(/[ \t]{2,}/gu, " ")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}

async function extractOpenDocumentText(bytes: Uint8Array): Promise<string> {
  const { unzipSync, strFromU8 } = await zipTools();
  const entries = unzipSync(bytes, {
    filter: (entry) => {
      if (entry.originalSize > 30 * 1024 * 1024)
        throw new Error("OpenDocument expands beyond safe processing size.");
      return entry.name === "content.xml";
    },
  });
  const xml = entries["content.xml"] ? strFromU8(entries["content.xml"]) : "";
  if (!xml) throw new Error("OpenDocument has no readable content.");
  return stripHtmlText(
    xml
      .replace(/<text:tab\b[^>]*\/>/giu, "\t")
      .replace(/<text:line-break\b[^>]*\/>/giu, "\n")
      .replace(/<\/text:(?:p|h)>/giu, "\n"),
  );
}

async function extractPptxText(bytes: Uint8Array): Promise<string> {
  const { unzipSync, strFromU8 } = await zipTools();
  const entries = unzipSync(bytes, {
    filter: (entry) => {
      if (entry.originalSize > 30 * 1024 * 1024)
        throw new Error("Presentation expands beyond safe processing size.");
      return /^ppt\/slides\/slide\d+\.xml$/.test(entry.name);
    },
  });
  return Object.entries(entries)
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([name, data], index) => {
      const text = decodeXmlEntities(
        strFromU8(data)
          .replace(/<a:br\s*\/>/gu, "\n")
          .replace(/<\/a:p>/gu, "\n")
          .replace(/<[^>]*>/gu, ""),
      )
        .replace(/\n{3,}/gu, "\n\n")
        .trim();
      return text ? `Slide ${index + 1}\n${text}` : "";
    })
    .filter(Boolean)
    .join("\n\n");
}

function extractRtfText(bytes: Uint8Array): string {
  let text = new TextDecoder().decode(bytes);
  // Drop destination groups such as font tables and embedded images.
  for (let pass = 0; pass < 4; pass += 1) text = text.replace(/\{\\\*[\s\S]*?\}/gu, "");
  text = text
    .replace(/\\par\b/gu, "\n")
    .replace(/\\line\b/gu, "\n")
    .replace(/\\tab\b/gu, "\t")
    .replace(/\\'([0-9a-f]{2})/giu, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    )
    .replace(/\\u(-?\d+)\??/gu, (_, value: string) =>
      String.fromCharCode(Number.parseInt(value, 10)),
    )
    .replace(/\\[a-z]+-?\d*\s?/giu, "")
    .replace(/[{}]/gu, "")
    .replace(/\\[\\{}]/gu, "");
  return text.replace(/\n{3,}/gu, "\n\n").trim();
}

export async function extractDocumentText(bytes: Uint8Array, mime: string): Promise<string> {
  if (
    mime === "text/plain" ||
    mime === "text/markdown" ||
    mime === "text/csv" ||
    mime === "text/html"
  ) {
    const text = new TextDecoder().decode(bytes);
    return mime === "text/html" ? stripHtmlText(text) : text;
  }
  if (mime === "application/rtf" || mime === "text/rtf") return extractRtfText(bytes);
  if (
    mime === "application/vnd.oasis.opendocument.text" ||
    mime === "application/vnd.oasis.opendocument.spreadsheet" ||
    mime === "application/vnd.oasis.opendocument.presentation"
  )
    return extractOpenDocumentText(bytes);
  if (mime === "application/pdf") {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(bytes, { maxImageSize: 16_777_216 });
    const result = await extractText(pdf, { mergePages: true });
    return result.text;
  }
  if (mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
    return extractDocxText(bytes);
  }
  if (mime === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") {
    return extractXlsxText(bytes);
  }
  if (mime === "application/vnd.openxmlformats-officedocument.presentationml.presentation") {
    return extractPptxText(bytes);
  }
  if (mime === "image/jpeg" || mime === "image/png") {
    const { generateWithGemini } = await import("./ai.server");
    return generateWithGemini(
      'You transcribe photos of business and identity documents for a grant application. Start with one line "Document type: <type>" (e.g. EIN letter, tax return, state filing, photo ID, receipt, unrelated photo). Then transcribe all readable text exactly. For photo IDs, transcribe only name, state, and expiration; never ID numbers. If the image is not a document, say "Document type: not a business document" and describe it in one sentence.',
      "Transcribe this image.",
      { data: bytes, mediaType: mime },
    );
  }
  throw new Error(
    "This file format cannot be read yet. Use PDF, DOCX, XLSX, PPTX, ODT, ODS, ODP, TXT, MD, CSV, HTML, RTF, JPG, or PNG.",
  );
}
