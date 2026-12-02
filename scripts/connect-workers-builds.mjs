#!/usr/bin/env node
// Connect makersmarks-autogrant-ai to MakersMarks/autogrant-ai in Cloudflare
// Workers Builds. This is the API equivalent of the dashboard's
// Worker > Settings > Builds > Connect form. It also sets the public Supabase
// build variables when they are in the environment or .env files, so a build
// made right after connecting can reach Supabase.
//
// It is safe to re-run: when the settings already match it changes nothing and
// says so, and when they differ it sends only the sections that changed.
//
//   npm run connect:builds
//   npm run connect:builds -- --dry-run
//
// The Workers Builds API needs a *user-owned* Cloudflare API token (My Profile >
// API Tokens) with "Workers Builds Configuration: Edit" and "Workers Scripts:
// Read" on this account. Account-owned tokens are rejected with "Invalid token",
// and a build token is a deploy credential, not an API credential.
//
// Exit codes: 0 connected or already correct, 1 a Cloudflare/GitHub request
// failed, 2 local configuration is incomplete.
import { existsSync, readFileSync } from "node:fs";
import process from "node:process";
import { pathToFileURL } from "node:url";

const API = "https://api.cloudflare.com/client/v4";
const WORKER = "makersmarks-autogrant-ai";
const REPOSITORY = "MakersMarks/autogrant-ai";
const BRANCH = "main";
const BUILD_TOKEN_NAME = "autogrant-ai build token";
const BUILD_COMMAND = "npm run build";
const DEPLOY_COMMAND = "npx wrangler deploy";
const ROOT_DIRECTORY = "/";
// Workers Builds inlines these into the client bundle. Keep in sync with
// scripts/check-deploy-current.mjs, which needs the same values to compare hashes.
const BUILD_VARIABLES = ["VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY"];
// Vite loads these itself; reading them here is only to get the values into the
// Cloudflare build configuration. Later files win, as they do in Vite.
const ENV_FILES = [".env", ".env.local", ".env.production", ".env.production.local"];

// Cloudflare normalizes some repository IDs in responses (a repo ID can come
// back as the repo name), so identity is checked by the fields it round-trips.
const MANAGED_FIELDS = [
  ["git_repository.provider_type", "git_repository", "Git provider"],
  ["git_repository.provider_account_name", "git_repository", "GitHub account"],
  ["git_repository.repo_name", "git_repository", "Repository"],
  ["git_repository.branch", "git_repository", "Production branch"],
  ["production_settings.build_command", "production_settings", "Build command"],
  ["production_settings.deploy_command", "production_settings", "Deploy command"],
  ["production_settings.root_directory", "production_settings", "Root directory"],
  ["production_settings.build_token_uuid", "production_settings", "Build token"],
];

class CommandError extends Error {
  constructor(message, exitCode = 1) {
    super(message);
    this.exitCode = exitCode;
  }
}

function fail(message, exitCode = 1) {
  throw new CommandError(message, exitCode);
}

function usage() {
  console.log(`Usage: npm run connect:builds [-- --dry-run]

Connects ${WORKER} to ${REPOSITORY} (branch ${BRANCH}) in Cloudflare Workers
Builds, and sets the Supabase build variables found in the environment or
.env files:
  ${BUILD_VARIABLES.join(", ")}

Without them the connection still works, but the next build serves the
"missing Supabase configuration" page.

  --dry-run   Check the token and print the request without changing anything.

Needs a user-owned Cloudflare API token (My Profile > API Tokens) with Workers
Builds Configuration: Edit and Workers Scripts: Read. Account-owned tokens are
rejected by the Builds API.

Exit codes: 0 connected or already correct, 1 request failed, 2 local setup
incomplete.`);
}

function parseArgs(argv) {
  const options = { dryRun: false, help: false };
  for (const argument of argv) {
    if (argument === "--help" || argument === "-h") options.help = true;
    else if (argument === "--dry-run") options.dryRun = true;
    else fail(`Unknown argument: ${argument}`, 2);
  }
  return options;
}

