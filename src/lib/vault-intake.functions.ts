import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  MAX_UPLOAD_BYTES,
  duplicateVaultMessage,
  resolveVaultCategory,
  resolveVaultSlotKey,
  vaultDocumentOrigin,
  vaultMimeTypeForFileName,
} from "@/lib/grants";
import { extractDocumentText } from "./ai/documents.server";
import { classifyIntakeDocument } from "./ai/intake-classification.server";
import { withTimeout } from "./async-timeout";
import {
  DOCUMENT_FACT_COLUMNS,
  documentFactUpdate,
  extractDocumentFacts,
  type DocumentFact,
} from "./document-facts";
import {
  intakeContentRejection,
  intakeSlotCatalog,
  normalizeIntakeSlotKey,
  unreadableIntakeAnalysis,
  type IntakeAnalysis,
  type IntakeProfile,
} from "./ai/intake-classification";

const categorySchema = z.enum(["legal_tax", "license_permit", "vendor_quote", "financial"]);

function assertStagingPath(storagePath: string, userId: string): void {
  if (!storagePath.startsWith(`${userId}/intake/`) || storagePath.includes("..")) {
    throw new Error("That staged upload does not belong to this account.");
  }
}

function safeFileName(value: string): string {
  return value.split(/[\\/]/u).pop()!.trim().slice(0, 255) || "document";
}

function extension(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot >= 0
    ? fileName
        .slice(dot)
        .toLowerCase()
        .replace(/[^a-z0-9.]/g, "")
    : "";
}

async function profileFor(
  supabase: import("@supabase/supabase-js").SupabaseClient<
    import("@/integrations/supabase/types").Database
  >,
  userId: string,
): Promise<IntakeProfile> {
  const { data } = await supabase
    .from("profiles")
    .select("entity_type, lifecycle_stage, industry, project_name, funding_goal, funding_purpose")
    .eq("id", userId)
    .maybeSingle();
  return {
    entityType: data?.entity_type ?? "",
    lifecycleStage: data?.lifecycle_stage ?? "",
    industry: data?.industry ?? "",
    ...(data?.project_name ? { projectName: data.project_name } : {}),
    ...(data?.funding_goal ? { fundingGoal: data.funding_goal } : {}),
    ...(data?.funding_purpose ? { fundingPurpose: data.funding_purpose } : {}),
  };
}

type LooseProfileClient = {
  from(table: "profiles"): {
    select(columns: string): {
      eq(
        column: "id",
        value: string,
      ): {
        maybeSingle(): PromiseLike<{
          data: Record<string, unknown> | null;
          error: { message: string } | null;
        }>;
      };
    };
    update(values: Record<string, unknown>): {
      eq(column: "id", value: string): PromiseLike<{ error: { message: string } | null }>;
    };
  };
};

/**
 * Writes the facts a document prints into empty profile columns. It never
 * replaces an answer the applicant gave, and it skips a column the connected
 * database has not added yet. A failure here must not undo the Vault save.
 */
async function applyFactsToEmptyProfile(
  client: LooseProfileClient,
  userId: string,
  facts: readonly DocumentFact[],
): Promise<string[]> {
  try {
    if (!facts.length) return [];
    const { data: row, error } = await client
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .maybeSingle();
    if (error || !row) return [];
    const { update, applied } = documentFactUpdate(facts, row);
    if (!applied.length) return [];
    const { error: writeError } = await client
      .from("profiles")
      .update({ ...update, updated_at: new Date().toISOString() })
      .eq("id", userId);
    if (writeError) {
      console.warn(`Document facts were not added to the profile: ${writeError.message}`);
      return [];
    }
    return applied.map((fact) => fact.label);
  } catch (cause) {
    console.warn(`Document facts were not added to the profile: ${String(cause)}`);
    return [];
  }
}

