import raw from "@/data/grant-directory.json";
import type { UnifiedGrant } from "@/lib/grants";
import { curatedPreviewRows, type PreviewProgram } from "@/lib/grants/preview-ranking";

/**
 * The one checked directory.
 *
 * Every programme the product shows to a founder comes from this file: the
 * public preview, the signed-in feed and the Copilot all read the same rows.
 * Each row carries the funder's own link, the date it was last read, a plain
 * line about who qualifies, and — where the money does not go to a single
 * business — a short note that says so.
 */
export type DirectoryProgram = UnifiedGrant & {
  /** The funder's own page, opened by the founder. */
  sourceUrl: string;
  /** ISO date this row was last read against the funder's page. */
  checkedOn: string;
  /** One plain sentence: who this money is for. */
  eligibilityLine: string;
  /** Present when the award is not for one business (arts body, college, city). */
  audienceNote?: string;
};

type DirectoryFile = {
  updatedAt: string;
  programs: DirectoryProgram[];
};

const file = raw as DirectoryFile;

export const directoryUpdatedAt: string = file.updatedAt;
export const directoryPrograms: DirectoryProgram[] = file.programs;

const byId = new Map(directoryPrograms.map((program) => [program.id, program]));

/**
 * Preview rows for the public directory: open or between-cycle programmes with
 * an amount, the same rule the feed applies. The checked link and the plain
 * eligibility line travel with each row so a visitor can see why it fits.
 */
export function directoryPreviewPrograms(
  today = new Date().toISOString().slice(0, 10),
): PreviewProgram[] {
  return curatedPreviewRows(directoryPrograms, today, {
    includeStateDirectories: true,
  }).map((row) => {
    const program = byId.get(row.id);
    return {
      ...row,
      source_url: program?.sourceUrl ?? null,
      checked_on: program?.checkedOn ?? null,
      eligibility_line: program?.eligibilityLine ?? null,
      audience_note: program?.audienceNote ?? null,
    };
  });
}
