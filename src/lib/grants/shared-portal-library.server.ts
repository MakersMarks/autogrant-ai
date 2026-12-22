/**
 * Store and merge the owner's shared portal library.
 *
 * The library lives in the private `vault` bucket under `shared/...`, which a
 * browser cannot read. Only signed-in server handlers read it with the
 * service-role client. Only the verified owner can write to it. The file holds
 * no login, cookie, password, answer or account detail: just the grant's form
 * questions and scoring items plus a portal host name and read date.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { verifiedOwner } from "@/lib/auth/owner.server";
import { portalOnlyRequirements, type GrantRequirementBOM } from "@/lib/ai/rfp-parser";
import { mergePortalQuestions } from "@/lib/grants/portal-questions";
import { grantRequirementsSlotKey } from "@/lib/grants/saved-requirements.server";
import { saveGrantRequirementsToVault } from "@/lib/grants/saved-requirements.server";
import type { PageSnapshot } from "@/lib/grants/page-snapshot";
import {
  buildSharedPortalLibrary,
  mergeSharedPortalLibrary,
  parseSharedPortalLibrary,
  sharedPortalSourceNote,
  type SharedPortalLibrary,
} from "@/lib/grants/shared-portal-library";

type LooseContext = {
  claims?: { email?: unknown } | undefined;
  userId: string;
};

export type SharedPublishResult = {
  shared: boolean;
  addedPrompts: number;
  addedCriteria: number;
};

const NO_SHARE: SharedPublishResult = { shared: false, addedPrompts: 0, addedCriteria: 0 };

async function sharedPortalLibraryPath(grantId: string): Promise<string> {
  const slotKey = await grantRequirementsSlotKey(grantId);
  return `shared/portal-library/${slotKey}.json`;
}

async function ownerPrivateTerms(
  userId: string,
  claims: LooseContext["claims"],
  extraTerms: readonly string[] | undefined,
): Promise<string[]> {
  const terms: string[] = [...(extraTerms ?? [])];
  try {
    const { data } = await supabaseAdmin.auth.admin.getUserById(userId);
    const email = String(claims?.email ?? data?.user?.email ?? "").trim();
    if (email) terms.push(email);
    const metadata = (data?.user?.user_metadata ?? {}) as Record<string, unknown>;
    if (typeof metadata["full_name"] === "string") terms.push(metadata["full_name"]);
  } catch {
    const email = String(claims?.email ?? "").trim();
    if (email) terms.push(email);
  }
  return terms;
}

async function writeSharedPortalLibrary(library: SharedPortalLibrary): Promise<void> {
  const path = await sharedPortalLibraryPath(library.grantId);
  const bytes = new TextEncoder().encode(JSON.stringify(library, null, 2));
  const { error } = await supabaseAdmin.storage
    .from("vault")
    .upload(path, bytes, { contentType: "application/json", upsert: true });
  if (error) throw new Error(`The shared portal library could not be saved: ${error.message}`);
}

/** Read one grant's shared portal library. A missing or bad file returns null. */
export async function loadSharedPortalLibrary(
  grantId: string,
): Promise<SharedPortalLibrary | null> {
  if (!grantId.trim()) return null;
  try {
    const path = await sharedPortalLibraryPath(grantId);
    const { data, error } = await supabaseAdmin.storage.from("vault").download(path);
    if (error || !data) return null;
    const parsed = parseSharedPortalLibrary(await data.text());
    if (!parsed || parsed.grantId !== grantId) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Publish safe portal items from one owner read. A non-owner call writes
 * nothing. Returns the number of new items added to the shared library.
 */
export async function publishSharedPortalLibraryFromSnapshot(input: {
  context: LooseContext;
  grantId: string;
  grantTitle: string;
  snapshot: PageSnapshot;
  privateTerms?: readonly string[];
  share?: boolean | undefined;
}): Promise<SharedPublishResult> {
  if (input.share === false) return NO_SHARE;
  const owner = await verifiedOwner(input.context);
  if (!owner.ok) return NO_SHARE;
  const privateTerms = await ownerPrivateTerms(
    owner.userId,
    input.context.claims,
    input.privateTerms,
  );
  const addition = buildSharedPortalLibrary({
    grantId: input.grantId,
    grantTitle: input.grantTitle,
    snapshot: input.snapshot,
    privateTerms,
  });
  if (!addition) return NO_SHARE;
  const existing = await loadSharedPortalLibrary(input.grantId);
  const merged = mergeSharedPortalLibrary(existing, addition);
  await writeSharedPortalLibrary(merged);
  return {
    shared: true,
    addedPrompts: Math.max(0, merged.prompts.length - (existing?.prompts.length ?? 0)),
    addedCriteria: Math.max(0, merged.criteria.length - (existing?.criteria.length ?? 0)),
  };
}

export type SharedApplyResult = {
  requirements: GrantRequirementBOM | null;
  addedPrompts: number;
  addedCriteria: number;
  fromShared: boolean;
};

/**
 * Merge the shared library into one user's saved checklist. New items are
 * saved to that user's own Vault, stay `userProvided`, and keep the dossier
 * partial. The user's own portal items stay too, with duplicates skipped.
 */
export async function applySharedPortalLibraryToUser(input: {
  supabase: Pick<SupabaseClient<Database>, "from" | "storage">;
  userId: string;
  grantId: string;
  grantTitle?: string | undefined;
  existing: GrantRequirementBOM | null;
  persist?: boolean | undefined;
}): Promise<SharedApplyResult> {
  const library = await loadSharedPortalLibrary(input.grantId);
  if (!library || (!library.prompts.length && !library.criteria.length)) {
    return {
      requirements: input.existing,
      addedPrompts: 0,
      addedCriteria: 0,
      fromShared: false,
    };
  }
  const base =
    input.existing ??
    portalOnlyRequirements({
      grantId: input.grantId,
      grantTitle: input.grantTitle?.trim() || library.grantTitle,
      note: "No readable public notice was found. The questions below were shared from AutoGrant's portal library.",
    });
  const merged = mergePortalQuestions(
    base,
    { prompts: library.prompts, criteria: library.criteria },
    { source: "shared" },
  );
  if (merged.addedPrompts === 0 && merged.addedCriteria === 0) {
    return {
      requirements: input.existing ?? base,
      addedPrompts: 0,
      addedCriteria: 0,
      fromShared: false,
    };
  }
  const requirements: GrantRequirementBOM = {
    ...merged.requirements,
    extractionNotes: [
      ...new Set([
        ...(merged.requirements.extractionNotes ?? []),
        sharedPortalSourceNote(library),
      ]),
    ].slice(0, 40),
  };
  if (input.persist !== false) {
    await saveGrantRequirementsToVault(
      input.supabase,
      input.userId,
      input.grantId,
      requirements,
    ).catch(() => undefined);
  }
  return {
    requirements,
    addedPrompts: merged.addedPrompts,
    addedCriteria: merged.addedCriteria,
    fromShared: true,
  };
}
