#!/usr/bin/env node
// Answers one question: is the live Worker serving the current build of this
// checkout? (Uncommitted or unpushed work is what gets compared; the output says so.)
//
// It reproduces the deployed bundle from this checkout, then compares the hashed
// asset filenames in the live page's HTML with the names that build produced.
// Workers Builds installs dependencies from bun.lock; npm's tree produces
// different hashes, so the check must install with Bun before building or a
// healthy deploy is reported as stale. Vite hashes asset names from their
// contents, so a matching name means the deployed browser bundle was built from
// the same source, dependencies and Supabase build variables. Asset names do not
// cover server-only code, which leaves them unchanged. Every asset the page names
// is then requested, so HTML that is ahead of its files does not pass.
//
//   npm run check:deploy
//   npm run check:deploy -- --no-build
//   npm run check:deploy -- --url https://autogrant-ai.example.workers.dev
//
// Exit codes: 0 current, 1 stale, 2 the check could not run.
import { execFileSync, execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

const DEFAULT_URL = "https://makersmarks-autogrant-ai.jeremiahdaniels95.workers.dev";

// Workers Builds inlines these into the client bundle. A build without them
// produces different asset hashes (and a page that cannot talk to Supabase), so
// a comparison against a build that lacks them would always look stale.
const BUILD_VARIABLES = ["VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY"];
const ENV_FILES = [".env", ".env.local", ".env.production", ".env.production.local"];
const ASSET_DIR = path.join(".output", "public", "assets");
const BUILD_PROVENANCE = path.join(".output", "build-provenance.json");
const ASSET_REFERENCE = /\/assets\/([A-Za-z0-9._-]+\.(?:js|css))/g;
// The app entry this build always emits.
const CHUNKS = { entry: "index" };
// `index-DtECL7yV.js` -> key `index`; the hash is content-derived and always last.
const HASHED_NAME = /^(.+)-([A-Za-z0-9_-]{6,})\.(?:js|css)$/;
// Inlined by the Supabase client when the build has its public values. The bare
// `sb_publishable_` prefix also appears in the key-type check, so require a value.
const SUPABASE_CONFIGURATION = [
  /sb_publishable_[A-Za-z0-9_-]{10,}/,
  /https:\/\/[a-z0-9]{20}\.supabase\.co/,
];

function assetKey(fileName) {
  const match = HASHED_NAME.exec(fileName);
  return match ? match[1] : fileName;
}

function parseAssetReferences(html) {
  const names = new Set();
  for (const match of html.matchAll(ASSET_REFERENCE)) names.add(match[1]);
  return [...names].sort();
}

function compareAssets(liveNames, builtNames) {
  const builtByKey = new Map(builtNames.map((name) => [assetKey(name), name]));
  return liveNames.map((name) => {
    const fresh = builtByKey.get(assetKey(name)) ?? null;
    const status = fresh === null ? "missing" : fresh === name ? "current" : "stale";
    return { key: assetKey(name), live: name, fresh, status };
  });
}

function parseArgs(argv) {
  const options = { url: DEFAULT_URL, build: true, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--help" || argument === "-h") options.help = true;
    else if (argument === "--no-build") options.build = false;
    else if (argument === "--url") {
      options.url = argv[index + 1] ?? "";
      index += 1;
    } else if (argument.startsWith("--url=")) options.url = argument.slice("--url=".length);
    else throw new Error(`Unknown argument: ${argument}`);
  }
  if (!options.help) {
    const parsed = new URL(options.url);
    if (!/^https?:$/.test(parsed.protocol)) throw new Error("--url must be http(s)");
    options.url = parsed.href;
  }
  return options;
}

function usage() {
  console.log(`Usage: npm run check:deploy [-- --url <origin>] [-- --no-build]

Reproduces the deployed build from bun.lock (\`bun install --frozen-lockfile\`,
then \`bun run build\`) and compares the asset filenames it produces with the
ones the live page requests. npm-installed dependencies hash differently.

  --url <origin>  Site to check. Default: ${DEFAULT_URL}
  --no-build      Compare the existing .output instead of installing/building again.

Exit codes: 0 current, 1 stale, 2 the check could not run.`);
}

// Vite loads these files itself; reading them here only tells us whether the
// build will have the values Cloudflare builds with.
function readEnvFiles() {
  const values = {};
  for (const file of ENV_FILES) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
      if (!match || line.trimStart().startsWith("#")) continue;
      const value = match[2].replace(/^(['"])(.*)\1$/, "$2");
      // Later files win, matching Vite's own precedence (.env.local over .env).
      if (value !== "") values[match[1]] = value;
    }
  }
  return values;
}

function describeCheckout() {
  const run = (args) => execFileSync("git", args, { encoding: "utf8" }).trim();
  let branch;
  let head;
  try {
    branch = run(["rev-parse", "--abbrev-ref", "HEAD"]);
    head = run(["rev-parse", "--short", "HEAD"]);
  } catch {
    return null;
  }
  const notes = [];
  if (run(["status", "--porcelain"]) !== "") notes.push("uncommitted changes");
  try {
    if (run(["rev-parse", "origin/main"]) !== run(["rev-parse", "HEAD"])) {
      notes.push("not at origin/main");
    }
  } catch {
    // No origin/main to compare with; the commit label is still useful.
  }
  return { label: `${branch} @ ${head}`, notes };
}

function gitText(args) {
  try {
    return execFileSync("git", args, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  } catch {
    return "";
  }
}

function lockfileFingerprint() {
  const lockfile = existsSync("bun.lock") ? "bun.lock" : "package-lock.json";
  return existsSync(lockfile)
    ? createHash("sha256").update(readFileSync(lockfile)).digest("hex")
    : "";
}

// HEAD, the working-tree status and the tracked diff identify the source state
// a build came from. This also covers uncommitted work, which the check compares.
function sourceFingerprint() {
  const hash = createHash("sha256");
  hash.update(
    [
      gitText(["rev-parse", "HEAD"]).trim(),
      gitText(["status", "--porcelain=v1"]),
      gitText(["diff", "HEAD", "--binary"]),
    ].join("\0"),
  );
  // git diff omits untracked files; hash their contents so an edit after the
  // stamp cannot be hidden by an unchanged path in git status.
  for (const file of gitText(["ls-files", "-z", "--others", "--exclude-standard"]).split("\0")) {
    if (!file) continue;
    hash.update(file);
    try {
      hash.update(readFileSync(file));
    } catch {
      hash.update("unreadable");
    }
  }
  return hash.digest("hex");
}

function buildVariablesHash(env) {
  const values = BUILD_VARIABLES.map((name) => `${name}\0${env[name] ?? ""}`).join("\0");
  return createHash("sha256").update(values).digest("hex");
}

function currentBuildStamp(packageManager, env) {
  return {
    packageManager,
    lockfile: packageManager === "bun" ? "bun.lock" : "package-lock.json",
    lockHash: lockfileFingerprint(),
    envHash: buildVariablesHash(env),
    sourceHash: sourceFingerprint(),
    builtAt: new Date().toISOString(),
  };
}

function writeBuildProvenance(stamp) {
  writeFileSync(BUILD_PROVENANCE, `${JSON.stringify(stamp, null, 2)}\n`);
}

function readBuildProvenance() {
  try {
    const value = JSON.parse(readFileSync(BUILD_PROVENANCE, "utf8"));
    if (!value || !["bun", "npm"].includes(value.packageManager)) return null;
    if (
      typeof value.lockHash !== "string" ||
      typeof value.envHash !== "string" ||
      typeof value.sourceHash !== "string"
    ) {
      return null;
    }
    return value;
  } catch {
    return null;
  }
}

function readBuiltAssets() {
  if (!existsSync(ASSET_DIR)) {
    throw new Error(
      `No build output at ${ASSET_DIR}. Run \`bun install --frozen-lockfile && bun run build\` first.`,
    );
  }
  return readdirSync(ASSET_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(?:js|css)$/.test(entry.name))
    .map((entry) => entry.name);
}

// A bundle built without the Supabase build variables still loads, then shows the
// missing-configuration page. Checking the served JavaScript catches that state
// even though the HTML itself looks normal.
// Names alone can come from HTML that is ahead of the assets (a partial rollout,
// or a missing assets binding). Retry once before calling an asset missing.
async function findUnservedAssets(names, baseUrl) {
  const probe = async (name) => {
    const url = new URL(`/assets/${name}`, baseUrl);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        let response = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(15_000) });
        if (response.status === 405 || response.status === 501) {
          response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
        }
        if (response.ok) return true;
      } catch {
        // Unreachable asset; the retry covers a deploy still rolling out.
      }
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 700));
    }
    return false;
  };
  const served = await Promise.all(names.map(probe));
  return names.filter((_, index) => !served[index]);
}

