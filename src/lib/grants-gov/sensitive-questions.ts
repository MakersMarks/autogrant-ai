/**
 * Which sensitive facts a funder's own words ask about.
 *
 * A founder who has been justice-involved, has a lien, or owes back taxes told
 * AutoGrant so the app could match and prepare — not so every narrative could
 * mention it. These are the questions a notice can actually ask; anything the
 * notice does not ask stays out of the draft.
 */

export type DisclosureTopic = "justice" | "legal";

/** The notice asks about a criminal record, reentry, or second-chance status. */
const JUSTICE_ASK =
  /\b(criminal (?:history|record|records|background)|background check|formerly incarcerated|incarcerat(?:ed|ion)|justice[- ]involved|returning citizens?|reentry|re-entry|second chance|ex[- ]offenders?|convicted|conviction|felony|felonies|arrest record|offense history)\b/iu;

/** The notice asks about litigation, liens, judgments, or tax debt. */
const LEGAL_ASK =
  /\b(pending litigation|litigation|lawsuit|lawsuits|judgments?|liens?|delinquent (?:tax|taxes|debt)|back taxes|tax lien|court[- ]ordered|restitution|legal proceedings?|bankruptcy)\b/iu;

export function disclosureTopics(text: string | null | undefined): DisclosureTopic[] {
  const value = text ?? "";
  if (!value.trim()) return [];
  const topics: DisclosureTopic[] = [];
  if (JUSTICE_ASK.test(value)) topics.push("justice");
  if (LEGAL_ASK.test(value)) topics.push("legal");
  return topics;
}

/**
 * Profile tags that must never travel into a draft as a demographic. Matching
 * still needs them; a funder's narrative does not.
 */
export const PRIVATE_DEMOGRAPHIC_TAGS = new Set(["justice_impacted"]);

export function publicDemographics(tags: readonly unknown[]): string[] {
  return tags
    .filter((tag): tag is string => typeof tag === "string")
    .filter((tag) => !PRIVATE_DEMOGRAPHIC_TAGS.has(tag.trim().toLowerCase()));
}

/**
 * The intake the draft model sees: identical to the profile except that the
 * private tags are removed, so no prompt can leak them by omission.
 */
export function intakeForDraft(profile: unknown): unknown {
  if (typeof profile !== "object" || profile === null || Array.isArray(profile)) return profile;
  const record = profile as Record<string, unknown>;
  const demographics = record["demographics"];
  if (!Array.isArray(demographics)) return profile;
  return { ...record, demographics: publicDemographics(demographics) };
}
