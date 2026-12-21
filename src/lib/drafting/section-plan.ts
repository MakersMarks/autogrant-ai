import {
  clampCharacters,
  clampWords,
  documentSpecs,
  toCleanText,
  type DocumentType,
  type SectionCriterion,
} from "@/lib/ai/proposal-policy";
import { isScaffoldBody } from "@/lib/ai/standard-template";
import { findBracketPlaceholders } from "./draft-placeholders";

/**
 * A document is drafted one section at a time so a run that dies partway can be
 * continued by another runtime, and so no single request has to hold a whole
 * proposal. The plan is computed once and frozen on the job; every runtime reads
 * it instead of re-deriving headings, which is what keeps two writers from
 * producing different structures.
 */
export type PlannedSection = {
  idx: number;
  title: string;
  maxWords?: number;
  maxCharacters?: number;
  maxPages?: number;
  targetWords?: number;
  sharePercent?: number;
  matchedCriteria?: SectionCriterion[];
};

export type SectionLimit = {
  title: string;
  maxWords?: number;
  maxCharacters?: number;
  maxPages?: number;
  targetWords?: number;
  sharePercent?: number;
  matchedCriteria?: SectionCriterion[];
};

/** The model's answer is empty, mislabeled, placeholder-filled or a scaffold. */
export class SectionCompletionError extends Error {}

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
    ...(section.targetWords === undefined ? {} : { targetWords: section.targetWords }),
    ...(section.sharePercent === undefined ? {} : { sharePercent: section.sharePercent }),
    ...(section.matchedCriteria?.length
      ? { matchedCriteria: section.matchedCriteria.map((item) => ({ ...item })) }
      : {}),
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
  if (section.maxCharacters !== undefined)
    parts.push(`at most ${section.maxCharacters} characters`);
  if (section.maxPages !== undefined) parts.push(`at most ${section.maxPages} pages`);
  const cap = parts.length ? ` Keep this section to ${parts.join(" and ")}.` : "";
  const target =
    section.targetWords === undefined
      ? ""
      : ` Rubric-weighted word target: ${section.targetWords} words${
          section.sharePercent === undefined
            ? ""
            : ` (${section.sharePercent}% of the whole word budget)`
        }.`;
  const criteria = section.matchedCriteria?.length
    ? ` MATCHED RUBRIC CRITERIA FOR THIS SECTION (address every one within the word budget): ${section.matchedCriteria
        .map(
          (criterion) =>
            `${criterion.criterion}${
              criterion.weightPercent === undefined ? "" : ` (${criterion.weightPercent}%)`
            }`,
        )
        .join(", ")}.`
    : "";
  const budgetRule =
    section.maxWords !== undefined || section.targetWords !== undefined || criteria
      ? " Stay within the section word budget, never invent a missing fact, and never write a square-bracket placeholder."
      : "";
  return `${cap}${target}${criteria}${budgetRule}`;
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

/** One corrective retry after a section fails the completion checks. */
export function buildSectionRepairRequest(
  request: { system: string; prompt: string },
  reason: string,
): { system: string; prompt: string } {
  return {
    system: request.system,
    prompt: `${request.prompt}\n\nREWRITE REQUIRED: ${reason}\nWrite the same section again from the supplied facts only. Do not use square brackets or any placeholder. If a fact is missing, omit that claim. Do not add a note to the reader. Stay within the section word budget and address every matched rubric criterion listed for it.`,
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
export function parseSectionBody(text: string, section: PlannedSection): string {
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
      throw new SectionCompletionError(
        `The AI wrote a different section ("${(parts[1] ?? "").trim()}") than the one requested. Nothing was saved from it.`,
      );
  }
  const body = parts.length >= 3 ? (parts[2] ?? "").trim() : trimmed;
  if (!body)
    throw new SectionCompletionError("The AI returned an empty section. Nothing was saved.");
  const brackets = findBracketPlaceholders(body);
  if (brackets.length)
    throw new SectionCompletionError(
      `The AI wrote a bracketed placeholder (${brackets[0]}) instead of a real fact. Nothing was saved. Answer the missing fact in Stark's interview, then generate this section again.`,
    );
  if (isScaffoldBody(body))
    throw new SectionCompletionError(
      "The AI returned template prompt text instead of an answer. Nothing was saved. Add the missing fact and try again.",
    );
  const clean = toCleanText(body);
  const wordCaps = [section.maxWords, section.targetWords].filter(
    (value): value is number => value !== undefined && value > 0,
  );
  let limited = wordCaps.length ? clampWords(clean, Math.min(...wordCaps)) : clean;
  if (section.maxCharacters) limited = clampCharacters(limited, section.maxCharacters);
  return limited;
}

/** Deterministic assembly: headings and order come from the plan, never from a model. */
export function assembleNarrative(sections: Array<{ title: string; body: string }>): string {
  return sections
    .map((section, i) => `## ${i + 1}. ${section.title}\n\n${section.body}`)
    .join("\n\n");
}
