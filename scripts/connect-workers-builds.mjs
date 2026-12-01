#!/usr/bin/env node
// Connect makersmarks-autogrant-ai to MakersMarks/autogrant-ai in Cloudflare
// Workers Builds. This is the API equivalent of the dashboard's
// Worker > Settings > Builds > Connect form, and it sets the two public
// Supabase build variables in the same request so the first build is usable.
//
// It is safe to re-run: when the settings already match it changes nothing and
// says so, and when they differ it sends only the sections that changed.
//
//   npm run connect:builds
//   npm run connect:builds -- --dry-run
//   npm run connect:builds -- --build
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
// The Worker's immutable tag. Used only when the token cannot list scripts,
// because Workers Scripts: Read is a separate permission from Workers Builds.
const KNOWN_TAG = "494ba563d43b4eb388aaaf51dfa96dc3";
const BUILD_COMMAND = "npm run build";
const DEPLOY_COMMAND = "npx wrangler deploy";
const ROOT_DIRECTORY = "/";
// Workers Builds inlines these into the client bundle. Keep in sync with
// scripts/check-deploy-current.mjs, which needs the same values to compare hashes.
const BUILD_VARIABLES = ["VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY"];
// Vite loads these itself; reading them here is only to get the values into the
// Cloudflare build configuration. Same files the deploy check reads.
const ENV_FILES = [".env", ".env.local", ".env.production", ".env.production.local"];

const MANAGED_FIELDS = [
  ["git_repository.provider_type", "git_repository", "Git provider"],
  ["git_repository.provider_account_id", "git_repository", "GitHub account ID"],
  ["git_repository.provider_account_name", "git_repository", "GitHub account"],
  ["git_repository.repo_id", "git_repository", "Repository ID"],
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
  console.log(`Usage: npm run connect:builds [-- --dry-run] [-- --build]

Connects ${WORKER} to ${REPOSITORY} (branch ${BRANCH}) in Cloudflare Workers
Builds and sets these build variables from the environment or .env files:
  ${BUILD_VARIABLES.join(", ")}

  --dry-run             Check the token and print the request without changing anything.
  --build               Start a build on ${BRANCH} after connecting.
  --tag <worker-tag>    Worker tag to configure. Default: ${KNOWN_TAG}
                        The script checks it against Cloudflare when it can list Workers.
  --build-token <name>  Build token to use. Default: ${BUILD_TOKEN_NAME}

Needs a user-owned Cloudflare API token with Workers Builds Configuration: Edit
and Workers Scripts: Read. Account-owned tokens are rejected by the Builds API.

Exit codes: 0 connected or already correct, 1 request failed, 2 local setup
incomplete.`);
}

function parseArgs(argv) {
  const options = {
    dryRun: false,
    build: false,
    tag: KNOWN_TAG,
    buildTokenName: BUILD_TOKEN_NAME,
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--help" || argument === "-h") options.help = true;
    else if (argument === "--dry-run") options.dryRun = true;
    else if (argument === "--build") options.build = true;
    else if (argument === "--tag") {
      options.tag = (argv[index + 1] ?? "").trim();
      index += 1;
    } else if (argument === "--build-token") {
      options.buildTokenName = (argv[index + 1] ?? "").trim();
      index += 1;
    } else fail(`Unknown argument: ${argument}`, 2);
  }
  if (options.help) return options;
  if (!/^[0-9a-f]{32}$/i.test(options.tag)) {
    fail("--tag must be the Worker's 32-character tag.", 2);
  }
  if (options.buildTokenName === "") fail("--build-token needs a token name.", 2);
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
      if (value !== "") values[match[1]] ??= value;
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

async function resolveWorkerTag(request, accountId, expectedTag) {
  let scripts;
  try {
    scripts = await request(`/accounts/${accountId}/workers/scripts?per_page=100`);
  } catch (error) {
    if (error.status === 403 && expectedTag) {
      const reason = error.message.split("\n")[0];
      console.warn(`Warning: cannot list Workers with this token (${reason}).`);
      console.warn(`Continuing with the tag passed to --tag: ${expectedTag}`);
      return expectedTag;
    }
    throw error;
  }
  const worker = (Array.isArray(scripts) ? scripts : []).find((script) => script.id === WORKER);
  if (!worker?.tag) fail(`Worker ${WORKER} is not in account ${accountId}.`, 2);
  if (expectedTag && worker.tag !== expectedTag) {
    fail(`Worker ${WORKER} has tag ${worker.tag}, not ${expectedTag}.`, 2);
  }
  return worker.tag;
}

async function resolveBuildToken(request, accountId, name) {
  const tokens = await request(`/accounts/${accountId}/builds/tokens`);
  const list = Array.isArray(tokens) ? tokens : Array.isArray(tokens?.tokens) ? tokens.tokens : [];
  const matches = list.filter((token) => token.build_token_name === name);
  if (matches.length === 1) return matches[0].build_token_uuid;
  if (matches.length > 1) {
    fail(`More than one build token is named "${name}". Pass --build-token <name>.`, 2);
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
      environment_variables: environmentVariables,
    },
    previews_enabled: false,
  };
}

