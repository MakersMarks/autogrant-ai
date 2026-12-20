import {
  FUNDER_PROMPT_REVIEW_NOTE,
  cleanEvidenceForDraft,
  hasRawIdentifier,
  planProposalSections,
  type FunderRequirements,
  type ProposalOutlineSource,
} from "@/lib/ai/proposal-policy";
import { samReviewIssues, type SamBackendReview } from "@/lib/grants/sam-registration";

/**
 * The private half of drafting.
 *
 * Everything this module finds is a problem with the applicant's *inputs*: a
 * missing intake, a raw identifier in a scanned document, an address that two
 * papers disagree about, a notice whose prompts were never verified. None of it
 * may appear in the proposal — a funder reading "the EIN letter lists Muscatine"
 * has been handed a reason to reject the application — so the writer prompt is
 * scrubbed of these signals (see `cleanEvidenceForDraft`) and the findings are
 * returned here for AutoGrant to show the applicant.
 *
 * Deterministic on purpose: no model call, no cost, and the same inputs always
 * produce the same warnings.
 */

export type DraftReadinessId =
  | "no-intake"
  | "no-evidence"
  | "identity-numbers"
  | "address-mismatch"
  | "funder-prompts"
  | "dossier-partial"
  | "dossier-blocked"
  | "unreadable-file"
  | "federal-registration";

export type DraftReadinessWarning = {
  id: DraftReadinessId;
  /** A blocker stops drafting; a check is worth fixing before submitting. */
  severity: "blocker" | "check";
  title: string;
  detail: string;
};

export type DraftReadinessInput = {
  profile: Record<string, unknown> | null;
  evidence: readonly { name: string; text: string }[];
  unreadable?: readonly { name: string; reason: string }[] | undefined;
  /** True for a federal grant when the server has a registration review. */
  federal?: boolean | undefined;
  federalRegistration?: SamBackendReview | null | undefined;
  grant?:
    | {
        requirements?:
          | {
              dossierState?: string | undefined;
              dossierMissing?: readonly string[] | undefined;
              extractedPrompts?: readonly unknown[] | undefined;
              rubricCriteria?: readonly unknown[] | undefined;
              aiDraftableDocuments?:
                | readonly {
                    documentType: string;
                    requiredHeadings: readonly string[];
                    wordLimitsPerSection?: Record<string, number> | undefined;
                    pageLimitsPerSection?: Record<string, number> | undefined;
                  }[]
                | undefined;
            }
          | null
          | undefined;
      }
    | null
    | undefined;
};

/** The city a saved location starts with, or null when it is a street line or empty. */
export function cityFromLocation(location: unknown): string | null {
  if (typeof location !== "string") return null;
  const city = location.split(",")[0]?.trim() ?? "";
  if (!city || /^\d/u.test(city)) return null;
  return city;
}

const cityPattern = /\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?),\s*(?:IA|Iowa)\b/gu;
const addressContext =
  /\b(address|located|based in|principal place|mailing|headquarter\w*|home office)\b/iu;

/** Cities an evidence file ties to an address, sentence by sentence. */
function addressCities(text: string): string[] {
  const cities = new Set<string>();
  for (const sentence of text.split(/(?<=[.!?])\s+/u)) {
    if (!addressContext.test(sentence)) continue;
    for (const match of sentence.matchAll(cityPattern)) {
      const city = match[1]?.trim();
      if (city) cities.add(city);
    }
  }
  return [...cities];
}

function unverifiedPrompts(grant: DraftReadinessInput["grant"]): boolean {
  const prompts = grant?.requirements?.extractedPrompts?.length ?? 0;
  const criteria = grant?.requirements?.rubricCriteria?.length ?? 0;
  return prompts === 0 && criteria === 0;
}

export type DraftOutline = {
  source: ProposalOutlineSource;
  sections: string[];
};

