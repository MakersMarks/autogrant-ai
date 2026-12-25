/**
 * Server-side reads for the owner's blocked-page and research lists.
 *
 * The blocked-page list comes from the checked lifecycle status file and the
 * checked directory. The owner's "done" marks stay on the owner's account
 * metadata, like the foundation review decisions. A non-owner is refused in
 * the server function before this module runs.
 */
import lifecycleRaw from "../../../.github/grant-lifecycle-status.json";
import directoryRaw from "@/data/grant-directory.json";
import {
  blockedGrantPages,
  grantResearchItems,
  type BlockedGrantPage,
  type GrantLifecycleStatusFile,
  type GrantPageDirectoryRow,
  type GrantResearchItem,
} from "@/lib/grants/grant-page-review";

const META_KEY = "autogrant_blocked_page_done";
const MAX_DONE = 500;

type Admin = {
  auth: {
    admin: {
      getUserById: (id: string) => Promise<{
        data?: { user?: { user_metadata?: Record<string, unknown> | null } | null } | null;
      }>;
      updateUserById: (
        id: string,
        input: { user_metadata: Record<string, unknown> },
      ) => Promise<{ error?: { message?: string } | null }>;
    };
  };
};

async function client(): Promise<Admin> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as Admin;
}

function readDone(metadata: Record<string, unknown> | null | undefined): string[] {
  const stored = metadata?.[META_KEY];
  return Array.isArray(stored)
    ? stored.filter((id): id is string => typeof id === "string" && id.length > 0)
    : [];
}

function directoryPrograms(): GrantPageDirectoryRow[] {
  const raw = directoryRaw as { programs?: unknown };
  return Array.isArray(raw.programs) ? (raw.programs as GrantPageDirectoryRow[]) : [];
}

export async function loadGrantPageReview(ownerUserId: string): Promise<{
  blocked: BlockedGrantPage[];
  doneIds: string[];
  research: GrantResearchItem[];
}> {
  let doneIds: string[] = [];
  try {
    const db = await client();
    const { data } = await db.auth.admin.getUserById(ownerUserId);
    doneIds = readDone(data?.user?.user_metadata);
  } catch {
    doneIds = [];
  }
  const programs = directoryPrograms();
  return {
    blocked: blockedGrantPages(lifecycleRaw as GrantLifecycleStatusFile, programs),
    doneIds,
    research: grantResearchItems(programs, new Date().toISOString().slice(0, 10)),
  };
}

export async function markBlockedGrantPageDone(ownerUserId: string, id: string): Promise<string[]> {
  const db = await client();
  const { data } = await db.auth.admin.getUserById(ownerUserId);
  const metadata = data?.user?.user_metadata ?? {};
  const doneIds = [...new Set([...readDone(metadata), id])].slice(-MAX_DONE);
  const { error } = await db.auth.admin.updateUserById(ownerUserId, {
    user_metadata: { ...metadata, [META_KEY]: doneIds },
  });
  if (error) throw new Error(error.message || "The done mark could not be saved.");
  return doneIds;
}