function valueAt(object, path) {
  return path.split(".").reduce((value, key) => value?.[key], object);
}

export function configurationChanges(existing, desired) {
  const changes = [];
  for (const [path, section, label] of MANAGED_FIELDS) {
    const current = valueAt(existing, path);
    const next = valueAt(desired, path);
    if (String(current ?? "") !== String(next ?? "")) {
      changes.push({ section, label, current, next });
    }
  }
  const previewsEnabled = existing?.previews_enabled === true;
  if (previewsEnabled !== desired.previews_enabled) {
    changes.push({
      section: "previews_enabled",
      label: "Preview builds",
      current: previewsEnabled ? "on" : "off",
      next: desired.previews_enabled ? "on" : "off",
    });
  }
  const existingVariables = existing?.production_settings?.environment_variables ?? {};
  for (const [name, variable] of Object.entries(
    desired.production_settings.environment_variables,
  )) {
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
  if (sections.has("previews_enabled")) patch.previews_enabled = desired.previews_enabled;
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

function printSummary({ accountId, tag, buildTokenName }) {
  console.log("");
  console.log(`Cloudflare Workers Builds for ${WORKER}`);
  console.log(`  account    ${accountId}`);
  console.log(`  worker tag ${tag}`);
  console.log(`  repo       ${REPOSITORY} @ ${BRANCH}`);
  console.log(`  build      ${BUILD_COMMAND}`);
  console.log(`  deploy     ${DEPLOY_COMMAND}`);
  console.log(`  root       ${ROOT_DIRECTORY}`);
  console.log(`  token      ${buildTokenName}`);
  console.log(`  variables  ${BUILD_VARIABLES.join(", ")} (public, inlined at build time)`);
  console.log("  previews   off");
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

function printNextSteps({ startedBuild }) {
  console.log("");
  if (startedBuild) {
    console.log(`Started a build on ${BRANCH}: ${startedBuild.build_uuid}`);
    console.log("Watch it under Workers & Pages > Deployments. When it succeeds, run:");
    console.log("  npm run check:deploy");
    return;
  }
  console.log("Next:");
  console.log(
    `  Push to ${BRANCH}, or run \`npm run connect:builds -- --build\` to start a build now.`,
  );
  console.log("  Then run `npm run check:deploy` to confirm the site serves that build.");
}

async function startBuild(request, accountId, tag) {
  let triggers = null;
  // A freshly created connection can take a moment to appear.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    triggers = await request(`/accounts/${accountId}/builds/workers/${tag}/triggers`);
    if (Array.isArray(triggers) && triggers.length > 0) break;
    if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 1_500));
  }
  const list = Array.isArray(triggers) ? triggers : [];
  const trigger =
    list.find((item) => (item.branch_includes ?? []).includes(BRANCH)) ??
    list.find((item) => !item.branch_includes?.length) ??
    list[0];
  if (!trigger?.trigger_uuid) {
    fail(
      [
        `Connected, but Cloudflare has no build trigger for ${WORKER} yet.`,
        `Push to ${BRANCH} to start the first build.`,
      ].join("\n"),
    );
  }
  return request(`/accounts/${accountId}/builds/triggers/${trigger.trigger_uuid}/builds`, {
    method: "POST",
    body: { branch: BRANCH },
  });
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
  const token = (env.CLOUDFLARE_API_TOKEN ?? "").trim();
  if (accountId === "") fail("CLOUDFLARE_ACCOUNT_ID is not set (environment or .env.local).", 2);
  if (token === "") fail("CLOUDFLARE_API_TOKEN is not set (environment or .env.local).", 2);
  if (!/^[0-9a-f]{32}$/i.test(accountId)) {
    fail("CLOUDFLARE_ACCOUNT_ID is not a 32-character account ID.", 2);
  }
  const { values: buildVariables, missing } = readBuildVariables(env);
  if (missing.length > 0) {
    fail(
      [
        `Missing build variable(s): ${missing.join(", ")}.`,
        "",
        "Cloudflare builds the client with these values inlined, so a build without",
        'them serves the "missing Supabase configuration" page. Put them in .env.local',
        "or pass them for one run:",
        `  ${missing.map((name) => `${name}=...`).join(" ")} npm run connect:builds`,
        "",
        "The publishable key is public and lives in Supabase under Project Settings >",
        "API keys; it is the same value the app already ships in its browser bundle.",
      ].join("\n"),
      2,
    );
  }

  const request = createApi(token, accountId);
  const verification = await request("/user/tokens/verify");
  if (verification?.status !== "active") {
    fail(`Cloudflare reports the token as ${verification?.status ?? "unusable"}.`);
  }

  const tag = await resolveWorkerTag(request, accountId, options.tag);
  const buildTokenUuid = await resolveBuildToken(request, options.buildTokenName ?? "");
  const repository = await resolveGithubRepository(env);
  const desired = buildConfiguration({
    scriptTag: tag,
    repository,
    buildTokenUuid,
    buildVariables,
  });

  printSummary({ accountId, tag, buildTokenName: options.buildTokenName });

  const existing = await request(`/accounts/${accountId}/builds/workers/${tag}`, {
    allowNotFound: true,
  });
  let startedBuild = null;

  if (!existing) {
    if (options.dryRun) {
      console.log("");
      console.log("Dry run: the Worker has no build configuration. Cloudflare would receive:");
      console.log(redact(desired));
      if (options.build) console.log("\nDry run: a build on main would be started afterwards.");
      return 0;
    }
    await request(`/accounts/${accountId}/builds/workers`, { method: "POST", body: desired });
    console.log("");
    console.log(`Connected ${WORKER} to ${REPOSITORY}.`);
    const created = await readConfiguration(request, accountId, tag);
    if (!created) {
      console.log("");
      console.log("Cloudflare accepted the connection but does not report it back yet.");
      console.log("Re-run `npm run connect:builds` in a minute to confirm the settings.");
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
      if (options.build && !options.dryRun) {
        startedBuild = await startBuild(request, accountId, tag);
      } else if (options.build) {
        console.log("Dry run: a build on main would be started.");
      }
      printNextSteps({ startedBuild });
      return 0;
    }

    printChanges(changes);
    const patch = buildPatch(changes, desired);
    if (options.dryRun) {
      console.log("");
      console.log("Dry run: no changes made. Cloudflare would receive:");
      console.log(redact(patch));
      if (options.build) console.log("\nDry run: a build on main would be started afterwards.");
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

  if (options.build) {
    startedBuild = await startBuild(request, accountId, tag);
  }
  printNextSteps({ startedBuild });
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
