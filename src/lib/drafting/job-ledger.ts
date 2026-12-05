/**
 * The bank. Both runtimes (Supabase Edge Function, Deno Deploy) read and write
 * these rows and nothing else, so a handoff needs no protocol: the second
 * writer just finds the sections the first one left.
 */
export type LedgerSection = {
  id: string;
  idx: number;
  heading: string;
  status: string;
  content: string | null;
  leaseOwner: string | null;
  leaseExpiresAt: string | null;
  model: string | null;
};

/** Long enough to outlast a slow model call, short enough that a dead writer is replaced quickly. */
export const DEFAULT_LEASE_MS = 150_000;

export function leaseIsLive(section: LedgerSection, nowMs: number): boolean {
  if (!section.leaseOwner || !section.leaseExpiresAt) return false;
  const expires = Date.parse(section.leaseExpiresAt);
  return Number.isFinite(expires) && expires > nowMs;
}

export function isComplete(section: LedgerSection): boolean {
  return section.status === "complete" && Boolean(section.content && section.content.trim());
}

/**
 * Sections still needing work, in document order. A section held by a live lease
 * belongs to another writer and is skipped; an expired one is fair game, which
 * is how a crashed run gets replaced with no coordination between runtimes.
 */
export function nextClaimable(sections: LedgerSection[], nowMs: number): LedgerSection | null {
  const open = sections
    .filter((section) => !isComplete(section) && !leaseIsLive(section, nowMs))
    .sort((a, b) => a.idx - b.idx);
  return open[0] ?? null;
}

/** Completed sections, in order, used as the continuation context for voice consistency. */
export function completedBodies(sections: LedgerSection[]): Array<{ title: string; body: string }> {
  return sections
    .filter(isComplete)
    .sort((a, b) => a.idx - b.idx)
    .map((section) => ({ title: section.heading, body: section.content!.trim() }));
}

export function remainingCount(sections: LedgerSection[]): number {
  return sections.filter((section) => !isComplete(section)).length;
}

export interface DraftLedgerStore {
  list(jobId: string): Promise<LedgerSection[]>;
  /** Must be atomic at the row level: true only for the caller that won the row. */
  tryClaim(sectionId: string, owner: string, leaseMs: number): Promise<boolean>;
  /**
   * Conditional on still holding the lease. False means a lease expired while
   * this writer was thinking and another runtime finished the section first, so
   * this content must be thrown away rather than written over theirs.
   */
  save(sectionId: string, content: string, model: string, owner: string): Promise<boolean>;
  /** Give the row back after a failure so the next attempt can take it. */
  release(sectionId: string, owner: string): Promise<void>;
}

export type DraftRunResult = {
  status: "complete" | "waiting";
  sections: LedgerSection[];
  drafted: number;
};

/**
 * Work a job until it is finished, or until every remaining section is held by a
 * live lease (another runtime is on it). `waiting` is a normal outcome, not an
 * error: the caller reports progress and leaves the rest to the other writer.
 */
export async function runDraftJob(
  store: DraftLedgerStore,
  options: {
    jobId: string;
    owner: string;
    generate: (
      section: LedgerSection,
      alreadyWritten: Array<{ title: string; body: string }>,
    ) => Promise<{ content: string; model: string }>;
    now?: () => number;
    leaseMs?: number;
    maxSections?: number;
  },
): Promise<DraftRunResult> {
  const now = options.now ?? Date.now;
  const leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;
  const maxSections = options.maxSections ?? 60;
  let drafted = 0;

  for (let step = 0; step < maxSections; step += 1) {
    const sections = await store.list(options.jobId);
    if (sections.every(isComplete)) return { status: "complete", sections, drafted };
    const candidate = nextClaimable(sections, now());
    if (!candidate) return { status: "waiting", sections, drafted };
    const claimed = await store.tryClaim(candidate.id, options.owner, leaseMs);
    // Lost the race for this row; re-read and take the next open section.
    if (!claimed) continue;
    try {
      const result = await options.generate(candidate, completedBodies(sections));
      // Losing the row is not an error: the other runtime owns it now, and its
      // version wins. Counting it would double-report the work.
      const saved = await store.save(candidate.id, result.content, result.model, options.owner);
      if (saved) drafted += 1;
    } catch (error) {
      await store.release(candidate.id, options.owner);
      throw error;
    }
  }

  const sections = await store.list(options.jobId);
  return {
    status: sections.every(isComplete) ? "complete" : "waiting",
    sections,
    drafted,
  };
}
