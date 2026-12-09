import { directoryPrograms } from "@/lib/grants/directory";
import type { UnifiedGrant } from "@/lib/grants";

/**
 * National prizes and foundation programmes, read from the one checked
 * directory. Closed rounds, loans and equity listings are not in the file.
 */
export const corporateRegistry: UnifiedGrant[] = directoryPrograms.filter(
  (program) => program.grantTier !== "State" && program.grantTier !== "Local",
);