async function liveBundleHasSupabaseConfig(html, baseUrl) {
  const scripts = parseAssetReferences(html).filter((name) => name.endsWith(".js"));
  if (scripts.length === 0) return null;
  // The Supabase client is code-split into whichever chunk imports it, and that
  // is not always the routes chunk. Find it by its auth options instead of by
  // name: an unrelated chunk can carry the same literals, and only the chunk
  // that builds the client proves the values were inlined for it.
  for (const name of scripts) {
    try {
      const response = await fetch(new URL(`/assets/${name}`, baseUrl), {
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) continue;
      const bundle = await response.text();
      if (!bundle.includes("persistSession")) continue;
      // Every value is needed: a build with only the URL still throws.
      return SUPABASE_CONFIGURATION.every((pattern) => pattern.test(bundle));
    } catch {
      // Unreachable chunk; a deploy still rolling out is reported elsewhere.
    }
  }
  // The client chunk was not among the scripts; do not invent a warning.
  return null;
}

function pad(value, width) {
  return value.padEnd(width);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    usage();
    return 0;
  }

  const env = { ...readEnvFiles(), ...process.env };
  const missing = BUILD_VARIABLES.filter((name) => !env[name]);
  if (missing.length > 0) {
    console.error(
      [
        `Missing build variable(s): ${missing.join(", ")}.`,
        "",
        "Cloudflare Workers Builds builds main with these (Worker Settings > Build >",
        "Build variables and secrets). A build without them hashes differently, so it",
        "cannot be compared with the deployed bundle.",
        "",
        "Copy the same values into one of these files, then run again:",
        ...ENV_FILES.map((file) => `  ${file}`),
        "",
        "Or pass them for one run:",
        "  VITE_SUPABASE_URL=... VITE_SUPABASE_PUBLISHABLE_KEY=... npm run check:deploy",
        "",
        "The publishable key is public and lives in Supabase under Project Settings >",
        "API keys.",
      ].join("\n"),
    );
    return 2;
  }

  const usesBun = existsSync("bun.lock");
  const stamp = options.build
    ? currentBuildStamp(usesBun ? "bun" : "npm", env)
    : readBuildProvenance();
  if (options.build) {
    // Never let a failed build leave an old stamp that --no-build would trust.
    rmSync(BUILD_PROVENANCE, { force: true });
    if (usesBun) {
      try {
        execSync("bun --version", { stdio: "ignore" });
      } catch {
        throw new Error(
          "This repository builds from bun.lock, but Bun is not on PATH. Install Bun from https://bun.sh, then run the check again.",
        );
      }
      execSync("bun install --frozen-lockfile", { stdio: "inherit" });
      execSync("bun run build", { stdio: "inherit" });
      writeBuildProvenance(stamp);
    } else {
      // A shell resolves npm.cmd on Windows; execFileSync on it throws EINVAL there.
      execSync("npm run build", { stdio: "inherit" });
      writeBuildProvenance(stamp);
    }
  }

  if (!options.build && usesBun) {
    const current = currentBuildStamp("bun", env);
    const problem = !stamp
      ? "no provenance"
      : stamp.packageManager !== "bun"
        ? `built with ${stamp.packageManager}`
        : stamp.lockHash !== current.lockHash
          ? "bun.lock changed after this build"
          : stamp.envHash !== current.envHash
            ? "VITE_SUPABASE_* build variables changed after this build"
            : stamp.sourceHash !== current.sourceHash
              ? "source or checkout state changed after this build"
              : "";
    if (problem) {
      console.error(
        [
          "",
          `The existing .output cannot be trusted (${problem}).`,
          "This repository deploys from bun.lock, and a stale build can report a false",
          "current or stale result. Run `npm run check:deploy` once without --no-build",
          "to rebuild and stamp it.",
          "",
        ].join("\n"),
      );
      return 2;
    }
  }

  const builtNames = readBuiltAssets();

  const checkout = describeCheckout();
  console.log("");
  console.log("AutoGrant deploy check");
  console.log(`  live   ${options.url}`);
  console.log(
    `  build  ${checkout ? checkout.label : "this checkout"}${
      checkout?.notes.length ? ` (${checkout.notes.join("; ")})` : ""
    } via ${
      options.build
        ? usesBun
          ? "Bun install + build"
          : "npm run build"
        : stamp
          ? `existing .output (${stamp.packageManager} build)`
          : "existing .output"
    }`,
  );

  let response;
  try {
    response = await fetch(options.url, {
      headers: { "user-agent": "autogrant-deploy-check" },
      redirect: "follow",
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    console.error(`\nCould not reach ${options.url}: ${error.message}`);
    return 2;
  }
  if (!response.ok) {
    console.error(`\n${options.url} answered HTTP ${response.status}.`);
    return 2;
  }
  const html = await response.text();

  const liveNames = parseAssetReferences(html);
  // Require the app entry, not just any file: a placeholder page can reference the
  // stylesheet or an auxiliary chunk that is still current and would otherwise
  // pass as a current deploy.
  if (!liveNames.some((name) => assetKey(name) === CHUNKS.entry && name.endsWith(".js"))) {
    console.error(`\n${options.url} does not reference the /assets/${CHUNKS.entry}-*.js entry.`);
    console.error("It is not serving the app shell; open it and check the deployment.");
    if (/missing its Supabase configuration/i.test(html)) {
      console.error("The page reports a missing Supabase configuration.");
      console.error("Set the VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY build variables.");
    }
    return 2;
  }

  const rows = compareAssets(liveNames, builtNames);
  const configured = await liveBundleHasSupabaseConfig(html, options.url);
  const unserved = await findUnservedAssets(liveNames, options.url);
  if (unserved.length > 0) {
    console.error(`\n${options.url} does not serve ${unserved.length} asset(s) its page names:`);
    for (const name of unserved) console.error(`  /assets/${name}`);
    console.error("The page and its files are out of step: a deployment still rolling out, or a");
    console.error("missing assets binding. Check the latest deployment in Cloudflare, then retry.");
    return 2;
  }
  const keyWidth = Math.max(5, ...rows.map((row) => row.key.length)) + 2;
  const nameWidth =
    Math.max(4, ...rows.flatMap((row) => [row.live.length, (row.fresh ?? "").length])) + 2;

  console.log("");
  console.log(
    `  ${pad("chunk", keyWidth)}${pad("live", nameWidth)}${pad("fresh build", nameWidth)}status`,
  );
  for (const row of rows) {
    console.log(
      `  ${pad(row.key, keyWidth)}${pad(row.live, nameWidth)}${pad(row.fresh ?? "-", nameWidth)}${row.status}`,
    );
  }

  const current = rows.filter((row) => row.status === "current").length;

  if (configured === false) {
    console.log("");
    console.log("Warning: the live bundle has no Supabase configuration (no project URL or");
    console.log("publishable key), so its build ran without VITE_SUPABASE_URL and");
    console.log("VITE_SUPABASE_PUBLISHABLE_KEY. Add them under Settings > Builds > Build");
    console.log("variables and secrets, then rebuild; the app shows the missing-configuration");
    console.log("page until then.");
  }

  console.log("");
  if (current === rows.length) {
    console.log(`Current: all ${rows.length} live assets match this build.`);
    if (configured === false) {
      console.log("But the live bundle cannot reach Supabase, so the app is not usable yet.");
      return 2;
    }
    return 0;
  }

  console.log(`Stale: ${current} of ${rows.length} live assets match this build.`);
  console.log("The live site is not serving this build. In Cloudflare, check that Workers Builds");
  console.log(
    "is connected to makersmarks-autogrant-ai and that its latest build on main succeeded.",
  );
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      console.error(`Could not check the deployment: ${error.message}`);
      process.exitCode = 2;
    });
}