async function fillProfileFromFacts(
  client: LooseProfileClient,
  userId: string,
  text: string,
): Promise<string[]> {
  return applyFactsToEmptyProfile(client, userId, extractDocumentFacts(text));
}

async function downloadStaged(
  supabase: import("@supabase/supabase-js").SupabaseClient<
    import("@/integrations/supabase/types").Database
  >,
  storagePath: string,
): Promise<{ bytes: Uint8Array; size: number }> {
  const { data: file, error } = await supabase.storage.from("vault").download(storagePath);
  if (error || !file) throw new Error("The staged upload could not be opened.");
  if (file.size > MAX_UPLOAD_BYTES) throw new Error("File exceeds the 15MB limit.");
  return { bytes: new Uint8Array(await file.arrayBuffer()), size: file.size };
}

/**
 * Reads the applicant's existing Vault uploads once and fills empty profile
 * columns. New uploads run the same extraction on save; this backfill makes a
 * document uploaded before a parser fix count too. Generated drafts and grant
 * references are skipped because they are not applicant evidence.
 */
export const syncVaultFacts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: documents, error } = await context.supabase
      .from("vault_documents")
      .select("file_name, slot_key, mime_type, storage_path")
      .eq("user_id", context.userId)
      .order("created_at");
    if (error || !documents?.length) return { applied: [] as string[] };

    const factsByKey = new Map<string, DocumentFact>();
    let readCount = 0;
    let readBytes = 0;
    for (const doc of documents) {
      if (readCount >= 20 || readBytes >= 40 * 1024 * 1024) break;
      const origin = vaultDocumentOrigin(doc.slot_key ?? "");
      if (origin === "generated" || origin === "grant_reference") continue;
      if (!doc.storage_path || !doc.storage_path.startsWith(`${context.userId}/`)) continue;
      const mimeType = doc.mime_type || vaultMimeTypeForFileName(doc.file_name ?? "");
      if (!mimeType) continue;
      try {
        const { data: file, error: downloadError } = await context.supabase.storage
          .from("vault")
          .download(doc.storage_path);
        if (downloadError || !file) continue;
        if (file.size > MAX_UPLOAD_BYTES || readBytes + file.size > 40 * 1024 * 1024) continue;
        readBytes += file.size;
        readCount += 1;
        const text = (
          await extractDocumentText(new Uint8Array(await file.arrayBuffer()), mimeType)
        ).trim();
        if (!text) continue;
        for (const fact of extractDocumentFacts(text)) {
          if (!factsByKey.has(fact.key)) factsByKey.set(fact.key, fact);
        }
        if (factsByKey.size >= Object.keys(DOCUMENT_FACT_COLUMNS).length) break;
      } catch {
        // One unreadable upload must not stop the rest of the Vault scan.
        continue;
      }
    }

    const applied = await applyFactsToEmptyProfile(
      context.supabase as unknown as LooseProfileClient,
      context.userId,
      [...factsByKey.values()],
    );
    return { applied };
  });

