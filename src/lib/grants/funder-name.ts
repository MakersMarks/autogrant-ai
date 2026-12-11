const ENTITY_SUFFIX = /\b(?:incorporated|inc|corporation|corp|company|co|limited|ltd|llc)\b/giu;

/** Remove a legal suffix without changing the rest of the name. */
export function stripEntitySuffix(value: string): string {
  return value.replace(ENTITY_SUFFIX, " ");
}

/**
 * Compare names without punctuation, a leading "The", or a legal suffix.
 * Both grant sources use this so one source cannot miss a row the other finds.
 */
export function normalizeOrganizationName(value: string): string {
  return stripEntitySuffix(
    value
      .normalize("NFKD")
      .toLowerCase()
      .replace(/&/gu, " and ")
      .replace(/^the\s+/u, "")
      .replace(/[^a-z0-9]+/gu, " "),
  )
    .replace(/\s+/gu, " ")
    .trim();
}
