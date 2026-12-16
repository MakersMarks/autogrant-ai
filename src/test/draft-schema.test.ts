import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationDir = path.join(process.cwd(), "supabase/migrations");
const migrations = readdirSync(migrationDir)
  .filter((file) => file.endsWith(".sql"))
  .sort()
  .map((file) => readFileSync(path.join(migrationDir, file), "utf8"));
const schema = migrations.join("\n");
const creation = migrations.find((sql) => sql.includes("CREATE TABLE public.draft_jobs")) ?? "";

function latestPolicy(table: string): string {
  const statements = schema.split(";");
  return (
    statements
      .filter((sql) => /(?:CREATE|ALTER) POLICY/.test(sql) && sql.includes(`ON public.${table}`))
      .at(-1) ?? ""
  );
}

describe("resumable drafting schema", () => {
  it("defaults jobs to queued with an empty JSON attempts array", () => {
    expect(creation).toMatch(/status text DEFAULT 'queued'/);
    expect(creation).toMatch(/attempts jsonb DEFAULT '\[\]'::jsonb/);
  });

  it("requires program JSON and permits an optional manifest", () => {
    expect(creation).toContain("program jsonb NOT NULL");
    expect(creation).toMatch(/manifest jsonb\s*,/);
  });

  it("defaults sections to pending and persists lease and model fields", () => {
    expect(creation).toContain("status text DEFAULT 'pending'");
    expect(creation).toContain("lease_owner text");
    expect(creation).toContain("lease_expires_at timestamptz");
    expect(creation).toContain("model text");
  });

  it("removes sections with their job and prevents duplicate job/index pairs", () => {
    expect(creation).toContain(
      "job_id uuid NOT NULL REFERENCES public.draft_jobs(id) ON DELETE CASCADE",
    );
    expect(creation).toContain("UNIQUE (job_id, idx)");
  });

  it("links job ownership through the public profile", () => {
    expect(creation).toContain(
      "user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE",
    );
    expect(creation).toContain("CREATE INDEX draft_jobs_user_id_idx ON public.draft_jobs(user_id)");
  });

  it("checks job ownership for both reads and writes", () => {
    const policy = latestPolicy("draft_jobs");
    expect(policy).toMatch(/USING\s*\([\s\S]*auth\.uid\(\)\) = user_id/);
    expect(policy).toMatch(/WITH CHECK\s*\([\s\S]*auth\.uid\(\)\) = user_id/);
  });

  it("checks parent ownership for both section reads and reassignment", () => {
    const policy = latestPolicy("draft_sections");
    expect(policy).toMatch(
      /USING[\s\S]*job\.id = draft_sections\.job_id AND job\.user_id = \(SELECT auth\.uid\(\)\)/,
    );
    expect(policy).toMatch(
      /WITH CHECK[\s\S]*job\.id = draft_sections\.job_id AND job\.user_id = \(SELECT auth\.uid\(\)\)/,
    );
  });

  it.each(["draft_jobs", "draft_sections"])(
    "restricts %s to permanent authenticated owners and grants service access",
    (table) => {
      expect(creation).toContain(
        `GRANT SELECT, INSERT, UPDATE, DELETE ON public.${table} TO authenticated`,
      );
      expect(creation).toContain(`GRANT ALL ON public.${table} TO service_role`);
      expect(creation).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY`);
      expect(creation).toMatch(new RegExp(`ON public\\.${table}\\s+FOR ALL TO authenticated`));
      expect(latestPolicy(table).match(/is_anonymous/g)).toHaveLength(2);
      expect(schema).toContain(
        "REVOKE ALL ON TABLE public.draft_jobs, public.draft_sections FROM anon, PUBLIC",
      );
    },
  );

  it.each(["draft_jobs", "draft_sections"])("refreshes %s updated_at automatically", (table) => {
    expect(creation).toContain(
      `CREATE TRIGGER ${table}_updated_at\n  BEFORE UPDATE ON public.${table}`,
    );
    expect(creation).toContain("NEW.updated_at = now()");
  });
});
