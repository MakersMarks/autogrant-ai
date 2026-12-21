/**
 * Portal-safe file names for uploads and package exports.
 *
 * Funders often reject spaces and symbols in file names. These helpers keep
 * only letters, numbers and one separator, and follow the notice's own rule
 * when it prints an example or picks a separator.
 */

export type PortalFileNamingInput =
  | {
      separator?: "_" | "-" | undefined;
      example?: string | undefined;
      prefix?: string | undefined;
    }
  | null
  | undefined;

/** The separator and prefix a notice's file naming rule asks for. */
export function portalFileNaming(fileNaming?: PortalFileNamingInput): {
  separator: "_" | "-";
  prefix: string;
} {
  const separator: "_" | "-" = fileNaming?.separator === "-" ? "-" : "_";
  const examplePrefix = /^([A-Za-z]+)\d+[_-]/u.exec(fileNaming?.example ?? "")?.[1];
  const rawPrefix = fileNaming?.prefix ?? examplePrefix ?? "Attachment";
  const prefix = rawPrefix.replace(/[^A-Za-z]/gu, "") || "Attachment";
  return { separator, prefix };
}

/** One path segment with only letters, numbers and the chosen separator. */
export function portalFileSegment(
  value: string,
  separator: "_" | "-" = "_",
  maxLength = 48,
): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/gu, "")
    .replace(/[^A-Za-z0-9]+/gu, separator)
    .replace(new RegExp(`${separator}+`, "gu"), separator)
    .replace(new RegExp(`^${separator}+|${separator}+$`, "gu"), "")
    .slice(0, maxLength);
}

function fileExtension(value: string): { stem: string; extension: string } {
  const name = value.split(/[\\/]/u).pop() ?? "";
  const match = /\.([A-Za-z0-9]{1,6})$/u.exec(name);
  if (!match) return { stem: name, extension: "" };
  return { stem: name.slice(0, -match[0].length), extension: match[1]!.toLowerCase() };
}

/**
 * A numbered, portal-safe file name. When `forcedExtension` is set the result
 * always uses that extension; otherwise the original extension is kept.
 */
export function portalSafeFileName(
  value: string,
  index = 0,
  separator: "_" | "-" = "_",
  prefix = "Attachment",
  forcedExtension?: string,
): string {
  const { stem, extension } = fileExtension(value);
  const base = portalFileSegment(stem, separator, 48);
  const cleanPrefix = prefix.replace(/[^A-Za-z]/gu, "") || "Attachment";
  const ext = (forcedExtension ?? extension).replace(/[^A-Za-z0-9]/gu, "").toLowerCase();
  return `${cleanPrefix}${index + 1}${separator}${base || "File"}${ext ? `.${ext}` : ""}`;
}