export function assessDraftReadiness(input: DraftReadinessInput): {
  ready: boolean;
  warnings: DraftReadinessWarning[];
  /** The outline the writer will use, so the studio can name it before drafting. */
  outline: DraftOutline;
} {
  const warnings: DraftReadinessWarning[] = [];
  const plan = planProposalSections(
    (input.grant?.requirements ?? null) as FunderRequirements | null,
  );

  if (!input.profile) {
    warnings.push({
      id: "no-intake",
      severity: "blocker",
      title: "Your intake is not saved yet",
      detail: "Save your business profile before drafting so the draft is written from your facts.",
    });
  }

  // Judge usability exactly as the writer does: the same scrubber decides what
  // reaches the model, so the panel can never promise evidence the draft lacks.
  const usableEvidence = cleanEvidenceForDraft(
    input.evidence.map((document) => ({ ...document })),
    cityFromLocation(input.profile?.["location"]) ?? cityFromLocation(input.profile?.["city"]),
  );
  if (usableEvidence.length === 0) {
    warnings.push({
      id: "no-evidence",
      severity: "check",
      title: input.evidence.length
        ? "Your Vault files left no usable evidence"
        : "No Vault evidence yet",
      detail: input.evidence.length
        ? "After audit notes and ID numbers were removed, nothing readable was left. Add a business plan or financial summary so the writer has real numbers."
        : "The draft will come from your intake only. Add a business plan, financials or your EIN letter to give the writer real numbers.",
    });
  }

  const withIdentifiers = input.evidence.filter((document) => hasRawIdentifier(document.text));
  if (withIdentifiers.length > 0) {
    warnings.push({
      id: "identity-numbers",
      severity: "blocker",
      title: "ID numbers were kept out of the draft",
      detail: `${withIdentifiers.length} Vault file${withIdentifiers.length === 1 ? "" : "s"} (${withIdentifiers
        .slice(0, 3)
        .map((document) => document.name)
        .join(
          ", ",
        )}) contain${withIdentifiers.length === 1 ? "s" : ""} a raw EIN, SSN or ID number. Those numbers are stripped from every draft — enter them only in the funder's own portal.`,
    });
  }

  const profileCity = cityFromLocation(input.profile?.["location"]);
  const locationCity = cityFromLocation(input.profile?.["city"]) ?? profileCity;
  if (locationCity) {
    const otherCities = [
      ...new Set(input.evidence.flatMap((document) => addressCities(document.text))),
    ].filter((city) => city.toLowerCase() !== locationCity.toLowerCase());
    if (otherCities.length > 0) {
      warnings.push({
        id: "address-mismatch",
        severity: "blocker",
        title: "Your address does not match your Vault",
        detail: `Your Vault files give ${otherCities.slice(0, 3).join(", ")} as an address; your intake says ${locationCity}. Confirm which one is current before you submit, and update the intake if the Vault is right.`,
      });
    }
  }

  const dossierState = input.grant?.requirements?.dossierState;
  if (dossierState === "partial" || dossierState === "blocked") {
    const missing = input.grant?.requirements?.dossierMissing ?? [];
    warnings.push({
      id: dossierState === "partial" ? "dossier-partial" : "dossier-blocked",
      severity: "blocker",
      title:
        dossierState === "partial"
          ? "The Funder dossier is partial"
          : "The Funder notice is blocked",
      detail: missing.length
        ? `Still missing: ${missing.slice(0, 4).join("; ")}. Read or upload the missing part before drafting.`
        : "AutoGrant could not verify every required part of the notice. Read or upload the full notice before drafting.",
    });
  } else if (unverifiedPrompts(input.grant) && plan.source !== "open-proposal" && plan.source !== "none") {
    warnings.push({
      id: "funder-prompts",
      severity: "check",
      title: "The funder's prompts are unverified",
      detail: FUNDER_PROMPT_REVIEW_NOTE,
    });
  }

  const unreadable = input.unreadable ?? [];
  if (unreadable.length > 0) {
    warnings.push({
      id: "unreadable-file",
      severity: "check",
      title: "Some Vault files could not be read",
      detail: `${unreadable
        .slice(0, 3)
        .map((file) => `${file.name} (${file.reason})`)
        .join(
          "; ",
        )}${unreadable.length > 3 ? ` (+${unreadable.length - 3} more)` : ""}. Those files were not used as evidence.`,
    });
  }

  const registrationIssues = input.federal ? samReviewIssues(input.federalRegistration) : [];
  if (registrationIssues.length > 0) {
    warnings.push({
      id: "federal-registration",
      severity: "check",
      title: "Your federal registration needs attention",
      detail: registrationIssues.map((issue) => issue.message).join(" "),
    });
  }

  return {
    ready: !warnings.some((warning) => warning.severity === "blocker"),
    warnings,
    outline: { source: plan.source, sections: plan.sections.map((section) => section.title) },
  };
}
