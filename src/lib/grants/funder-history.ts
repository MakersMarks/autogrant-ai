/**
 * Funder history from a public or paid source.
 *
 * The applicant never leaves AutoGrant and never supplies a record. Candid is
 * used only when the owner has a subscription key. Without a key, or after a
 * Candid failure, AutoGrant reads the free IRS 990-PF grant list. A missing or
 * ambiguous name returns no rows; it never guesses a funder.
 */

export type FunderGrant = {
  recipient: string;
  /** Recipient city and state when the filing states them. */
  recipientLocation?: string;
  amountUsd: number | null;
  year: string;
  purpose: string;
  funder: string;
};

export type FunderHistorySource = "candid" | "irs_990pf";

export type FunderHistoryLookup =
  | {
      status: "ok";
      grants: FunderGrant[];
      totalMatched: number;
      checkedOn: string;
      source: FunderHistorySource;
      /** The organization name the source matched. */
      funderName: string;
    }
  | { status: "not_applicable"; reason: string }
  | { status: "none"; reason: string; source?: FunderHistorySource | undefined }
  | { status: "unavailable"; reason: string; source?: FunderHistorySource | undefined };
