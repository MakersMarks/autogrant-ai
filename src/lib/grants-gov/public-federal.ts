import { createServerFn } from "@tanstack/react-start";
import { snapshotFederalRows } from "@/lib/grants/public-directory-snapshot";

/**
 * Public federal preview reader. The Worker returns the federal rows saved in
 * the daily public directory snapshot; it never calls Grants.gov on a page
 * request. The pure builder lives in `./federal-preview` and runs on CI.
 */
export const getLiveFederalPreview = createServerFn({ method: "GET" }).handler(async () => {
  return { rows: snapshotFederalRows() };
});
