/**
 * The three things Autopilot needs before it can be turned on.
 *
 * `evaluateAutopilotGate` in src/lib/grants-gov/scoring.ts reports these same
 * labels as its `missing` entries, so the Settings card, the readiness dialog
 * and the gate all describe one rule instead of three copies of it. The keys are
 * how each branch names its requirement, so reordering cannot swap them.
 */
export const AUTOPILOT_REQUIREMENTS = {
  projectName: "Project Name",
  photoId: "Photo ID",
  vaultDocument: "Vault document",
} as const;

/** The same rule as one sentence, for the Settings card and the gate dialog. */
export const AUTOPILOT_REQUIREMENTS_SENTENCE =
  "a project name, a Vault item tagged Photo ID, and at least one Vault document";
