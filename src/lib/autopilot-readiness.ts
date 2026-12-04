/**
 * The three things Autopilot needs before it can be turned on.
 *
 * `evaluateAutopilotGate` in src/lib/grants-gov/scoring.ts produces exactly
 * these labels as its `missing` entries, so the Settings card, the readiness
 * dialog and the gate all describe one rule instead of three copies of it.
 */
export const AUTOPILOT_REQUIREMENTS = ["Project Name", "Photo ID", "Vault document"] as const;

/** The same rule as one sentence, for the Settings card and the gate dialog. */
export const AUTOPILOT_REQUIREMENTS_SENTENCE =
  "a project name, a Vault item tagged Photo ID, and at least one Vault document";
