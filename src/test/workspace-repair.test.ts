import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { repairGrantDuplicatesForUser } from "@/lib/grants/workspace-repair.server";

type Row = Record<string, unknown>;
type Result = { data: unknown; error: null };

function fakeSupabase(data: { applications: Row[]; documents: Row[] }) {
  const deletedApplications: unknown[] = [];
  const deletedDocuments: unknown[] = [];
  const updatedApplications: Row[] = [];
  const removedPaths: string[][] = [];
  const from = vi.fn((table: string) => {
    const sourceRows = table === "applications" ? data.applications : data.documents;
    let rows: Row[] = sourceRows.map((row) => ({ user_id: "user-1", ...row }));
    const filters: Array<(row: Row) => boolean> = [];
    const builder = {
      select: () => builder,
      eq: (column: string, value: unknown) => {
        filters.push((row) => row[column] === value);
        return builder;
      },
      order: () => builder,
      update: (patch: Row) => {
        const updateBuilder = {
          eq: (column: string, value: unknown) => {
            updatedApplications.push(patch);
            filters.push((row) => row[column] === value);
            void value;
            return updateBuilder;
          },
          then: (resolve: (value: Result) => unknown) => Promise.resolve({ data: null, error: null }).then(resolve),
        };
        return updateBuilder;
      },
      delete: () => {
        const deleteBuilder = {
          eq: (column: string, value: unknown) => {
            filters.push((row) => row[column] === value);
            return deleteBuilder;
          },
          in: (column: string, values: unknown[]) => {
            const ids = new Set(values);
            const matching = rows.filter(
              (row) => ids.has(row[column]) && filters.every((filter) => filter(row)),
            );
            if (table === "applications") deletedApplications.push(...matching.map((row) => row["id"]));
            else deletedDocuments.push(...matching.map((row) => row["id"]));
            return Promise.resolve({ error: null });
          },
        };
        return deleteBuilder;
      },
      then: (resolve: (value: Result) => unknown) => {
        const filtered = rows.filter((row) => filters.every((filter) => filter(row)));
        void rows;
        rows = filtered;
        return Promise.resolve({ data: filtered, error: null }).then(resolve);
      },
    };
    return builder;
  });
  const storage = {
    from: () => ({
      remove: async (paths: string[]) => {
        removedPaths.push(paths);
        return { error: null };
      },
    }),
  };
  return {
    client: { from, storage } as unknown as SupabaseClient,
    deletedApplications,
    deletedDocuments,
    updatedApplications,
    removedPaths,
  };
}

describe("duplicate draft and Vault repair", () => {
  it("removes older duplicate drafts and generated files but keeps a submitted row and user files", async () => {
    const fake = fakeSupabase({
      applications: [
        {
          id: "old-draft",
          grant_id: "business-freedom",
          status: "draft",
          narrative: "",
          created_at: "2026-12-18T00:00:00Z",
        },
        {
          id: "new-draft",
          grant_id: "business-freedom",
          status: "draft",
          narrative: "Newest draft text",
          created_at: "2026-12-20T06:13:00Z",
        },
        {
          id: "submitted-row",
          grant_id: "promise",
          status: "submitted::CONF-1",
          narrative: "Submitted text",
          created_at: "2026-12-19T00:00:00Z",
        },
        {
          id: "other-draft",
          grant_id: "promise",
          status: "draft",
          narrative: "Duplicate draft",
          created_at: "2026-12-18T00:00:00Z",
        },
      ],
      documents: [
        {
          id: "doc-old",
          grant_id: "business-freedom",
          file_name: "Mercer - Business Freedom.txt",
          storage_path: "u/old.txt",
          category_tag: "generated",
          created_at: "2026-12-18T00:00:00Z",
        },
        {
          id: "doc-new",
          grant_id: "business-freedom",
          file_name: "Mercer - Business Freedom.txt",
          storage_path: "u/new.txt",
          category_tag: "generated",
          created_at: "2026-12-20T06:13:00Z",
        },
        {
          id: "w9",
          grant_id: "business-freedom",
          file_name: "W-9.pdf",
          storage_path: "u/w9.pdf",
          category_tag: "legal_tax",
          created_at: "2026-12-18T00:00:00Z",
        },
        {
          id: "w9-copy",
          grant_id: "business-freedom",
          file_name: "W-9.pdf",
          storage_path: "u/w9-copy.pdf",
          category_tag: "legal_tax",
          created_at: "2026-12-20T00:00:00Z",
        },
      ],
    });

    const result = await repairGrantDuplicatesForUser(fake.client, "user-1");

    expect(result.removedApplications).toBe(2);
    expect(fake.deletedApplications).toEqual(["old-draft", "other-draft"]);
    expect(result.removedDocuments).toBe(1);
    expect(fake.deletedDocuments).toEqual(["doc-old"]);
    expect(fake.removedPaths).toEqual([["u/old.txt"]]);
  });

  it("returns the surviving application id for one grant", async () => {
    const fake = fakeSupabase({
      applications: [
        {
          id: "old",
          grant_id: "grant-a",
          status: "draft",
          narrative: "Old",
          created_at: "2026-12-18T00:00:00Z",
        },
        {
          id: "new",
          grant_id: "grant-a",
          status: "draft",
          narrative: "New",
          created_at: "2026-12-20T00:00:00Z",
        },
      ],
      documents: [],
    });
    const result = await repairGrantDuplicatesForUser(fake.client, "user-1", "grant-a");
    expect(result.applicationId).toBe("new");
  });
});
