/** A summary counts only when its Vault row names the same grant. */
export function summarySavedForGrant(
  documents: readonly { grantId?: string; slotKey?: string }[],
  grantId: string | null,
): boolean {
  if (!grantId) return false;
  return documents.some(
    (document) => document.grantId === grantId && document.slotKey?.startsWith("summary-") === true,
  );
}

export type ApplicationStepKey =
  "profile" | "grant" | "research" | "build" | "summary" | "submit" | "track";

export type ApplicationStepStatus = "done" | "current" | "next";

export type ApplicationStep = {
  key: ApplicationStepKey;
  /** The full instruction shown when this step is next. */
  label: string;
  /** The short name on the step chips. */
  shortLabel: string;
  description: string;
  status: ApplicationStepStatus;
};

const STEPS: Omit<ApplicationStep, "status">[] = [
  {
    key: "profile",
    label: "Tell us about your business",
    shortLabel: "Profile",
    description: "Add your business basics, location and funding goal.",
  },
  {
    key: "grant",
    label: "Choose a grant that fits",
    shortLabel: "Grant",
    description: "Check eligibility and fit. Choose the program you will apply to.",
  },
  {
    key: "research",
    label: "Research the funder's history",
    shortLabel: "Research",
    description:
      "Check Candid and the public records for past awards, priorities and any relationship before you write.",
  },
  {
    key: "build",
    label: "Build the application",
    shortLabel: "Build",
    description:
      "Read the notice, add proof to the Vault, build the budget and draft the narrative.",
  },
  {
    key: "summary",
    label: "Write the executive summary",
    shortLabel: "Summary",
    description: "Write one page last, from the finished budget and narrative.",
  },
  {
    key: "submit",
    label: "Run the final check and submit",
    shortLabel: "Submit",
    description:
      "Run the red-team audit, fix the gaps, then assemble the package for the funder's portal.",
  },
  {
    key: "track",
    label: "Track the result",
    shortLabel: "Track",
    description: "Record the submission, the deadline and the funder's decision.",
  },
];

/**
 * The one order the workspace asks people to follow. A step is current only
 * when every earlier step is done, so two steps can never ask for attention.
 */
export function buildApplicationPath(input: {
  hasProfile: boolean;
  hasGrant: boolean;
  hasResearch: boolean;
  hasApplication: boolean;
  hasSummary: boolean;
  hasSubmitted: boolean;
  hasOutcome: boolean;
}): ApplicationStep[] {
  const done = [
    input.hasProfile,
    input.hasGrant,
    input.hasResearch,
    input.hasApplication,
    input.hasSummary,
    input.hasSubmitted,
  ];
  const currentIndex = done.findIndex((value) => !value);
  const trackStatus: ApplicationStepStatus = input.hasOutcome
    ? "done"
    : currentIndex === -1
      ? "current"
      : "next";

  return STEPS.map((step, index) => {
    if (step.key === "track") return { ...step, status: trackStatus };
    if (currentIndex === -1) return { ...step, status: "done" };
    if (index < currentIndex) return { ...step, status: "done" };
    if (index === currentIndex) return { ...step, status: "current" };
    return { ...step, status: "next" };
  });
}