export const analyzeVaultIntake = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        storagePath: z.string().trim().min(1).max(1024),
        fileName: z.string().trim().min(1).max(255),
        description: z.string().trim().min(3).max(1000),
        preferredSlotKey: z.string().trim().max(80).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertStagingPath(data.storagePath, context.userId);
    const fileName = safeFileName(data.fileName);
    const mimeType = vaultMimeTypeForFileName(fileName);
    if (!mimeType) throw new Error("This file type cannot be read yet.");

    const { bytes } = await downloadStaged(context.supabase, data.storagePath);
    const profile = await profileFor(context.supabase, context.userId);
    let text: string;
    try {
      text = (await extractDocumentText(bytes, mimeType)).trim();
    } catch (error) {
      const message =
        error instanceof Error && /cannot be read|format|No readable|image/iu.test(error.message)
          ? "I couldn't read this file. If it is a scanned PDF or image, upload a text-searchable PDF, an original DOCX/XLSX/PPTX, or a clear JPG/PNG photo."
          : "I couldn't read this file. It may be damaged, password-protected, or in a format the reader cannot open.";
      await context.supabase.storage.from("vault").remove([data.storagePath]);
      return { analysis: unreadableIntakeAnalysis(message) };
    }

    if (!text) {
      const message =
        "This file has no readable text. If it is a scanned PDF, upload a text-searchable PDF or a clear JPG/PNG photo instead.";
      await context.supabase.storage.from("vault").remove([data.storagePath]);
      return { analysis: unreadableIntakeAnalysis(message) };
    }

    let analysis: IntakeAnalysis;
    try {
      analysis = await classifyIntakeDocument(
        {
          text,
          fileName,
          description: data.description,
          profile,
          ...(data.preferredSlotKey && data.preferredSlotKey !== "other"
            ? { preferredSlotKey: data.preferredSlotKey }
            : {}),
        },
        text.length,
        text.length > 180_000,
      );
    } catch (error) {
      // Never leave a staged file behind when review itself fails.
      await context.supabase.storage.from("vault").remove([data.storagePath]);
      throw error;
    }

    // The AI review and the save endpoint must reach the same decision. If the
    // readable contents would fail the save gate, do not show an approval the
    // next step would undo; reject it now, in the same dialog.
    const contentRejection = analysis.relevant
      ? intakeContentRejection(text, fileName, data.description)
      : null;
    if (contentRejection) {
      const rejected = {
        ...analysis,
        relevant: false,
        rejectionReason: contentRejection,
        summary:
          "The document was read, but its readable contents did not pass the business/grant content check.",
      };
      await context.supabase.storage.from("vault").remove([data.storagePath]);
      return { analysis: rejected };
    }

    if (!analysis.relevant) {
      // A rejected file must not linger in private storage.
      await context.supabase.storage.from("vault").remove([data.storagePath]);
    }

    return {
      analysis: analysis.relevant ? { ...analysis, facts: extractDocumentFacts(text) } : analysis,
    };
  });

