import { directoryPrograms } from "@/lib/grants/directory";
import type { UnifiedGrant } from "@/lib/grants";

/**
 * State programmes, read from the one checked directory (`src/data/grant-directory.json`).
 * The data lives there, not here, so the preview and the feed cannot drift apart.
 */
export const stateRegistry: UnifiedGrant[] = directoryPrograms.filter(
  (program) => program.grantTier === "State",
);
