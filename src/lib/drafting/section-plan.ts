import {
  clampCharacters,
  clampWords,
  documentSpecs,
  toCleanText,
  type DocumentType,
  type SectionSpec,
} from "@/lib/ai/proposal-policy";

/**
 * A document is drafted one section at a time so a run that dies partway can be
 * continued by another runtime, and so no single request has to hold a whole
 * proposal. The plan is computed once and frozen on the job; every runtime reads
 * it instead of re-deriving headings, which is what keeps two writers from
 * producing different structures.
 */
export type PlannedSection = SectionSpec & { idx: number };
export type SectionLimit = SectionSpec;

/** The manifest is the bank's memory: inputs frozen at start so a handoff inherits them. */
export type DraftManifest = {
  key: string;
  documentType: DocumentType;
  plan: PlannedSection[];
  /** The whole-document prompt exactly as the first writer built it. */
  system: string;
  prompt: string;
  createdAt: string;
};

export function planSections(type: DocumentType, requested?: SectionLimit[]): PlannedSection[] {
  const specs = requested?.length ? requested : documentSpecs[type].sections;
  return specs.map((section, idx) => ({
    idx,
    title: section.title,
    ...(section.maxWords === undefined ? {} : { maxWords: section.maxWords }),
    ...(section.maxCharacters === undefined ? {} : { maxCharacters: section.maxCharacters }),
    ...(section.maxPages === undefined ? {} : { maxPages: section.maxPages }),
  }));
}

/**
 * Stable identity for "this applicant drafting this document for this program".
 * A retry after a crash finds the job it already started instead of beginning a
 * second one, which is what makes a handoff actually save work.
 */
export function draftJobKey(input: {
  userId: string;
  type: DocumentType;
  grantId?: string | null | undefined;
  title: string;
}): string {
  return [input.userId, input.type, input.grantId || input.title].join("|").slice(0, 400);
}

function outline(plan: PlannedSection[]) {
  return plan.map((section) => `${section.idx + 1}. ${section.title}`).join("\n");
}

function limitsFor(section: PlannedSection) {
  const parts: string[] = [];
  if (section.maxWords !== undefined) parts.push(`at most ${section.maxWords} words`);
  if (section.maxPages !== undefined) parts.push(`at most ${section.maxPages} pages`);
  if (section.maxCharacters !== undefined)
    parts.push(`at most ${section.maxCharacters} characters, including spaces, in the body`);
  return parts.length ? ` Keep this section to ${parts.join(" and ")}.` : "";
}

/**
 * Ask for exactly one section. The full document prompt is still supplied so the
 * section keeps the same evidence, voice and funder rules as every other
 * section; only the writing target narrows.
 */
export function buildSectionRequest(
  manifest: Pick<DraftManifest, "system" | "prompt" | "plan">,
  section: PlannedSection,
  alreadyWritten: Array<{ title: string; body: string }> = [],
): { system: string; prompt: string } {
  const prior = alreadyWritten
    .map((item) => `## ${item.title}\n\n${item.body}`)
    .join("\n\n")
    .slice(-8000);
  const continuation = prior
    ? `\n\nALREADY WRITTEN BY THIS APPLICANT IN THIS DOCUMENT (same author, same voice):\n"""\n${prior}\n"""\nMatch its voice, person, tense and terminology exactly. Do not repeat or contradict it.`
    : "";
  return {
    system: manifest.system,
    prompt: `${manifest.prompt}

DOCUMENT OUTLINE (this is one document written in order):
${outline(manifest.plan)}

SECTION REQUEST
Write only section ${section.idx + 1} of ${manifest.plan.length}: "${section.title}".${limitsFor(section)}

Output exactly one heading line, then the body:
## ${section.title}
<body>

Do not write any other section, do not repeat the outline, and do not add a preamble, closing note or commentary.${continuation}`,
  };
}

function normalizeHeading(value: string): string {
  return value
    .toLowerCase()
    .replace(/^\s*\d+[.)]\s*/u, "")
    .replace(/[^a-z0-9]+/gu, " ")
    .trim();
}

/**
 * Models sometimes echo the heading, sometimes not, and sometimes number it.
 * Accept the body alone, but reject a heading that names a different section:
 * storing another section's prose under this heading would silently corrupt the
 * document, and the section is cheap to regenerate.
 */
export function parseSectionBody(
  text: string,
  section: PlannedSection,
  options: { rejectOverCharacterLimit?: boolean } = {},
): string {
  const trimmed = text.trim();
  const parts = trimmed.split(/^##\s+(.+)$/gm);
  const heading = parts.length >= 3 ? normalizeHeading(parts[1] ?? "") : "";
  if (heading) {
    const expected = normalizeHeading(section.title);
    const matches =
      heading === expected ||
      heading.includes(expected) ||
      expected.includes(heading) ||
      (expected.length >= 20 && heading.startsWith(expected.slice(0, 20)));
    if (!matches)
      throw new Error(
        `The AI wrote a different section ("${(parts[1] ?? "").trim()}") than the one requested. Nothing was saved from it.`,
      );
  }
  const body = parts.length >= 3 ? (parts[2] ?? "").trim() : trimmed;
  if (!body) throw new Error("The AI returned an empty section. Nothing was saved.");
  const clean = toCleanText(body);
  if (options.rejectOverCharacterLimit) assertSectionCharacterLimit(section, clean);
  let limited = section.maxWords ? clampWords(clean, section.maxWords) : clean;
  if (section.maxCharacters) limited = clampCharacters(limited, section.maxCharacters);
  return limited;
}

/** Match the HTML maxlength count, including spaces and UTF-16 surrogate pairs. */
export function assertSectionCharacterLimit(
  section: Pick<SectionSpec, "title" | "maxCharacters">,
  body: string,
) {
  if (section.maxCharacters !== undefined && body.length > section.maxCharacters)
    throw new Error(
      `The answer to "${section.title}" is ${body.length} characters. The funder allows ${section.maxCharacters}. Continue drafting to retry this section.`,
    );
}

/** Deterministic assembly: headings and order come from the plan, never from a model. */
export function assembleNarrative(sections: Array<{ title: string; body: string }>): string {
  return sections
    .map((section, i) => `## ${i + 1}. ${section.title}\n\n${section.body}`)
    .join("\n\n");
}
