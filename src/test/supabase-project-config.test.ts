import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// vitest runs from the project root, and import.meta.url is not a file URL under jsdom.
const projectRoot = process.cwd();
const envPath = path.join(projectRoot, ".env");
const configPath = path.join(projectRoot, "supabase/config.toml");

function readEnvValue(name: string): string {
  const text = readFileSync(envPath, "utf8");
  const match = new RegExp(`^${name}=(.*)$`, "m").exec(text);
  return (match?.[1] ?? "").replace(/^"|"$/g, "").trim();
}

function readConfigProjectId(): string {
  const text = readFileSync(configPath, "utf8");
  return /^project_id\s*=\s*"([^"]+)"/m.exec(text)?.[1] ?? "";
}

// Sign-in broke because .env and supabase/config.toml named a Supabase project
// that no longer exists, while the crawler used a live one. These checks make
// that drift fail in the test suite instead of in the browser.
describe.skipIf(!existsSync(envPath))("Supabase project wiring", () => {
  it("names a real project id in supabase/config.toml, not a placeholder", () => {
    expect(readConfigProjectId()).toMatch(/^[a-z0-9]{20}$/);
  });

  it("points every configured URL at that project", () => {
    const projectId = readConfigProjectId();
    for (const name of ["SUPABASE_URL", "VITE_SUPABASE_URL"]) {
      expect(readEnvValue(name), name).toBe(`https://${projectId}.supabase.co`);
    }
  });

  it("uses the same project id in every variable", () => {
    const projectId = readConfigProjectId();
    for (const name of ["SUPABASE_PROJECT_ID", "VITE_SUPABASE_PROJECT_ID"]) {
      expect(readEnvValue(name), name).toBe(projectId);
    }
  });

  it("keeps only publishable keys in this tracked, browser-facing file", () => {
    for (const name of ["SUPABASE_PUBLISHABLE_KEY", "VITE_SUPABASE_PUBLISHABLE_KEY"]) {
      const value = readEnvValue(name);
      expect(value.length, name).toBeGreaterThan(20);
      expect(value.startsWith("sb_secret_"), name).toBe(false);
      expect(value, name).not.toMatch(/^eyJ/); // no service-role JWT
    }
  });
});
