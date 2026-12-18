/**
 * The next-step line on the studio documents view.
 *
 * Each line says what to do now, why it matters and what the founder gets.
 * Sentences stay short and at a ninth-grade reading level, so a founder can
 * act on the first read. The studio renders these lines and tests them with
 * the same plain-language measure as the rest of the site.
 */

export type StudioNextStep = {
  title: string;
  body: string;
  action: string;
  actionDisabled: boolean;
};

export function studioNextStep(input: {
  parsedBOM: boolean;
  parseBusy: boolean;
  readChecked: boolean;
  parseError: boolean;
  canReadNotice: boolean;
  pendingRequired: readonly string[];
  requiredCount: number;
  draftedCount: number;
}): StudioNextStep {
  if (!input.parsedBOM) {
    if (input.parseBusy || !input.readChecked) {
      return {
        title: "Next step: read the official notice",
        body: "AutoGrant is reading the notice now. It will pull out this funder's own questions, limits and scoring criteria.",
        action: "Reading the notice…",
        actionDisabled: true,
      };
    }
    if (input.parseError) {
      return {
        title: "Next step: check the notice link",
        body: "AutoGrant could not read the official notice. Open Grant Requirements to check the link. You can paste the notice text or upload its file.",
        action: "Open Grant Requirements",
        actionDisabled: false,
      };
    }
    if (input.canReadNotice) {
      return {
        title: "Next step: read the official notice",
        body: "The notice holds this funder's own questions, limits and scoring criteria. AutoGrant will use them to plan your draft.",
        action: "Read the official notice",
        actionDisabled: false,
      };
    }
    return {
      title: "Next step: add the official notice",
      body: "Paste the notice link or its text. Then AutoGrant can see what this funder asks for and what it scores.",
      action: "Add the notice link",
      actionDisabled: false,
    };
  }

  if (input.pendingRequired.length > 0) {
    const names = input.pendingRequired.slice(0, 3).join(", ");
    const more =
      input.pendingRequired.length > 3 ? ` and ${input.pendingRequired.length - 3} more` : "";
    return {
      title:
        input.pendingRequired.length === 1
          ? `Next step: draft ${input.pendingRequired[0]}`
          : `Next step: draft ${input.pendingRequired.length} required documents`,
      body: `Left to draft: ${names}${more}. AutoGrant uses your saved facts and Vault files. A missing fact shows as a bracket for you to fill.`,
      action: `Draft all required (${input.pendingRequired.length} left)`,
      actionDisabled: false,
    };
  }

  return {
    title: "Next step: check your drafts, then export",
    body: `${input.draftedCount} of ${input.requiredCount} required documents have a draft. Read each draft. Fill every blank in brackets. Then export the package and submit it on the funder's own site.`,
    action: "Export Application Package (.zip)",
    actionDisabled: false,
  };
}
