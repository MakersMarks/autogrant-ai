import { nativePlatform } from "./platform";

export type SaveFileOutcome = "shared" | "downloaded" | "cancelled";

function safeFileName(fileName: string): string {
  const cleaned = fileName
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, " ")
    .slice(0, 120);
  return cleaned || "autogrant-file";
}

function downloadOnWeb(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  link.style.display = "none";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the file."));
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(blob);
  });
}

function isCancelledShare(error: unknown): boolean {
  if (error instanceof DOMException && error.name === "AbortError") return true;
  return error instanceof Error && /cancel|dismiss/iu.test(error.message);
}

async function saveOnNative(blob: Blob, fileName: string, title?: string): Promise<SaveFileOutcome> {
  const [{ Filesystem, Directory }, { Share }] = await Promise.all([
    import("@capacitor/filesystem"),
    import("@capacitor/share"),
  ]);
  const base64 = await blobToBase64(blob);
  const path = `autogrant/${Date.now()}-${fileName}`;
  await Filesystem.writeFile({
    path,
    data: base64,
    directory: Directory.Cache,
    recursive: true,
  });
  const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache });
  try {
    await Share.share({
      title: title ?? fileName,
      url: uri,
      files: [uri],
      dialogTitle: title ?? `Save or share ${fileName}`,
    });
    return "shared";
  } catch (error) {
    if (isCancelledShare(error)) return "cancelled";
    throw error;
  }
}

/**
 * Saves a file on a phone (through the share/save sheet) or downloads it in a
 * browser. Web downloads start immediately, before any promise microtask runs,
 * so existing click-based downloads keep their behavior.
 */
export function saveBlobToDevice(
  fileName: string,
  data: Blob | string,
  options: { mimeType?: string; title?: string } = {},
): Promise<SaveFileOutcome> {
  const name = safeFileName(fileName);
  const blob =
    typeof data === "string"
      ? new Blob([data], { type: options.mimeType ?? "text/plain;charset=utf-8" })
      : data;
  if (nativePlatform() === "web") {
    downloadOnWeb(blob, name);
    return Promise.resolve("downloaded");
  }
  return saveOnNative(blob, name, options.title).catch((error: unknown) => {
    if (error instanceof Error && error.message) throw error;
    throw new Error("Could not save the file. Try again.");
  });
}
