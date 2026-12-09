import { directoryPrograms } from "@/lib/grants/directory";
import type { UnifiedGrant } from "@/lib/grants";

/** City and county programmes, read from the one checked directory. */
export const localRegistry: UnifiedGrant[] = directoryPrograms.filter(
  (program) => program.grantTier === "Local",
);
