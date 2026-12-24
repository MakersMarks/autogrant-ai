import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Files that decide what rows, dates, amounts and hub pages the public
 * directory shows. The daily generator stores a SHA-256 of these files in the
 * snapshot; a test compares the stored hash with the current files so a rule
 * edit cannot ship against a stale directory.
 */
export const PUBLIC_DIRECTORY_RULE_FILES = [
  "src/data/grant-directory.json",
  "src/lib/grants.ts",
  "src/lib/grants/directory.ts",
  "src/lib/grants/live-public-directory.ts",
  "src/lib/grants/public-directory-source.ts",
  "src/lib/grants/public-directory-snapshot.types.ts",
  "src/lib/grants/preview-ranking.ts",
  "src/lib/grants/preview-fit.ts",
  "src/lib/grants/public-hubs.ts",
  "src/lib/grants/opportunity-status.ts",
  "src/lib/grants/site-grant-mapping.ts",
  "src/lib/grants/deadline-detail.ts",
  "src/lib/grants/funder-identity.ts",
  "src/lib/grants/grant-needs.ts",
  "src/lib/grants/hard-limits.ts",
  "src/lib/grants/award-odds.ts",
  "src/lib/grants/feed-policy.ts",
  "src/lib/grants/listing-quality.ts",
  "src/lib/grants/draftable.ts",
  "src/lib/grants/prior-award.ts",
  "src/lib/grants/federal-geography.ts",
  "src/lib/grants/sam-registration.ts",
  "src/lib/grants/business-semantic-profile.ts",
  "src/lib/grants-gov/federal-preview.ts",
  "src/lib/grants-gov/rules.ts",
  "src/lib/grants-gov/search-response.ts",
  "src/lib/grants-gov/applicant-requirements.ts",
  "src/lib/intake-choices.ts",
  "src/lib/legal-entity.ts",
  "src/lib/business-stage.ts",
  "supabase/functions/_shared/repayable-policy.mjs",
  "supabase/functions/_shared/listing-quality.mjs",
  "supabase/functions/_shared/federal-jurisdiction.mjs",
];

/** SHA-256 over the paths and bytes of the public-directory rule files. */
export function computePublicDirectoryRulesHash(root = process.cwd()) {
  const hash = createHash("sha256");
  for (const file of PUBLIC_DIRECTORY_RULE_FILES) {
    hash.update(file);
    hash.update("\0");
    try {
      hash.update(readFileSync(resolve(root, file)));
    } catch {
      hash.update("missing");
    }
    hash.update("\0");
  }
  return hash.digest("hex");
}
