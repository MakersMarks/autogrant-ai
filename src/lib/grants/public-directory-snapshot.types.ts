import type { PreviewProgram } from "@/lib/grants/preview-ranking";

/** One group on a prebuilt hub or state page, stored as row-id references. */
export type SnapshotHubGroup = {
  key: "lead" | "open" | "in-state" | "national";
  heading: string;
  note: string;
  rowIds: string[];
  truncated?: boolean;
};

/** A published hub page header. The groups live in `hubPages[slug]`. */
export type SnapshotHubMeta = {
  slug: string;
  kind: "owner" | "industry" | "amount";
  heading: string;
  description: string;
  intro: string;
  count: number;
};

/** One of the 50 state map tiles, with its page flag. */
export type SnapshotState = {
  slug: string;
  code: string;
  name: string;
  statePrograms: number;
  nationalPrograms: number;
  hasPage: boolean;
};

/**
 * The public grant directory, built once a day by
 * `scripts/build-public-directory.ts` and read as a static import.
 *
 * Grant pages never read site_grants, Grants.gov or curated rules at request
 * time. They read this file, apply a cheap close-date expiry check, and return.
 */
export type PublicDirectorySnapshot = {
  version: 1;
  generatedAt: string;
  /** The day the rows were audited, YYYY-MM-DD. */
  today: string;
  checkedDate: string;
  /** SHA-256 of the rule files and curated JSON the snapshot was built from. */
  rulesHash: string;
  /** Number of live site_grants rows merged before dedupe. */
  liveRows: number;
  totalOpen: number;
  rows: PreviewProgram[];
  hubs: SnapshotHubMeta[];
  /** Every real hub slug, including hubs too thin to publish a page. */
  knownHubSlugs: string[];
  hubPages: Record<string, SnapshotHubGroup[]>;
  states: SnapshotState[];
  statePages: Record<string, SnapshotHubGroup[]>;
  federal: {
    rows: PreviewProgram[];
  };
};
