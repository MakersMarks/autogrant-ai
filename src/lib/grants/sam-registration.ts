/** SAM.gov UEIs are 12 letters and numbers. The letters I and O are never used. */
export const SAM_UEI_PATTERN = /^[A-HJ-NP-Z0-9]{12}$/i;

/** CAGE codes are 5 letters and numbers. */
export const SAM_CAGE_PATTERN = /^[A-Z0-9]{5}$/i;

export function isValidSamUei(value: string): boolean {
  return SAM_UEI_PATTERN.test(value.trim());
}

export type SamRegistrationVerdict = "active" | "expired" | "inactive" | "unknown";

/**
 * SAM.gov's entity API returns words such as "Active" and "Inactive" in the
 * v3 entityRegistration record. Some older responses use one-letter codes.
 * Read both spellings so a live registration is not reported as unknown.
 */
export function samRegistrationVerdict(raw: unknown): SamRegistrationVerdict {
  const value = String(raw ?? "")
    .trim()
    .toUpperCase();
  if (value === "A" || value === "ACTIVE") return "active";
  if (value === "E" || value === "EXPIRED") return "expired";
  if (value === "I" || value === "INACTIVE") return "inactive";
  return "unknown";
}
