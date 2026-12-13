import { documentSpecs, type DocumentType } from "./proposal-policy";

/**
 * Offline scaffolding for a proposal document.
 *
 * Drafting runs one section at a time against a model, and a free model quota
 * or a provider outage can stop it after section one. This keeps the package
 * finishable without the model: every required section arrives with a short,
 * honest prompt the applicant answers themselves. Nothing here invents a fact
 * about the business — the scaffold says what to write, never what is true.
 */
export type TemplateSection = { title: string; body: string };

/** The first sentence of every scaffold section, and the marker the export
 * lock reads. A package that still holds it is not the founder's work. */
export const SCAFFOLD_OPENING =
  "Scaffold: replace this paragraph with your own answer before filing.";

/** The bracket that keeps a scaffold section locked, even after its first
 * sentence is deleted. The export lock already refuses any bracketed text. */
export const SCAFFOLD_MARKER = "[Insert your answer here]";

/**
 * Every phrase a scaffold paragraph is built from. A section is still a prompt
 * while any one of them remains, so deleting the opening line and the bracket
 * does not make the rest of the template the founder's answer.
 */
const SCAFFOLD_SIGNATURES = [
  SCAFFOLD_OPENING.toLowerCase(),
  SCAFFOLD_MARKER.toLowerCase(),
  "keep it to what",
  "answer this section in your own words",
  "delete this first sentence once your own words are in place.",
];

/** True while a section still holds the template prompt instead of an answer. */
export function isScaffoldBody(body: string): boolean {
  const lower = body.toLowerCase();
  return SCAFFOLD_SIGNATURES.some((signature) => lower.includes(signature));
}

const PROMPTS: ReadonlyArray<readonly [RegExp, string]> = [
  [
    /\b(?:need|problem|challenge|gap|demand)\b/iu,
    "Describe the problem this money solves, with the figures you can document: who is affected, how many, and what it costs them. Then name the specific activity this grant would pay for and the change it makes in the next twelve months.",
  ],
  [
    /\b(?:summary|abstract|overview)\b/iu,
    "In one or two paragraphs: what the business does, who it serves, the amount requested, the work the money pays for, and the result the funder should expect. Lead with the result, not the history.",
  ],
  [
    /\b(?:design|approach|scope|method|activities|work plan)\b/iu,
    "List the three to five things you will actually do with the money, in order, and say who does each one. For each, add the month it starts and the evidence that it is done.",
  ],
  [
    /\b(?:objective|outcome|goal|result|impact|benefit)\b/iu,
    "State each objective as one sentence with a number and a date, for example: serve 40 more customers a week by June. Give the baseline you are starting from and how you will count the change.",
  ],
  [
    /\b(?:evaluation|measure|metric|track)\b/iu,
    "Say what you will count, how often, and where the record lives: sales, jobs, customers served, units produced. Keep it to measures a small business already keeps anyway.",
  ],
  [
    /\b(?:capacity|organization|team|personnel|qualification|experience)\b/iu,
    "Name the people who will do the work and what each has done before that qualifies them. Add the years in business, the licences or certifications held, and the records you keep.",
  ],
  [
    /\b(?:sustain|future|long[- ]term|after the grant)\b/iu,
    "Explain how the activity keeps going after this money is spent: the revenue it generates, the customers it keeps, or the next funder you will approach. Be concrete about the first twelve months.",
  ],
  [
    /\b(?:budget|cost|expense|price)\b/iu,
    "List each cost with its amount and what it buys, and show how the total matches the amount requested. Note any match, in-kind contribution or other funding source.",
  ],
  [
    /\b(?:timeline|milestone|schedule|calendar)\b/iu,
    "Give the start date, the milestones, and the finish date, with one line per milestone. Keep the dates inside the funder's stated period of performance if the notice names one.",
  ],
  [
    /\b(?:risk|contingency)\b/iu,
    "Name the two or three things most likely to go wrong and what you will do if each happens. Keep it specific to this activity rather than generic business risk.",
  ],
  [
    /\b(?:community|audience|outreach|dissemination|beneficiar)\b/iu,
    "Say which community or customers this serves, how you reach them today, and what changes for them. Include the neighbourhood, town or county by name.",
  ],
  [
    /\b(?:disclos|ai use|assistance)\b/iu,
    "State plainly which tools helped prepare this application and what a person checked afterwards. Only claim a disclosure the funder actually asks for.",
  ],
  [
    /\b(?:support|commitment|letter)\b/iu,
    "Write the sentence the partner needs to sign: who they are, what they commit, and for how long. Leave the signature and date to them.",
  ],
  [
    /\b(?:facilities|equipment|resources|space)\b/iu,
    "Describe the space, equipment and access the work depends on, and confirm you already have it or say how this grant buys it.",
  ],
  [
    /\b(?:data|privacy|security)\b/iu,
    "Say what data the work touches, where it is stored, who can see it, and how long you keep it.",
  ],
];

function promptFor(title: string): string {
  return (
    PROMPTS.find(([pattern]) => pattern.test(title))?.[1] ??
    "Answer this section in your own words: what you will do, who does it, what it costs, and the result the funder should expect. Use figures you can document and name the town or county where the work happens."
  );
}

/**
 * One scaffold paragraph per section the package needs. Headings come from the
 * notice when it has been read, and from the document template otherwise.
 */
export function standardTemplate(input: {
  type: DocumentType;
  headings?: readonly string[];
  grantTitle?: string;
  funder?: string;
}): TemplateSection[] {
  const spec = documentSpecs[input.type];
  const headings =
    input.headings && input.headings.length > 0
      ? [...input.headings]
      : spec.sections.map((section) => section.title);
  const program = (input.grantTitle ?? "this program").replace(/\s+/gu, " ").slice(0, 90);
  const funder = (input.funder ?? "the funder").replace(/\s+/gu, " ").slice(0, 60);
  return headings.map((title) => ({
    title,
    body: [
      SCAFFOLD_OPENING,
      promptFor(title),
      `Keep it to what ${funder} asks for under ${program}, and delete this first sentence once your own words are in place.`,
      // A bracket at the end survives a founder who deletes only the opening
      // line, so the export lock still sees that this section is unanswered.
      SCAFFOLD_MARKER,
    ].join(" "),
  }));
}