function readEnvFiles() {
  const values = {};
  for (const file of ENV_FILES) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
      if (!match || line.trimStart().startsWith("#")) continue;
      const value = match[2].replace(/^(['"])(.*)\1$/, "$2");
      if (value !== "") values[match[1]] = value;
    }
  }
  return values;
}

function readBuildVariables(env) {
  const values = {};
  const missing = [];
  for (const name of BUILD_VARIABLES) {
    const value = (env[name] ?? "").trim();
    if (value === "") missing.push(name);
    else values[name] = value;
  }
  return { values, missing };
}

function describeApiError(status, payload, text) {
  const errors = Array.isArray(payload?.errors) ? payload.errors : [];
  const details = errors
    .map((error) =>
      [error.message, error.code ? `(code ${error.code})` : null].filter(Boolean).join(" "),
    )
    .join("; ");
  return details || (text ?? "").trim().slice(0, 200) || `HTTP ${status}`;
}

function authHint(status, accountId, details) {
  if (status !== 401 && status !== 403 && !/invalid token/i.test(details)) return "";
  return [
    "",
    "",
    "Workers Builds needs a user-owned API token (dash.cloudflare.com/profile/api-tokens)",
    "with Workers Builds Configuration: Edit and Workers Scripts: Read, limited to",
    `account ${accountId}. Account-owned tokens are rejected by the Builds API.`,
  ].join("\n");
}

function createApi(token, accountId) {
  return async function request(path, { method = "GET", body, allowNotFound = false } = {}) {
    let response;
    try {
      response = await fetch(`${API}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      fail(`Could not reach the Cloudflare API: ${error.message}`);
    }
    const text = await response.text();
    let payload = null;
    try {
      payload = JSON.parse(text);
    } catch {
      // Cloudflare can answer an unknown route with HTML, not JSON.
    }
    if (allowNotFound && response.status === 404) return null;
    if (!response.ok || payload?.success === false) {
      const details = describeApiError(response.status, payload, text);
      const error = new CommandError(
        `Cloudflare ${method} ${path} failed: ${details}` +
          authHint(response.status, accountId, details),
      );
      error.status = response.status;
      throw error;
    }
    return payload?.result ?? null;
  };
}

async function resolveWorkerTag(request, accountId) {
  const scripts = await request(`/accounts/${accountId}/workers/scripts?per_page=100`);
  const worker = (Array.isArray(scripts) ? scripts : []).find((script) => script.id === WORKER);
  if (!worker?.tag) fail(`Worker ${WORKER} is not in account ${accountId}.`, 2);
  return worker.tag;
}

async function resolveBuildToken(request, accountId, name) {
  const tokens = await request(`/accounts/${accountId}/builds/tokens`);
  const list = Array.isArray(tokens) ? tokens : Array.isArray(tokens?.tokens) ? tokens.tokens : [];
  const matches = list.filter((token) => token.build_token_name === name);
  if (matches.length === 1) return matches[0].build_token_uuid;
  if (matches.length > 1) {
    fail(`More than one build token is named "${name}"; rename or remove the duplicates.`, 2);
  }
  const names = list.map((token) => token.build_token_name).filter(Boolean);
  fail(
    [
      `No build token named "${name}" in account ${accountId}.`,
      names.length > 0
        ? `Existing tokens: ${names.join(", ")}.`
        : "No build tokens exist; create one under Settings > Builds.",
    ].join("\n"),
    2,
  );
}

async function resolveGithubRepository(env) {
  const headers = {
    accept: "application/vnd.github+json",
    "user-agent": "autogrant-connect-builds",
  };
  if (env.GITHUB_TOKEN) headers.authorization = `Bearer ${env.GITHUB_TOKEN}`;
  let response;
  try {
    response = await fetch(`https://api.github.com/repos/${REPOSITORY}`, {
      headers,
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    fail(`Could not reach api.github.com: ${error.message}`);
  }
  if (!response.ok) {
    fail(`GitHub answered HTTP ${response.status} for ${REPOSITORY}.`);
  }
  const repository = await response.json();
  if (repository.full_name?.toLowerCase() !== REPOSITORY.toLowerCase()) {
    fail(
      `GitHub redirected ${REPOSITORY} to ${repository.full_name}; check the repository name.`,
      2,
    );
  }
  if (!repository.id || !repository.owner?.id || !repository.owner?.login || !repository.name) {
    fail(`GitHub did not return IDs for ${REPOSITORY}.`);
  }
  return {
    id: String(repository.id),
    name: String(repository.name),
    ownerId: String(repository.owner.id),
    ownerName: String(repository.owner.login),
  };
}

export function buildConfiguration({ scriptTag, repository, buildTokenUuid, buildVariables }) {
  const environmentVariables = Object.fromEntries(
    Object.entries(buildVariables).map(([name, value]) => [name, { value, is_secret: false }]),
  );
  return {
    script_tag: scriptTag,
    git_repository: {
      provider_type: "github",
      provider_account_id: repository.ownerId,
      provider_account_name: repository.ownerName,
      repo_id: repository.id,
      repo_name: repository.name,
      branch: BRANCH,
    },
    production_settings: {
      build_command: BUILD_COMMAND,
      deploy_command: DEPLOY_COMMAND,
      root_directory: ROOT_DIRECTORY,
      build_token_uuid: buildTokenUuid,
      ...(Object.keys(environmentVariables).length > 0
        ? { environment_variables: environmentVariables }
        : {}),
    },
    previews_enabled: false,
  };
}

function valueAt(object, path) {
  return path.split(".").reduce((value, key) => value?.[key], object);
}

// Cloudflare does not echo every field exactly as it was sent: a blank root
// directory means "/", and it may normalize GitHub names or omit the token UUID.
// Only differences that matter should trigger a PATCH or a failed read-back.
function fieldsMatch(existing, path, current, next) {
  if (path === "git_repository.provider_account_name" || path === "git_repository.repo_name") {
    return String(current ?? "").toLowerCase() === String(next ?? "").toLowerCase();
  }
  if (path === "production_settings.root_directory") {
    const root = (value) => (value === undefined || value === null || value === "" ? "/" : value);
    return root(current) === root(next);
  }
  if (path === "production_settings.build_token_uuid" && (current == null || current === "")) {
    const name = existing?.production_settings?.build_token_name;
    return !name || String(name) === BUILD_TOKEN_NAME;
  }
  return String(current ?? "") === String(next ?? "");
}

export function configurationChanges(existing, desired) {
  const changes = [];
  for (const [path, section, label] of MANAGED_FIELDS) {
    const current = valueAt(existing, path);
    const next = valueAt(desired, path);
    if (!fieldsMatch(existing, path, current, next)) {
      changes.push({ section, label, current, next });
    }
  }
  // Preview builds are set only when the connection is created. Leaving them out
  // here means a later run never turns off previews enabled in the dashboard.
  const existingVariables = existing?.production_settings?.environment_variables ?? {};
  const desiredVariables = desired.production_settings.environment_variables ?? {};
  for (const [name, variable] of Object.entries(desiredVariables)) {
    const current = existingVariables[name];
    const currentValue = typeof current === "string" ? current : current?.value;
    const masked = typeof currentValue === "string" && /^\*+$/.test(currentValue);
    if (!current || (!masked && currentValue !== variable.value)) {
      changes.push({
        section: "environment_variables",
        label: `Build variable ${name}`,
        current: current ? "set" : null,
        next: "set",
      });
    }
  }
  return changes;
}

function buildPatch(changes, desired) {
  const sections = new Set(changes.map((change) => change.section));
  const patch = {};
  if (sections.has("git_repository")) patch.git_repository = desired.git_repository;
  const settings = {};
  if (sections.has("production_settings")) {
    Object.assign(settings, {
      build_command: desired.production_settings.build_command,
      deploy_command: desired.production_settings.deploy_command,
      root_directory: desired.production_settings.root_directory,
      build_token_uuid: desired.production_settings.build_token_uuid,
    });
  }
  if (sections.has("environment_variables")) {
    settings.environment_variables = desired.production_settings.environment_variables;
  }
  if (Object.keys(settings).length > 0) patch.production_settings = settings;
  return patch;
}

function redact(configuration) {
  return JSON.parse(
    JSON.stringify(configuration, (key, value) => (key === "value" ? "<set>" : value)),
  );
}

function printable(value) {
  return value === null || value === undefined || value === "" ? "-" : String(value);
}

function pad(value, width) {
  return String(value).padEnd(width);
}

function printSummary({ accountId, tag, variableNames }) {
  console.log("");
  console.log(`Cloudflare Workers Builds for ${WORKER}`);
  console.log(`  account    ${accountId}`);
  console.log(`  worker tag ${tag}`);
  console.log(`  repo       ${REPOSITORY} @ ${BRANCH}`);
  console.log(`  build      ${BUILD_COMMAND}`);
  console.log(`  deploy     ${DEPLOY_COMMAND}`);
  console.log(`  root       ${ROOT_DIRECTORY}`);
  console.log(`  token      ${BUILD_TOKEN_NAME}`);
  console.log(
    `  variables  ${
      variableNames.length > 0
        ? `${variableNames.join(", ")} (public, inlined at build time)`
        : "none (the build will show the configuration page)"
    }`,
  );
}

function printChanges(changes) {
  const labelWidth = Math.max(...changes.map((change) => change.label.length)) + 2;
  console.log("");
  console.log("The Worker's existing build settings differ:");
  for (const change of changes) {
    console.log(
      `  ${pad(change.label, labelWidth)}${printable(change.current)} -> ${printable(change.next)}`,
    );
  }
}

function printNextSteps({ variablesConfigured }) {
  console.log("");
  console.log("Next:");
  console.log(`  Push any commit to ${BRANCH} to start a build. With nothing to push:`);
  console.log("    git commit --allow-empty -m 'Trigger Workers build' && git push");
  if (!variablesConfigured) {
    console.log("  Then add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to .env.local,");
    console.log("  re-run `npm run connect:builds`, and push again: the current build will");
    console.log("  serve the missing-configuration page.");
  }
  console.log(
    "  Once the build succeeds, run `npm run check:deploy` to confirm the site is current.",
  );
}

async function readConfiguration(request, accountId, tag) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const configuration = await request(`/accounts/${accountId}/builds/workers/${tag}`, {
      allowNotFound: true,
    });
    if (configuration) return configuration;
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  return null;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    usage();
    return 0;
  }
  if (!existsSync("package.json") || !existsSync("wrangler.jsonc")) {
    fail("Run this from the repository root (package.json and wrangler.jsonc are missing).", 2);
  }

  const env = { ...readEnvFiles(), ...process.env };
  const accountId = (env.CLOUDFLARE_ACCOUNT_ID ?? "").trim();
  // Editing Builds needs an Edit token. Keep the read-only token as a fallback
  // so --dry-run can still inspect the current configuration on this machine.
  const token = (env.CLOUDFLARE_API_TOKEN ?? env.CLOUDFLARE_READ_TOKEN ?? "").trim();
  if (accountId === "") fail("CLOUDFLARE_ACCOUNT_ID is not set (environment or .env.local).", 2);
  if (token === "") {
    fail(
      "CLOUDFLARE_API_TOKEN (or CLOUDFLARE_READ_TOKEN) is not set in the environment or .env.local.",
      2,
    );
  }
  if (!/^[0-9a-f]{32}$/i.test(accountId)) {
    fail("CLOUDFLARE_ACCOUNT_ID is not a 32-character account ID.", 2);
  }
  const { values: buildVariables, missing } = readBuildVariables(env);
  if (missing.length > 0) {
    console.warn(`Warning: ${missing.join(" and ")} not found in the environment or .env files.`);
    console.warn("Continuing without them; a build will serve the missing-configuration page.");
    console.warn("Add them to .env.local and run this again to set them.");
  }

  const request = createApi(token, accountId);
  const verification = await request("/user/tokens/verify");
  if (verification?.status !== "active") {
    fail(`Cloudflare reports the token as ${verification?.status ?? "unusable"}.`);
  }

  const tag = await resolveWorkerTag(request, accountId);
  const buildTokenUuid = await resolveBuildToken(request, accountId, BUILD_TOKEN_NAME);
  const repository = await resolveGithubRepository(env);
  const desired = buildConfiguration({
    scriptTag: tag,
    repository,
    buildTokenUuid,
    buildVariables,
  });
  const variableNames = Object.keys(buildVariables);

  printSummary({ accountId, tag, variableNames });

  const existing = await request(`/accounts/${accountId}/builds/workers/${tag}`, {
    allowNotFound: true,
  });

  if (!existing) {
    if (options.dryRun) {
      console.log("");
      console.log("Dry run: the Worker has no build configuration. Cloudflare would receive:");
      console.log(JSON.stringify(redact(desired), null, 2));
      return 0;
    }
    await request(`/accounts/${accountId}/builds/workers`, { method: "POST", body: desired });
    console.log("");
    console.log(`Connected ${WORKER} to ${REPOSITORY}.`);
    const created = await readConfiguration(request, accountId, tag);
    if (!created) {
      console.log("Cloudflare accepted the connection but does not report it back yet.");
      console.log("Re-run `npm run connect:builds -- --dry-run` in a minute to confirm.");
      return 0;
    }
    const remaining = configurationChanges(created, desired);
    if (remaining.length > 0) {
      printChanges(remaining);
      fail("Cloudflare accepted the connection but reports different settings.", 1);
    }
    console.log("Verified: the stored settings match this request.");
  } else {
    const changes = configurationChanges(existing, desired);
    if (changes.length === 0) {
      console.log("");
      console.log("Already connected: every setting already matches this request.");
      printNextSteps({ variablesConfigured: missing.length === 0 });
      return 0;
    }

    printChanges(changes);
    const patch = buildPatch(changes, desired);
    if (options.dryRun) {
      console.log("");
      console.log("Dry run: no changes made. Cloudflare would receive:");
      console.log(JSON.stringify(redact(patch), null, 2));
      return 0;
    }
    await request(`/accounts/${accountId}/builds/workers/${tag}`, { method: "PATCH", body: patch });
    const updated = await readConfiguration(request, accountId, tag);
    if (!updated) {
      console.log("");
      console.log("Cloudflare accepted the update but does not report the settings back yet.");
      console.log("Re-run `npm run connect:builds -- --dry-run` in a minute to confirm.");
      return 0;
    }
    const remaining = configurationChanges(updated, desired);
    if (remaining.length > 0) {
      printChanges(remaining);
      fail("Cloudflare accepted the update but reports different settings.", 1);
    }
    console.log("");
    console.log("Updated: the stored settings now match this request.");
  }

  printNextSteps({ variablesConfigured: missing.length === 0 });
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      console.error(`\n${error.message}`);
      process.exitCode = error.exitCode ?? 1;
    });
}
