import type { GrantRequirementBOM } from "./rfp-parser";
import { scoreAgainstFunderRubric, type FunderRubricScore } from "@/lib/drafting/rubric-score";
import { ungroundedFigures } from "@/lib/drafting/figure-grounding";
import { genericParagraphs, genericParagraphSummary } from "@/lib/drafting/specific-detail";
import { longSentences, repeatedParagraphOpeners } from "@/lib/drafting/humanization";

export const redTeamRubricWeights = {
  structure: 25,
  evidence: 25,
  writing: 20,
  budgetCeiling: 15,
  matchConsistency: 15,
} as const;

export type RedTeamModuleId = keyof typeof redTeamRubricWeights;

export const fiveCLabels = {
  compliance: "Compliance",
  completeness: "Completeness",
  coherence: "Coherence",
  consistency: "Consistency",
  correctness: "Correctness",
} as const;

export type FiveCId = keyof typeof fiveCLabels;
export type FiveCStatus = "pass" | "review" | "fail";

export interface FiveCResult {
  id: FiveCId;
  label: (typeof fiveCLabels)[FiveCId];
  status: FiveCStatus;
  findings: RedTeamFinding[];
}

export interface RedTeamBudget {
  /** Amount requested from the grant, not the overall project budget. */
  requestedAmount?: number;
  /** Award ceiling for this grant. */
  ceiling?: number;
  matchRequired?: boolean;
  /** Fraction of the requested amount, between 0 and 1. */
  matchRate?: number;
  /** Explicit required match amount; takes precedence over matchRate. */
  requiredMatchAmount?: number;
  /** Match funds documented or committed in the proposal. */
  committedMatchAmount?: number;
  lineItems?: readonly {
    label: string;
    amount: number;
    purpose?: string;
    milestone?: string;
  }[];
}

export interface RedTeamInput {
  proposalText: string;
  bom: GrantRequirementBOM;
  /** Evidence IDs known to be available in the applicant's Vault. */
  availableEvidenceIds?: readonly string[];
  budget?: RedTeamBudget;
  /**
   * The facts the writer was given: intake values, budget lines, Vault text and
   * the notice's own wording. When supplied, every number in the draft is
   * checked against them.
   */
  sourceFacts?: readonly string[];
}

export interface RedTeamFinding {
  code: string;
  message: string;
}

export interface RedTeamModuleResult {
  id: RedTeamModuleId;
  weight: (typeof redTeamRubricWeights)[RedTeamModuleId];
  /** Weighted points earned, from 0 to `weight`. */
  score: number;
  findings: RedTeamFinding[];
}

export interface RedTeamResult {
  score: number;
  maxScore: 100;
  assessment: "deterministic heuristic; semantic coverage is approximate";
  modules: RedTeamModuleResult[];
  /** The same findings grouped as the 5 Cs rapid reviewer checklist. */
  fiveCs: FiveCResult[];
  /** One score per published criterion, with the section that answers it. */
  funderRubric: FunderRubricScore | null;
}

export const redTeamBannedTerms = [
  "delve",
  "testament",
  "landscape",
  "tapestry",
  "in today's fast-paced",
  "ever-evolving landscape",
  "beacon of hope",
  "synergy",
  "synergistic",
  "game-changer",
  "unlock the potential",
  "navigate the complexities",
  "it is important to note",
  "in conclusion",
  "empower",
  "foster",
  "leverage",
  "holistic",
  "pivotal",
  "crucial",
  "furthermore",
] as const;

/**
 * Real names that contain a banned word. "Foster care" is a service, not the
 * inflated verb the list means, so a true phrase is never reported as filler.
 */
export const redTeamAllowedPhrases = [
  "foster care",
  "foster family",
  "foster families",
  "foster youth",
  "foster child",
  "foster children",
  "foster parent",
  "foster parents",
  "foster home",
  "foster homes",
] as const;

