#!/usr/bin/env node
// Refuse to build a Worker bundle without the two public Supabase values.
// A build without them produces the exact "missing Supabase configuration" page
// that is currently live, so the deploy path fails before it can publish it.
import { existsSync, readFileSync } from "node:fs";

function readEnvFile(path) {
  if (!existsSync(path)) return {};
  const values = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!match) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[match[1]] = value;
  }
  return values;
}

const env = { ...readEnvFile(".env"), ...readEnvFile(".env.local"), ...process.env };
const required = ["VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY"];
const missing = required.filter((name) => !String(env[name] ?? "").trim());

if (missing.length > 0) {
  console.error(`Refusing to deploy without ${missing.join(" and ")}.`);
  console.error(
    'A bundle built without them serves "This deployment is missing its Supabase configuration".',
  );
  console.error("Add them to .env.local (or the environment) and run again.");
  process.exit(1);
}

const url = String(env.VITE_SUPABASE_URL).trim();
if (!/^https:\/\/[a-z0-9]+\.supabase\.co\/?$/.test(url)) {
  console.error(
    `VITE_SUPABASE_URL must be the project base URL (https://<ref>.supabase.co), not ${url}.`,
  );
  process.exit(1);
}

const key = String(env.VITE_SUPABASE_PUBLISHABLE_KEY).trim();
if (key.startsWith("sb_secret_") || key.length < 20) {
  console.error(
    "VITE_SUPABASE_PUBLISHABLE_KEY must be the public publishable key, not a secret key.",
  );
  process.exit(1);
}

console.log("Build variables present: VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.");
