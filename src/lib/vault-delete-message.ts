export interface VaultDeleteNotes {
  autopilotLocked?: boolean;
  autopilotMissing?: string[];
  autopilotWarning?: string;
  cleanupWarning?: string;
}

/** Produces the shared post-delete notes for the Vault UI and Stark. */
export function vaultDeleteNotes(outcome: VaultDeleteNotes): string {
  return [
    outcome.autopilotLocked
      ? `Autopilot is locked until you restore: ${outcome.autopilotMissing?.join(", ") || "the required Vault items"}.`
      : "",
    outcome.autopilotWarning ?? "",
    outcome.cleanupWarning ?? "",
  ]
    .filter(Boolean)
    .join(" ");
}
