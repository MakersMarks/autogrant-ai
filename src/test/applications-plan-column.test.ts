import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationDir = path.join(process.cwd(), "supabase/migrations");
const migrations = readdirSync(migrationDir)
  .filter((file) => file.endsWith(".sql"))
  .sort()
  .map((file) => readFileSync(path.join(migrationDir, file), "utf8"));
const schema = migrations.join("\n");
const planMigration = migrations.find((sql) => sql.includes("ADD COLUMN IF NOT EXISTS plan")) ?? "";

describe("applications plan column", () => {
  it("adds plan as required JSON defaulting to an empty object", () => {
    expect(planMigration).toContain("ALTER TABLE public.applications");
    expect(planMigration).toContain(
      "ADD COLUMN IF NOT EXISTS plan jsonb NOT NULL DEFAULT '{}'::jsonb",
    );
  });

  it("leaves the owner-only application access rules untouched", () => {
    expect(schema).not.toMatch(/(?:CREATE|ALTER|DROP) POLICY[\s\S]*ON public\.applications/);
  });
});
