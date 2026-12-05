import type { DraftLedgerStore, LedgerSection } from "./job-ledger";
import type { DraftManifest, PlannedSection } from "./section-plan";

/**
 * The only file that knows how the bank is stored. It stays free of React, Vite
 * and Node built-ins so the same module can be bundled into a Supabase Edge
 * Function or a Deno Deploy worker.
 */

type SupabaseError = { message?: string } | null;
type Row = Record<string, unknown>;

export interface LedgerQuery extends PromiseLike<{ data: Row[] | null; error: SupabaseError }> {
  select(columns?: string): LedgerQuery;
  eq(column: string, value: string | number | boolean): LedgerQuery;
  neq(column: string, value: string | number | boolean): LedgerQuery;
  or(filter: string): LedgerQuery;
  order(column: string, options?: { ascending?: boolean }): LedgerQuery;
  limit(count: number): LedgerQuery;
  update(values: Row): LedgerQuery;
  insert(values: Row | Row[]): LedgerQuery;
  maybeSingle(): PromiseLike<{ data: Row | null; error: SupabaseError }>;
  single(): PromiseLike<{ data: Row | null; error: SupabaseError }>;
}

export interface LedgerDatabase {
  from(table: string): LedgerQuery;
}

function fail(action: string, error: SupabaseError): never {
  throw new Error(`${action}: ${error?.message ?? "unknown database error"}`);
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function nullableText(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

export function toLedgerSection(row: Row): LedgerSection {
  return {
    id: text(row["id"]),
    idx: typeof row["idx"] === "number" ? row["idx"] : 0,
    heading: text(row["heading"]),
    status: text(row["status"]) || "pending",
    content: nullableText(row["content"]),
    leaseOwner: nullableText(row["lease_owner"]),
    leaseExpiresAt: nullableText(row["lease_expires_at"]),
    model: nullableText(row["model"]),
  };
}

const SECTION_COLUMNS = "id, idx, heading, status, content, lease_owner, lease_expires_at, model";

export function createSupabaseLedger(db: LedgerDatabase): DraftLedgerStore {
  return {
    async list(jobId) {
      const { data, error } = await db
        .from("draft_sections")
        .select(SECTION_COLUMNS)
        .eq("job_id", jobId)
        .order("idx", { ascending: true });
      if (error) fail("Could not read the draft's sections", error);
      return (data ?? []).map(toLedgerSection);
    },

    async tryClaim(sectionId, owner, leaseMs) {
      // One UPDATE is atomic at the row level: two claimants cannot both match
      // "pending with no live lease" for the same row. A false return means the
      // other runtime won it, and the caller simply moves to the next section.
      const nowIso = new Date().toISOString();
      const untilIso = new Date(Date.now() + leaseMs).toISOString();
      const { data, error } = await db
        .from("draft_sections")
        .update({ lease_owner: owner, lease_expires_at: untilIso })
        .eq("id", sectionId)
        .eq("status", "pending")
        .or(`lease_owner.is.null,lease_expires_at.lt.${nowIso}`)
        .select("id");
      if (error) fail("Could not claim a section", error);
      return Array.isArray(data) && data.length > 0;
    },

    async save(sectionId, content, model, owner) {
      // The lease is a promise, not a guess: only the writer that still holds it
      // may finish the row. A run that outlived its lease gets zero rows back and
      // discards its answer instead of overwriting the newer one.
      const { data, error } = await db
        .from("draft_sections")
        .update({
          content,
          model,
          status: "complete",
          lease_owner: null,
          lease_expires_at: null,
        })
        .eq("id", sectionId)
        .eq("lease_owner", owner)
        .eq("status", "pending")
        .select("id");
      if (error) fail("Could not save a drafted section", error);
      return Array.isArray(data) && data.length > 0;
    },

    async release(sectionId, owner) {
      const { error } = await db
        .from("draft_sections")
        .update({ lease_owner: null, lease_expires_at: null })
        .eq("id", sectionId)
        .eq("lease_owner", owner);
      if (error) fail("Could not release a section", error);
    },
  };
}

export type DraftJobRef = { jobId: string; resumed: boolean; sections: LedgerSection[] };

async function loadJob(db: LedgerDatabase, jobId: string) {
  const { data, error } = await db
    .from("draft_sections")
    .select(SECTION_COLUMNS)
    .eq("job_id", jobId)
    .order("idx", { ascending: true });
  if (error) fail("Could not read the draft job", error);
  return (data ?? []).map(toLedgerSection);
}

/**
 * Find the job this request already started, or create it with the whole input
 * frozen on the manifest. Identity is the applicant + document + program, so a
 * retry continues the same job instead of paying for the sections twice.
 */
export async function ensureDraftJob(
  db: LedgerDatabase,
  input: {
    userId: string;
    manifest: DraftManifest;
    plan: PlannedSection[];
    program: Record<string, unknown>;
  },
): Promise<DraftJobRef> {
  const existing = await db
    .from("draft_jobs")
    .select("id")
    .eq("user_id", input.userId)
    .eq("manifest->>key", input.manifest.key)
    .neq("status", "complete")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (existing.error) fail("Could not look up an existing draft", existing.error);

  const foundId = nullableText(existing.data?.["id"]);
  if (foundId) {
    const sections = await loadJob(db, foundId);
    if (sections.length) return { jobId: foundId, resumed: true, sections };
  }

  const created = await db
    .from("draft_jobs")
    .insert({
      user_id: input.userId,
      program: input.program,
      manifest: input.manifest,
      status: "running",
    })
    .select("id")
    .single();
  if (created.error) fail("Could not start the draft job", created.error);
  const jobId = nullableText(created.data?.["id"]);
  if (!jobId) throw new Error("Could not start the draft job: no job id was returned.");

  const { error: insertError } = await db.from("draft_sections").insert(
    input.plan.map((section) => ({
      job_id: jobId,
      idx: section.idx,
      heading: section.title,
      status: "pending",
    })),
  );
  if (insertError) fail("Could not plan the draft's sections", insertError);

  return { jobId, resumed: false, sections: await loadJob(db, jobId) };
}

/** Every section of a job, in order, for the runtime that assembles the document. */
export async function readJobSections(db: LedgerDatabase, jobId: string) {
  return loadJob(db, jobId);
}

export async function markJobComplete(db: LedgerDatabase, jobId: string) {
  const { error } = await db
    .from("draft_jobs")
    .update({ status: "complete", last_error: null })
    .eq("id", jobId);
  if (error) fail("Could not finish the draft job", error);
}

export async function markJobFailed(db: LedgerDatabase, jobId: string, reason: string) {
  const { error } = await db
    .from("draft_jobs")
    .update({ status: "queued", last_error: reason.slice(0, 2000) })
    .eq("id", jobId);
  if (error) fail("Could not record the draft failure", error);
}

export async function readJobManifest(
  db: LedgerDatabase,
  jobId: string,
): Promise<DraftManifest | null> {
  const { data, error } = await db
    .from("draft_jobs")
    .select("manifest")
    .eq("id", jobId)
    .maybeSingle();
  if (error) fail("Could not read the draft job", error);
  const manifest = data?.["manifest"];
  if (!manifest || typeof manifest !== "object") return null;
  const value = manifest as Partial<DraftManifest>;
  if (
    !Array.isArray(value.plan) ||
    typeof value.prompt !== "string" ||
    typeof value.system !== "string"
  )
    return null;
  return value as DraftManifest;
}
