/**
 * A Phase II SBIR/STTR award follows Phase I work. A "Direct to Phase II"
 * topic is not an entry point for a pre-launch business; it is gated behind a
 * completed Phase I award or equivalent evidence.
 */
export function mentionsDirectToPhaseTwo(text: string | null | undefined): boolean {
  return /\bdirect[-\s]+to[-\s]+phase[-\s]?(?:ii|2)\b/iu.test(String(text ?? ""));
}

export function listingRequiresPriorFederalAward(input: {
  title?: string | null | undefined;
  summaryText?: string | null | undefined;
  requiresPriorFederalAward?: boolean | null | undefined;
}): boolean {
  if (input.requiresPriorFederalAward === true) return true;
  const title = String(input.title ?? "");
  const text = `${title} ${input.summaryText ?? ""}`;
  if (
    /(?:\bSBIR\b[\s/&-]*(?:and[\s/&-]*)?\bSTTR\b|\bSTTR\b[\s/&-]*(?:and[\s/&-]*)?\bSBIR\b)/iu.test(
      title,
    ) &&
    /\bmatch/iu.test(title)
  ) {
    return true;
  }
  if (mentionsDirectToPhaseTwo(text)) return true;
  // A plain Phase II title must also be an SBIR/STTR program and must not offer
  // Phase I too. Do not read Phase I from the summary: a Phase II notice often
  // says "you must have completed Phase I", which is the gate, not an offer.
  const titleHasPhaseTwo = /\bphase[-\s]?(?:ii|2)\b/iu.test(title);
  const titleHasPhaseOne = /\bphase[-\s]?(?:i|1)\b/iu.test(title);
  if (!titleHasPhaseTwo || titleHasPhaseOne) return false;
  return /\b(?:sbir|sttr)\b/iu.test(text);
}
