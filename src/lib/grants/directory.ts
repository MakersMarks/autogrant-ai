import raw from "@/data/grant-directory.json";
import type { UnifiedGrant } from "@/lib/grants";
import { curatedPreviewRows, type PreviewProgram } from "@/lib/grants/preview-ranking";
import { regionFromScope } from "@/lib/grants/preview-fit";
import { grantNeeds } from "@/lib/grants/grant-needs";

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
  reviewReason?: string;
  /** ISO date this row was last read against the funder's page. */
  checkedOn: string;
  /** One plain sentence: who this money is for. */
  eligibilityLine: string;
  /** Present when the award is not for one business (arts body, college, city). */
  audienceNote?: string;
  /** The funder's own applicant types. */
  eligibleEntityTypes?: string[];
  /** Women-owned, veteran-owned and similar set-asides. */
  demographicSetAsides?: string[];
  /** "all" when every set-aside is required, "any" for a union. */
  demographicMatch?: "all" | "any";
  /** True when the funder requires the owner to put money in. */
  costSharingRequired?: boolean;
  /** Documents the funder names, in the funder's words. */
  prerequisites?: string[];
  /** The page where the application is filed. */
  directApplyUrl?: string;
  /** True when the funder's own page says it opens on this day each year. */
  openRecursAnnually?: boolean;
  forecastOpening?: boolean;
};

type DirectoryFile = {
  updatedAt: string;
  programs: DirectoryProgram[];
};

const file = raw as DirectoryFile;

export const directoryUpdatedAt: string = file.updatedAt;
// Preserve the original window for calendar and subsequent review. An owner
// can clear a hold after verifying the current intake with the funder.
export const directoryPrograms: DirectoryProgram[] = file.programs.map((program) =>
  program.reviewReason
    ? {
        ...program,
        directoryOnly: true,
        status: "unknown",
        isRolling: false,
        deadline: "Under review. " + program.reviewReason,
      }
    : program,
);
/** How many checked programs the file holds, so the preview can say "21 of 113". */
export const directoryProgramCount: number = file.programs.length;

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
    const needs = program ? grantNeeds(program) : null;
    return {
      ...row,
      source_url: program?.sourceUrl ?? null,
      checked_on: program?.checkedOn ?? null,
      eligibility_line: program?.eligibilityLine ?? null,
      audience_note: program?.audienceNote ?? null,
      region: regionFromScope(
        program?.geographicScope?.level,
        program?.geographicScope?.allowedStates,
      ),
      eligible_entity_types: program?.eligibleEntityTypes ?? [],
      set_asides: program?.demographicSetAsides ?? [],
      demographic_match: program?.demographicMatch ?? row.demographic_match ?? "any",
      match_required: program?.costSharingRequired ?? null,
      // Name only the files this record actually asks the founder to upload.
      documents: needs
        ? needs.documents
            .filter((document) => document.kind === "upload")
            .map((document) => document.name)
        : [],
      ...(needs ? { ein_status: needs.ein.status } : {}),
      ...(needs && needs.info.length ? { info_needs: needs.info.map((item) => item.label) } : {}),
      ...(program?.reviewReason ? { review_reason: program.reviewReason } : {}),
      apply_url: program?.reviewReason ? null : (program?.directApplyUrl ?? null),
    };
  });
}
