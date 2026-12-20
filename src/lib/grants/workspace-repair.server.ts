import type { SupabaseClient } from "@supabase/supabase-js";

type ApplicationRow = {
  id: string;
  grant_id: string | null;
  status: string | null;
  narrative: string | null;
  created_at: string | null;
};

type GeneratedDocumentRow = {
  id: string;
  file_name: string | null;
  storage_path: string | null;
  grant_id: string | null;
  created_at: string | null;
};

export type DuplicateRepairResult = {
  applicationId?: string | undefined;
  removedApplications: number;
  removedDocuments: number;
};

const isDraftStatus = (status: string | null | undefined) => {
  const base = String(status ?? "").trim().toLowerCase().split("::")[0] ?? "";
  return !base || base === "draft";
};

function newestFirst<T extends { created_at: string | null }>(rows: readonly T[]): T[] {
  return [...rows].sort((left, right) => {
    const leftTime = left.created_at ? Date.parse(left.created_at) : 0;
    const rightTime = right.created_at ? Date.parse(right.created_at) : 0;
    return (Number.isFinite(rightTime) ? rightTime : 0) - (Number.isFinite(leftTime) ? leftTime : 0);
  });
}

/**
 * One tracker row and one generated Vault file per applicant and grant.
 *
 * Older builds could add a second draft row and a second generated file for
 * the same grant. This removes only older duplicate draft rows and duplicate
 * generated files. Submitted, submission-ready or decided rows are never
 * deleted, and founder-uploaded Vault files are never touched.
 */
export async function repairGrantDuplicatesForUser(
  supabase: SupabaseClient,
  userId: string,
  onlyGrantId?: string,
): Promise<DuplicateRepairResult> {
  const result: DuplicateRepairResult = { removedApplications: 0, removedDocuments: 0 };

  let appQuery = supabase
    .from("applications")
    .select("id, grant_id, status, narrative, created_at")
    .eq("user_id", userId);
  if (onlyGrantId) appQuery = appQuery.eq("grant_id", onlyGrantId);
  const appResult = (await appQuery.order("created_at", { ascending: false })) as unknown as {
    data: ApplicationRow[] | null;
    error: { message: string } | null;
  };
  if (!appResult.error && appResult.data?.length) {
    const groups = new Map<string, ApplicationRow[]>();
    for (const row of appResult.data) {
      const key = String(row.grant_id ?? "").trim();
      if (!key) continue;
      groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    for (const [grantKey, group] of groups) {
      const ordered = newestFirst(group);
      const keeper =
        ordered.find((row) => !isDraftStatus(row.status)) ??
        ordered.find((row) => Boolean(row.narrative?.trim())) ??
        ordered[0]!;
      if (onlyGrantId) result.applicationId = keeper.id;
      const extras = ordered.filter(
        (row) => row.id !== keeper.id && isDraftStatus(row.status),
      );
      if (!extras.length) continue;
      const donor = extras.find((row) => Boolean(row.narrative?.trim()));
      if (!keeper.narrative?.trim() && donor?.narrative?.trim()) {
        await supabase
          .from("applications")
          .update({ narrative: donor.narrative })
          .eq("id", keeper.id)
          .eq("user_id", userId);
      }
      const ids = extras.map((row) => row.id);
      const { error } = await supabase
        .from("applications")
        .delete()
        .eq("user_id", userId)
        .in("id", ids);
      if (!error) result.removedApplications += ids.length;
      void grantKey;
    }
  }

  let docQuery = supabase
    .from("vault_documents")
    .select("id, file_name, storage_path, grant_id, created_at")
    .eq("user_id", userId)
    .eq("category_tag", "generated");
  if (onlyGrantId) docQuery = docQuery.eq("grant_id", onlyGrantId);
  const docResult = (await docQuery.order("created_at", { ascending: false })) as unknown as {
    data: GeneratedDocumentRow[] | null;
    error: { message: string } | null;
  };
  if (!docResult.error && docResult.data?.length) {
    const groups = new Map<string, GeneratedDocumentRow[]>();
    for (const row of docResult.data) {
      const fileName = String(row.file_name ?? "").trim().toLowerCase();
      if (!fileName) continue;
      const key = `${String(row.grant_id ?? "").trim()}:${fileName}`;
      groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const ordered = newestFirst(group);
      const extras = ordered.slice(1);
      const ids = extras.map((row) => row.id);
      const { error } = await supabase
        .from("vault_documents")
        .delete()
        .eq("user_id", userId)
        .in("id", ids);
      if (error) continue;
      result.removedDocuments += ids.length;
      const paths = extras
        .map((row) => row.storage_path)
        .filter((path): path is string => Boolean(path));
      if (paths.length) {
        await supabase.storage.from("vault").remove(paths);
      }
    }
  }

  return result;
}
