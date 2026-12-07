import type { PreviewProgram } from "@/lib/grants/preview-ranking";

/**
 * The public preview reads a small JSON file the nightly crawlers refresh,
 * instead of scanning `site_grants` while a visitor waits. The file is versioned
 * in the repository so a deploy always ships a readable directory.
 */
export const PREVIEW_SNAPSHOT_URL = "/preview-grants.json";
export const PREVIEW_SNAPSHOT_STORAGE_KEY = "autogrant.previewSnapshot.v1";
export const PREVIEW_SNAPSHOT_TIMEOUT_MS = 2500;
const MAX_SNAPSHOT_PROGRAMS = 60;

export type PreviewSnapshot = { updatedAt: string; programs: PreviewProgram[] };

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function number(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parseProgram(value: unknown): PreviewProgram | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const id = text(row["id"]);
  const title = text(row["title"]);
  if (!id || !title) return null;
  const close = text(row["close_date"]);
  const rawStates = row["states"];
  const states = Array.isArray(rawStates)
    ? rawStates
        .filter((code): code is string => typeof code === "string")
        .map((code) => code.trim().toUpperCase())
        .filter(Boolean)
    : [];
  return {
    id,
    title,
    funder_name: text(row["funder_name"]),
    funder: text(row["funder"]),
    amount_max: number(row["amount_max"]),
    close_date: close && /^\d{4}-\d{2}-\d{2}/u.test(close) ? close.slice(0, 10) : null,
    is_rolling: row["is_rolling"] === true,
    states,
    summary_text: text(row["summary_text"]) ?? "",
    deadline_text: text(row["deadline_text"]),
    origin: "live",
  };
}

/** Accepts only the snapshot this app writes; anything else is ignored. */
export function parsePreviewSnapshot(value: unknown): PreviewSnapshot | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const updatedAt = text(record["updatedAt"]);
  if (!updatedAt || Number.isNaN(Date.parse(updatedAt))) return null;
  const rawPrograms = record["programs"];
  if (!Array.isArray(rawPrograms)) return null;
  const programs = rawPrograms.flatMap((row) => {
    const program = parseProgram(row);
    return program ? [program] : [];
  });
  if (programs.length === 0) return null;
  return { updatedAt, programs: programs.slice(0, MAX_SNAPSHOT_PROGRAMS) };
}

export function readCachedPreviewSnapshot(): PreviewSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PREVIEW_SNAPSHOT_STORAGE_KEY);
    return raw ? parsePreviewSnapshot(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function writeCachedPreviewSnapshot(snapshot: PreviewSnapshot): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      PREVIEW_SNAPSHOT_STORAGE_KEY,
      JSON.stringify({
        updatedAt: snapshot.updatedAt,
        programs: snapshot.programs.slice(0, MAX_SNAPSHOT_PROGRAMS),
      }),
    );
  } catch {
    // A full or blocked storage area only costs the offline fallback.
  }
}
