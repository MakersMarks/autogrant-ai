import raw from "../../../build/public-directory-snapshot.json";
import { checkedLabel } from "@/lib/grants/preview-fit";
import type { PreviewProgram } from "@/lib/grants/preview-ranking";

/**
 * The public grant directory frozen at build time.
 *
 * Public hub and state routes read this data in the browser. Moving between
 * them never calls a server function on the Worker, so it never uses the
 * free plan's 10 ms CPU limit. Rebuild the site to refresh the list.
 */
export type StaticPublicDirectory = {
  note: string;
  /** Build date, as YYYY-MM-DD. */
  snapshotDate: string;
  /** Newest date any source was checked, as YYYY-MM-DD. */
  checkedDate: string;
  rows: PreviewProgram[];
};

export const publicDirectorySnapshot = raw as unknown as StaticPublicDirectory;

/** Plain date text for the frozen snapshot note. */
export function snapshotDateText(
  snapshotDate: string = publicDirectorySnapshot.snapshotDate,
): string {
  return checkedLabel(snapshotDate).replace(/^Checked /u, "");
}

/** Note shown on public grant pages: the list is frozen until the next build. */
export function frozenSnapshotNote(
  snapshotDate: string = publicDirectorySnapshot.snapshotDate,
): string {
  return `Frozen snapshot from the site build on ${snapshotDateText(snapshotDate)}. New programs and changed deadlines appear after the next build.`;
}