type ParsedSection = { heading: string; body: string };

function normalizeHeading(value: string) {
  return value
    .replace(/^\s*\d+(?:\.\d+)*[.)]?\s*/u, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function countWords(text: string) {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/u).length : 0;
}

function parseSections(text: string): ParsedSection[] {
  const matches = [...text.matchAll(/^(#{1,6})\s+(.+)\s*$/gmu)];
  return matches.map((match, index) => {
    const heading = match[2]?.trim() ?? "";
    const start = (match.index ?? 0) + match[0].length;
    const end = matches[index + 1]?.index ?? text.length;
    return { heading, body: text.slice(start, end).trim() };
  });
}

function earnedPoints(weight: number, rate: number) {
  return Math.round(weight * Math.max(0, Math.min(1, rate)));
}

function makeModule(
  id: RedTeamModuleId,
  rate: number,
  findings: RedTeamFinding[],
): RedTeamModuleResult {
  const weight = redTeamRubricWeights[id];
  return { id, weight, score: earnedPoints(weight, rate), findings };
}

function evaluateStructure(text: string, bom: GrantRequirementBOM) {
  const sections = parseSections(text);
  const findings: RedTeamFinding[] = [];
  const requiredHeadings = [
    ...new Set(bom.aiDraftableDocuments.flatMap((document) => document.requiredHeadings)),
  ];
  const normalizedSections = sections.map((section) => ({
    ...section,
    normalizedHeading: normalizeHeading(section.heading),
  }));
  const headingMatches = requiredHeadings.map((heading) => {
    const normalized = normalizeHeading(heading);
    return normalizedSections.find(
      (section) =>
        section.normalizedHeading === normalized ||
        section.normalizedHeading.includes(normalized) ||
        normalized.includes(section.normalizedHeading),
    );
  });

  const headingsRate = requiredHeadings.length
    ? headingMatches.filter(Boolean).length / requiredHeadings.length
    : 1;
  if (requiredHeadings.length) {
    const missingHeadings = requiredHeadings.filter((_, index) => !headingMatches[index]);
    if (missingHeadings.length) {
      findings.push({
        code: "missing_headings",
        message: `Missing required heading${missingHeadings.length === 1 ? "" : "s"}: ${missingHeadings.join("; ")}.`,
      });
    } else {
      findings.push({ code: "headings_present", message: "All required headings were found." });
    }
  } else {
    findings.push({
      code: "headings_unspecified",
      message: "The BOM does not specify required headings.",
    });
  }

  let limitChecks = 0;
  let limitPasses = 0;
  const totalLimit = bom.formatting.wordCountLimit;
  if (typeof totalLimit === "number" && totalLimit >= 0) {
    limitChecks += 1;
    const prose = text.replace(/^#{1,6}\s+.*$/gmu, "");
    if (countWords(prose) <= totalLimit) limitPasses += 1;
    else
      findings.push({
        code: "total_word_limit_exceeded",
        message: `Proposal has ${countWords(prose)} words; the BOM limit is ${totalLimit}.`,
      });
  }

  for (const document of bom.aiDraftableDocuments) {
    for (const [heading, limit] of Object.entries(document.wordLimitsPerSection ?? {})) {
      if (!Number.isFinite(limit) || limit < 0) continue;
      limitChecks += 1;
      const normalized = normalizeHeading(heading);
      const section = normalizedSections.find(
        (candidate) =>
          candidate.normalizedHeading === normalized ||
          candidate.normalizedHeading.includes(normalized) ||
          normalized.includes(candidate.normalizedHeading),
      );
      if (!section) {
        findings.push({
          code: "section_word_limit_unverifiable",
          message: `Cannot verify the ${heading} word limit because its section is missing.`,
        });
      } else if (countWords(section.body) <= limit) {
        limitPasses += 1;
      } else {
        findings.push({
          code: "section_word_limit_exceeded",
          message: `${heading} has ${countWords(section.body)} words; the BOM limit is ${limit}.`,
        });
      }
    }
  }

  const promptItems = bom.extractedPrompts ?? [];
  for (const prompt of promptItems) {
    if (prompt.maxWords === undefined && prompt.maxCharacters === undefined) continue;
    const normalizedQuestion = normalizeHeading(prompt.question);
    const section = normalizedSections.find(
      (candidate) =>
        candidate.normalizedHeading === normalizedQuestion ||
        candidate.normalizedHeading.includes(normalizedQuestion) ||
        normalizedQuestion.includes(candidate.normalizedHeading),
    );
    if (!section) {
      if (prompt.maxWords !== undefined) {
        limitChecks += 1;
        findings.push({
          code: "prompt_word_limit_unverifiable",
          message: `Cannot verify the ${prompt.maxWords}-word limit because no matching section was found for: ${prompt.question}`,
        });
      }
      if (prompt.maxCharacters !== undefined) {
        limitChecks += 1;
        findings.push({
          code: "prompt_character_limit_unverifiable",
          message: `Cannot verify the ${prompt.maxCharacters}-character limit because no matching section was found for: ${prompt.question}`,
        });
      }
      continue;
    }
    if (prompt.maxWords !== undefined) {
      limitChecks += 1;
      const words = countWords(section.body);
      if (words <= prompt.maxWords) limitPasses += 1;
      else {
        findings.push({
          code: "prompt_word_limit_exceeded",
          message: `${prompt.question} has ${words} words; the verified limit is ${prompt.maxWords}.`,
        });
      }
    }
    if (prompt.maxCharacters !== undefined) {
      limitChecks += 1;
      const characters = section.body.length;
      if (characters <= prompt.maxCharacters) limitPasses += 1;
      else {
        findings.push({
          code: "prompt_character_limit_exceeded",
          message: `${prompt.question} has ${characters} characters; the verified limit is ${prompt.maxCharacters}.`,
        });
      }
    }
  }
  const limitRate = limitChecks ? limitPasses / limitChecks : 1;
  if (!limitChecks) {
    findings.push({
      code: "word_limits_unspecified",
      message: "The BOM does not specify proposal or prompt word/character limits.",
    });
  } else if (limitPasses === limitChecks) {
    findings.push({
      code: "word_limits_met",
      message: "All configured proposal and prompt word/character limits were met.",
    });
  }
  const criteriaItems = bom.rubricCriteria ?? [];
  const requiredItems = [
    ...promptItems.map((item) => ({ kind: "prompt", text: item.question })),
    ...criteriaItems.map((item) => ({ kind: "criterion", text: item.criterion })),
  ];
  let checklistRate = 1;
  if (requiredItems.length) {
    const normalizedProposal = normalizeHeading(text);
    const isCovered = (target: string) => {
      const normalizedTarget = normalizeHeading(target);
      if (normalizedTarget && normalizedProposal.includes(normalizedTarget)) return true;
      const terms = [
        ...new Set(
          normalizedTarget
            .split(/\s+/u)
            .filter(
              (term) =>
                term.length > 3 &&
                ![
                  "what",
                  "when",
                  "where",
                  "which",
                  "your",
                  "this",
                  "that",
                  "with",
                  "from",
                  "have",
                  "will",
                  "does",
                ].includes(term),
            ),
        ),
      ];
      if (!terms.length) return false;
      const matchingTerms = terms.filter((term) => normalizedProposal.includes(term));
      return matchingTerms.length >= Math.max(2, Math.ceil(terms.length * 0.6));
    };
    const covered = requiredItems.filter(({ text: target }) => isCovered(target)).length;
    checklistRate = covered / requiredItems.length;
    const missingPrompts = promptItems.filter((item) => !isCovered(item.question));
    const missingCriteria = criteriaItems.filter((item) => !isCovered(item.criterion));
    if (checklistRate < 1) {
      findings.push({
        code: "funder_prompt_or_criterion_coverage_approximate",
        message:
          "One or more extracted funder prompts or scoring criteria may not be addressed. Coverage is a keyword heuristic, not a semantic or official review.",
      });
    } else {
      findings.push({
        code: "funder_prompt_or_criterion_keywords_found",
        message:
          "Keyword checks found text associated with every extracted funder prompt and criterion; this does not prove a complete answer.",
      });
    }
    if (missingPrompts.length) {
      findings.push({
        code: "funder_prompts_unverified",
        message: `Review these exact extracted prompts against the draft: ${missingPrompts.map((item) => item.question).join("; ")}.`,
      });
    }
    if (missingCriteria.length) {
      findings.push({
        code: "funder_criteria_unverified",
        message: `Review these exact extracted scoring criteria against the draft: ${missingCriteria.map((item) => item.criterion).join("; ")}.`,
      });
    }
  } else {
    findings.push({
      code: "funder_specific_rubric_unavailable",
      message:
        "No verified funder-specific prompts or scoring criteria were provided; this is a general structure review only.",
    });
  }
  const baseRate = headingsRate * 0.6 + limitRate * 0.4;
  return {
    rate: requiredItems.length ? baseRate * 0.6 + checklistRate * 0.4 : baseRate,
    findings,
  };
}

function evaluateEvidence(input: RedTeamInput) {
  const mandatory = input.bom.userRequiredEvidence.filter((evidence) => evidence.isMandatory);
  const available = new Set(input.availableEvidenceIds ?? []);
  const missing = mandatory.filter(
    (evidence) => !available.has(evidence.evidenceId) && !available.has(evidence.autoMatchVaultTag),
  );
  const findings: RedTeamFinding[] = mandatory.length
    ? missing.length
      ? [
          {
            code: "required_evidence_missing",
            message: `Unavailable mandatory evidence: ${missing.map((item) => item.name).join("; ")}.`,
          },
        ]
      : [{ code: "required_evidence_available", message: "All mandatory evidence is available." }]
    : [
        {
          code: "no_mandatory_evidence",
          message: "The BOM has no mandatory evidence requirements.",
        },
      ];
  // Every figure in the draft must trace to a supplied fact. This is reported,
  // not scored: a reviewer checks the number, and the founder needs the list.
  if (input.sourceFacts && input.sourceFacts.length > 0) {
    const ungrounded = ungroundedFigures(input.proposalText, input.sourceFacts);
    findings.push(
      ungrounded.length
        ? {
            code: "figures_not_in_supplied_facts",
            message: `These numbers do not appear in your intake, budget or Vault files: ${ungrounded
              .map((item) => `${item.figure} ("${item.context}")`)
              .join("; ")}. Replace each one with a real figure or a placeholder.`,
          }
        : {
            code: "figures_grounded",
            message: "Every checked number in the draft appears in the supplied facts.",
          },
    );
  } else {
    findings.push({
      code: "figures_not_checked",
      message: "No source facts were supplied, so figures were not checked.",
    });
  }
  return {
    rate: mandatory.length ? (mandatory.length - missing.length) / mandatory.length : 1,
    findings,
  };
}

function evaluateWriting(text: string) {
  const findings: RedTeamFinding[] = [];
  if (!text.trim()) {
    return {
      rate: 0,
      findings: [{ code: "empty_proposal", message: "Proposal text is empty." }],
    };
  }

  const lower = text.toLowerCase();
  const scannable = redTeamAllowedPhrases.reduce(
    (value, phrase) => value.split(phrase).join(" "),
    lower,
  );
  const bannedMatches = redTeamBannedTerms.filter((term) => scannable.includes(term));
  const bannedRate = Math.max(0, 1 - bannedMatches.length / 3);
  findings.push(
    bannedMatches.length
      ? { code: "banned_terms_found", message: `Banned terms found: ${bannedMatches.join("; ")}.` }
      : { code: "no_banned_terms", message: "No configured banned terms were found." },
  );

  const sentences = text
    .split(/[.!?]+(?:\s|$)/u)
    .map((sentence) => sentence.trim().toLowerCase())
    .filter(Boolean);
  const uniqueSentences = new Set(sentences);
  const sentenceDuplicateRate = sentences.length
    ? (sentences.length - uniqueSentences.size) / sentences.length
    : 0;
  const paragraphs = text
    .split(/\n\s*\n/u)
    .map((paragraph) => countWords(paragraph.replace(/^#{1,6}\s+.*$/gmu, "")))
    .filter((count) => count > 0);
  const lengthDuplicateRate =
    paragraphs.length >= 3 ? 1 - new Set(paragraphs).size / paragraphs.length : 0;
  const repetitionRate = Math.max(sentenceDuplicateRate, lengthDuplicateRate);
  const repetitionScore = 1 - repetitionRate;
  findings.push(
    repetitionRate > 0
      ? {
          code: "repetitive_lengths_or_sentences",
          message: "Repeated sentence text or identical paragraph lengths were detected.",
        }
      : {
          code: "varied_lengths",
          message: "No repeated sentence text or identical paragraph lengths were detected.",
        },
  );

  const lines = text
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean);
  const bulletLines = lines.filter((line) => /^(?:[-*+]|\d+[.)])\s+/u.test(line)).length;
  const bulletRate = lines.length ? bulletLines / lines.length : 0;
  const bulletScore = Math.max(0, Math.min(1, 1 - Math.max(0, bulletRate - 0.2) / 0.6));
  findings.push(
    bulletRate > 0.2
      ? {
          code: "bullet_heavy",
          message: `${bulletLines} of ${lines.length} non-empty lines are bullets or numbered list items.`,
        }
      : {
          code: "bullets_within_threshold",
          message: "Bullet use is within the heuristic 20% threshold.",
        },
  );

  const generic = genericParagraphs(text);
  findings.push(
    generic.length
      ? { code: "paragraphs_without_detail", message: genericParagraphSummary(generic) }
      : {
          code: "paragraphs_specific",
          message:
            "No long paragraph was flagged: each one carries a number, a named detail, or a measurement plan.",
        },
  );

  const openerRuns = repeatedParagraphOpeners(text);
  const firstRun = openerRuns[0];
  findings.push(
    firstRun
      ? {
          code: "repeated_paragraph_openers",
          message: `${firstRun.paragraphs} paragraphs in a row start with "${firstRun.opener}". Open each paragraph in a different way.`,
        }
      : {
          code: "varied_openers",
          message: "Consecutive paragraphs start in different ways.",
        },
  );

  const long = longSentences(text);
  const longestWords = long.reduce((longest, sentence) => {
    const count = sentence.split(/\s+/u).filter((word) => /[A-Za-z0-9]/u.test(word)).length;
    return Math.max(longest, count);
  }, 0);
  findings.push(
    long.length
      ? {
          code: "long_sentences",
          message: `${long.length} ${long.length === 1 ? "sentence is" : "sentences are"} longer than 35 words (longest: ${longestWords}). Split each one into shorter sentences.`,
        }
      : {
          code: "sentences_readable",
          message: "Every sentence is 35 words or shorter.",
        },
  );

  return {
    rate: (bannedRate + repetitionScore + bulletScore) / 3,
    findings,
  };
}

function evaluateBudget(proposalText: string, budget: RedTeamBudget | undefined) {
  const checks: boolean[] = [];
  const findings: RedTeamFinding[] = [];
  if (budget?.ceiling === undefined) {
    findings.push({
      code: "ceiling_unspecified",
      message: "No grant award ceiling was supplied for comparison.",
    });
  } else if (budget.requestedAmount === undefined) {
    checks.push(false);
    findings.push({
      code: "requested_amount_missing",
      message: "A grant ceiling is known, but the requested amount is missing.",
    });
  } else if (budget.requestedAmount <= budget.ceiling) {
    checks.push(true);
    findings.push({
      code: "within_ceiling",
      message: "The requested grant amount does not exceed the ceiling.",
    });
  } else {
    checks.push(false);
    findings.push({
      code: "ceiling_exceeded",
      message: `Requested amount ${budget.requestedAmount} exceeds the grant ceiling ${budget.ceiling}.`,
    });
  }

  const currencyAmounts = [...proposalText.matchAll(/(?:\$|USD\s*)(\d[\d,]*(?:\.\d{1,2})?)/giu)]
    .map((match) => Number(match[1]?.replace(/,/gu, "")))
    .filter(Number.isFinite);
  for (const [label, amount] of [
    ["grant request", budget?.requestedAmount],
    ["required match", budget?.requiredMatchAmount],
  ] as const) {
    if (amount === undefined || amount === 0) continue;
    const amountIsMentioned = currencyAmounts.some((candidate) => candidate === amount);
    checks.push(amountIsMentioned);
    findings.push({
      code: amountIsMentioned
        ? "budget_total_narrative_aligned"
        : "budget_total_narrative_mismatch",
      message: amountIsMentioned
        ? `The ${label} amount appears in the proposal text.`
        : `The ${label} amount ${amount} does not appear as a matching currency amount in the proposal text.`,
    });
  }
  for (const item of budget?.lineItems ?? []) {
    const amountIsMentioned = currencyAmounts.some((amount) => amount === item.amount);
    const narrative = normalizeHeading(proposalText);
    const normalizedLabel = normalizeHeading(item.label);
    const labelIsMentioned = normalizedLabel.length > 3 && narrative.includes(normalizedLabel);
    const purposeIsMentioned = !item.purpose || narrative.includes(normalizeHeading(item.purpose));
    const milestoneIsMentioned =
      !item.milestone || narrative.includes(normalizeHeading(item.milestone));
    const itemIsAligned =
      amountIsMentioned && labelIsMentioned && purposeIsMentioned && milestoneIsMentioned;
    checks.push(itemIsAligned);
    findings.push({
      code: itemIsAligned ? "budget_item_narrative_aligned" : "budget_item_narrative_mismatch",
      message: itemIsAligned
        ? `${item.label} and its amount, purpose, and milestone appear in the proposal text.`
        : `${item.label} needs review: verify its exact amount, purpose, and milestone are reflected in the proposal narrative.`,
    });
  }
  if (!budget?.lineItems?.length) {
    findings.push({
      code: "budget_line_items_not_supplied",
      message:
        "Structured budget line items were not supplied, so narrative-to-budget alignment could not be checked.",
    });
  }
  return {
    rate: checks.length ? checks.filter(Boolean).length / checks.length : 1,
    findings,
  };
}

function evaluateMatch(budget: RedTeamBudget | undefined) {
  if (budget?.matchRequired !== true) {
    return {
      rate: 1,
      findings: [
        {
          code:
            budget?.matchRequired === false
              ? "match_not_required"
              : "match_requirement_unspecified",
          message:
            budget?.matchRequired === false
              ? "No matching funds are required."
              : "No match requirement was supplied; consistency cannot be assessed.",
        },
      ],
    };
  }

  const required =
    budget.requiredMatchAmount ??
    (budget.requestedAmount !== undefined && budget.matchRate !== undefined
      ? budget.requestedAmount * budget.matchRate
      : undefined);
  if (required === undefined || budget.committedMatchAmount === undefined) {
    return {
      rate: 0,
      findings: [
        {
          code: "match_details_missing",
          message:
            "Matching funds are required, but the required amount or documented commitment is missing.",
        },
      ],
    };
  }
  if (required <= 0) {
    return {
      rate: 1,
      findings: [
        { code: "match_amount_satisfied", message: "No positive match amount is required." },
      ],
    };
  }

  const rate = Math.min(1, Math.max(0, budget.committedMatchAmount / required));
  return {
    rate,
    findings: [
      budget.committedMatchAmount >= required
        ? {
            code: "match_amount_satisfied",
            message: "Documented matching funds meet or exceed the requirement.",
          }
        : {
            code: "match_shortfall",
            message: `Documented matching funds ${budget.committedMatchAmount} are below the required ${required}.`,
          },
    ],
  };
}

type FiveCCodeStatus = "pass" | "review" | "fail";
type FiveCCodeMapping = { c: FiveCId; status: FiveCCodeStatus };

/** One owner for each finding code: which C it belongs to and how serious it is. */
const FIVE_C_CODE_MAP: Record<string, readonly FiveCCodeMapping[]> = {
  missing_headings: [
    { c: "compliance", status: "fail" },
    { c: "completeness", status: "fail" },
  ],
  headings_present: [
    { c: "compliance", status: "pass" },
    { c: "completeness", status: "pass" },
  ],
  headings_unspecified: [
    { c: "compliance", status: "review" },
    { c: "completeness", status: "review" },
  ],
  total_word_limit_exceeded: [{ c: "compliance", status: "fail" }],
  section_word_limit_exceeded: [{ c: "compliance", status: "fail" }],
  section_word_limit_unverifiable: [{ c: "compliance", status: "review" }],
  prompt_word_limit_exceeded: [{ c: "compliance", status: "fail" }],
  prompt_word_limit_unverifiable: [{ c: "compliance", status: "review" }],
  prompt_character_limit_exceeded: [{ c: "compliance", status: "fail" }],
  prompt_character_limit_unverifiable: [{ c: "compliance", status: "review" }],
  word_limits_met: [{ c: "compliance", status: "pass" }],
  word_limits_unspecified: [{ c: "compliance", status: "review" }],
  required_evidence_missing: [{ c: "compliance", status: "fail" }],
  required_evidence_available: [{ c: "compliance", status: "pass" }],
  no_mandatory_evidence: [{ c: "compliance", status: "pass" }],
  funder_prompts_unverified: [{ c: "completeness", status: "fail" }],
  funder_criteria_unverified: [{ c: "completeness", status: "fail" }],
  funder_prompt_or_criterion_coverage_approximate: [{ c: "completeness", status: "review" }],
  funder_prompt_or_criterion_keywords_found: [{ c: "completeness", status: "pass" }],
  funder_specific_rubric_unavailable: [{ c: "completeness", status: "review" }],
  empty_proposal: [{ c: "coherence", status: "fail" }],
  banned_terms_found: [{ c: "coherence", status: "fail" }],
  no_banned_terms: [{ c: "coherence", status: "pass" }],
  repetitive_lengths_or_sentences: [{ c: "coherence", status: "fail" }],
  varied_lengths: [{ c: "coherence", status: "pass" }],
  bullet_heavy: [{ c: "coherence", status: "review" }],
  bullets_within_threshold: [{ c: "coherence", status: "pass" }],
  paragraphs_without_detail: [{ c: "coherence", status: "review" }],
  paragraphs_specific: [{ c: "coherence", status: "pass" }],
  repeated_paragraph_openers: [{ c: "coherence", status: "review" }],
  varied_openers: [{ c: "coherence", status: "pass" }],
  long_sentences: [{ c: "coherence", status: "review" }],
  sentences_readable: [{ c: "coherence", status: "pass" }],
  budget_total_narrative_mismatch: [{ c: "consistency", status: "fail" }],
  budget_total_narrative_aligned: [{ c: "consistency", status: "pass" }],
  budget_item_narrative_mismatch: [{ c: "consistency", status: "fail" }],
  budget_item_narrative_aligned: [{ c: "consistency", status: "pass" }],
  budget_line_items_not_supplied: [{ c: "consistency", status: "review" }],
  match_shortfall: [{ c: "consistency", status: "fail" }],
  match_details_missing: [{ c: "consistency", status: "fail" }],
  match_amount_satisfied: [{ c: "consistency", status: "pass" }],
  match_not_required: [{ c: "consistency", status: "pass" }],
  match_requirement_unspecified: [{ c: "consistency", status: "review" }],
  ceiling_exceeded: [{ c: "consistency", status: "fail" }],
  requested_amount_missing: [{ c: "consistency", status: "fail" }],
  within_ceiling: [{ c: "consistency", status: "pass" }],
  ceiling_unspecified: [{ c: "consistency", status: "review" }],
  figures_not_in_supplied_facts: [{ c: "correctness", status: "fail" }],
  figures_grounded: [{ c: "correctness", status: "pass" }],
  figures_not_checked: [{ c: "correctness", status: "review" }],
};

export function redTeamFindingIsProblem(code: string): boolean {
  return (FIVE_C_CODE_MAP[code] ?? []).some((mapping) => mapping.status === "fail");
}

/** Fail, review, pass, or null for a code the checklist does not know. */
export function redTeamFindingStatus(code: string): FiveCCodeStatus | null {
  const mappings = FIVE_C_CODE_MAP[code];
  if (!mappings?.length) return null;
  if (mappings.some((mapping) => mapping.status === "fail")) return "fail";
  if (mappings.some((mapping) => mapping.status === "review")) return "review";
  return "pass";
}

function fiveCsFor(modules: readonly RedTeamModuleResult[]): FiveCResult[] {
  const allFindings = modules.flatMap((module) => module.findings);
  return (Object.keys(fiveCLabels) as FiveCId[]).map((id) => {
    const findings = allFindings.filter((finding) =>
      FIVE_C_CODE_MAP[finding.code]?.some(
        (mapping) => mapping.c === id && mapping.status !== "pass",
      ),
    );
    const status: FiveCStatus = findings.some((finding) =>
      FIVE_C_CODE_MAP[finding.code]?.some(
        (mapping) => mapping.c === id && mapping.status === "fail",
      ),
    )
      ? "fail"
      : findings.length
        ? "review"
        : "pass";
    return { id, label: fiveCLabels[id], status, findings };
  });
}

/**
 * Audits proposal structure, evidence, writing patterns, and supplied budget facts.
 * This deterministic heuristic does not use embeddings; semantic coverage is approximate.
 */
export function evaluateProposalRedTeam(input: RedTeamInput): RedTeamResult {
  const modules = [
    makeModule(
      "structure",
      ...(() => {
        const result = evaluateStructure(input.proposalText, input.bom);
        return [result.rate, result.findings] as const;
      })(),
    ),
    makeModule(
      "evidence",
      ...(() => {
        const result = evaluateEvidence(input);
        return [result.rate, result.findings] as const;
      })(),
    ),
    makeModule(
      "writing",
      ...(() => {
        const result = evaluateWriting(input.proposalText);
        return [result.rate, result.findings] as const;
      })(),
    ),
    makeModule(
      "budgetCeiling",
      ...(() => {
        const result = evaluateBudget(input.proposalText, input.budget);
        return [result.rate, result.findings] as const;
      })(),
    ),
    makeModule(
      "matchConsistency",
      ...(() => {
        const result = evaluateMatch(input.budget);
        return [result.rate, result.findings] as const;
      })(),
    ),
  ];
  const score = modules.reduce((total, module) => total + module.score, 0);
  return {
    score,
    maxScore: 100,
    assessment: "deterministic heuristic; semantic coverage is approximate",
    modules,
    fiveCs: fiveCsFor(modules),
    funderRubric: scoreAgainstFunderRubric({
      text: input.proposalText,
      criteria: input.bom.rubricCriteria ?? [],
    }),
  };
}