export const saveVaultIntake = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        storagePath: z.string().trim().min(1).max(1024),
        fileName: z.string().trim().min(1).max(255),
        description: z.string().trim().min(3).max(1000),
        slotKey: z.string().trim().min(1).max(120),
        categoryTag: categorySchema.nullable().optional(),
        grantId: z.string().uuid().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertStagingPath(data.storagePath, context.userId);
    const fileName = safeFileName(data.fileName);
    const mimeType = vaultMimeTypeForFileName(fileName);
    if (!mimeType) throw new Error("This file type cannot be read yet.");
    const { bytes, size } = await downloadStaged(context.supabase, data.storagePath);

    // The UI already showed an approval, but the write endpoint must enforce
    // the same content rule: never trust the browser's claim that a file was
    // reviewed. A direct call or a stale dialog cannot save unrelated content.
    let text: string;
    try {
      text = (await extractDocumentText(bytes, mimeType)).trim();
    } catch {
      await context.supabase.storage.from("vault").remove([data.storagePath]);
      throw new Error("The document could not be read, so it was not saved.");
    }
    if (!text) {
      await context.supabase.storage.from("vault").remove([data.storagePath]);
      throw new Error("The document has no readable text, so it was not saved.");
    }
    const rejection = intakeContentRejection(text, fileName, data.description);
    if (rejection) {
      await context.supabase.storage.from("vault").remove([data.storagePath]);
      throw new Error(rejection);
    }

    const profile = await profileFor(context.supabase, context.userId);
    const catalog = intakeSlotCatalog(profile);
    const normalized = normalizeIntakeSlotKey(data.slotKey, catalog);
    const id = crypto.randomUUID();
    const baseSlot = normalized === "other" ? `chat-upload-${id}` : normalized;

    // A repeated upload must not create a second copy. Match the saved name and
    // byte size so the founder can see the old file first and decide.
    const { data: duplicates, error: duplicateError } = await context.supabase
      .from("vault_documents")
      .select("id")
      .eq("user_id", context.userId)
      .eq("file_name", fileName)
      .eq("size_bytes", size)
      .limit(1);
    if (duplicateError) {
      await context.supabase.storage.from("vault").remove([data.storagePath]);
      throw new Error("Could not check the Vault for a duplicate file.");
    }
    if (duplicates?.length) {
      await context.supabase.storage.from("vault").remove([data.storagePath]);
      throw new Error(duplicateVaultMessage(fileName));
    }

    // The Vault still has one row per slot because the connected schema has a
    // unique constraint. Preserve every document by giving extras a stable
    // suffix instead of silently replacing the earlier upload.
    const { data: existing, error: existingError } = await context.supabase
      .from("vault_documents")
      .select("slot_key")
      .eq("user_id", context.userId)
      .eq("slot_key", baseSlot)
      .maybeSingle();
    if (existingError) throw new Error("Could not check the Vault destination.");
    const slotKey = existing ? `${baseSlot}--${id.slice(0, 8)}` : baseSlot;
    const categoryTag = resolveVaultCategory(slotKey, data.categoryTag ?? null);

    const finalPath = `${context.userId}/${Date.now()}_${id.slice(0, 8)}${extension(fileName)}`;
    // The connected bucket's policy permits upload/download/remove but rejects
    // storage.move (it reports "Object not found" even when the source is
    // readable). Writing the reviewed bytes to the final path and then removing
    // the staging object uses the permissions the bucket already grants.
    const { error: uploadError } = await context.supabase.storage
      .from("vault")
      .upload(finalPath, bytes, { contentType: mimeType });
    if (uploadError)
      throw new Error(`The document could not be saved into the Vault: ${uploadError.message}`);

    const { data: row, error: insertError } = await context.supabase
      .from("vault_documents")
      .insert({
        user_id: context.userId,
        file_name: fileName,
        size_bytes: size,
        mime_type: mimeType,
        storage_path: finalPath,
        slot_key: slotKey,
        category_tag: categoryTag,
        grant_id: data.grantId ?? null,
      })
      .select()
      .single();

    if (insertError || !row) {
      await context.supabase.storage.from("vault").remove([finalPath]);
      throw new Error(
        `The Vault record could not be saved: ${insertError?.message ?? "unknown error"}`,
      );
    }

    // The Vault row is durable, so the profile fill runs after it. The applicant
    // gets one extra value from the same upload, and only into empty fields.
    const appliedFacts = await fillProfileFromFacts(
      context.supabase as unknown as LooseProfileClient,
      context.userId,
      text,
    );

    // Best-effort cleanup of the review copy. The document row is already
    // durable, so a cleanup failure must not turn a successful save into an
    // error the applicant would retry (and duplicate).
    try {
      const { error: cleanupError } = await withTimeout(
        context.supabase.storage.from("vault").remove([data.storagePath]),
        5_000,
        "Vault intake staging cleanup timed out.",
      );
      if (cleanupError) {
        // The Vault row is saved; leave the private review copy for cleanup rather
        // than reporting a false failure after a successful insert.
        console.warn(`Vault intake staging cleanup failed: ${cleanupError.message}`);
      }
    } catch (cause) {
      console.warn(`Vault intake staging cleanup failed: ${String(cause)}`);
    }

    return {
      id: row.id,
      name: row.file_name,
      size: row.size_bytes,
      type: row.mime_type,
      uploadedAt: row.created_at,
      storagePath: row.storage_path,
      ...(categoryTag ? { categoryTag } : {}),
      ...(row.grant_id ? { grantId: row.grant_id } : {}),
      slotKey: resolveVaultSlotKey(row.slot_key, row.file_name),
      ...(appliedFacts.length ? { appliedFacts } : {}),
    };
  });
