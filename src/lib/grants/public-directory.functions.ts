import { createServerFn } from "@tanstack/react-start";
import {
  snapshotCheckedDate,
  snapshotDirectoryRows,
} from "@/lib/grants/public-directory-snapshot";
import type { PreviewProgram } from "@/lib/grants/preview-ranking";

/**
 * The public grant directory as it stands today.
 *
 * Rows come from the prebuilt `src/data/public-directory-snapshot.json`, which
 * GitHub Actions rebuilds daily from the checked directory, site_grants and
 * Grants.gov. This handler reads that static file and applies only a cheap
 * close-date expiry check; it never reads Supabase or runs crawler rules.
 */
export type PublicDirectory = {
  rows: PreviewProgram[];
  /** Newest date any source was checked, as YYYY-MM-DD. */
  checkedDate: string;
};

export const getPublicDirectory = createServerFn({ method: "GET" }).handler(
  async (): Promise<PublicDirectory> => {
    return {
      rows: snapshotDirectoryRows(),
      checkedDate: snapshotCheckedDate(),
    };
  },
);
