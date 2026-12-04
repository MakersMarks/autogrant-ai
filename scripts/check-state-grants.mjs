import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const SNAPSHOT_PATH = path.resolve(".github/state-watch-snapshot.json");
const TARGETS_PATH = path.resolve("scripts/state-watch-targets.ts");

function extractTargetsFromTs(source) {
  const match = source.match(/export const stateWatchTargets[^=]*=\s*(\[[\s\S]*?\n\]);/);
  if (!match) {
    throw new Error("Could not parse stateWatchTargets from scripts/state-watch-targets.ts");
  }
  const objectLiteral = match[1].replace(/as const/g, "");
  return Function(`"use strict"; return (${objectLiteral});`)();
}

function normalizeText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/ /gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function sha256(text) {
  return crypto.createHash("sha256").update(text).digest("hex");
}

const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * One page can drop a connection or answer 429 without meaning the program is
 * gone. Retry those, and keep a 4xx as the page's own answer.
 */
async function fetchPage(url, { attempts = 3, timeout = 20000 } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(timeout),
        headers: { "User-Agent": BROWSER_USER_AGENT },
      });
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await sleep(1500 * attempt);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

async function run() {
  const tsSource = fs.readFileSync(TARGETS_PATH, "utf8");
  const targets = extractTargetsFromTs(tsSource);

  let previous = {};
  if (fs.existsSync(SNAPSHOT_PATH)) {
    previous = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, "utf8"));
  }

  const next = {};
  const changed = [];
  const errors = [];

  for (const target of targets) {
    const prevEntry = previous[target.id] ?? null;
    try {
      const res = await fetchPage(target.url);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const html = await res.text();
      const clean = normalizeText(html).toLowerCase();
      const hash = sha256(clean);
      const hasChanged = prevEntry !== null && prevEntry.hash !== hash;

      // Automated deadline & active state detection
      const isClosed =
        clean.includes("applications are closed") ||
        clean.includes("applications closed") ||
        clean.includes("grant cycle has closed") ||
        clean.includes("not accepting applications") ||
        clean.includes("program has ended");

      const isOpen =
        clean.includes("applications are now open") ||
        clean.includes("apply now") ||
        clean.includes("submit your application") ||
        clean.includes("open rolling") ||
        clean.includes("now accepting applications");

      const status = isClosed ? "closed" : isOpen ? "open" : "active";

      next[target.id] = {
        state: target.state ?? "National",
        category: target.category ?? "state",
        label: target.label,
        url: target.url,
        directApplyUrl: target.directApplyUrl || target.url,
        hash,
        lastChecked: new Date().toISOString(),
        lastChangedAt: hasChanged ? new Date().toISOString() : (prevEntry?.lastChangedAt ?? null),
        status,
      };

      if (hasChanged) {
        changed.push(target);
      }
    } catch (err) {
      errors.push({ target, message: err instanceof Error ? err.message : String(err) });
      next[target.id] = {
        ...(prevEntry ?? {
          state: target.state,
          label: target.label,
          url: target.url,
          hash: null,
          lastChangedAt: null,
        }),
        lastChecked: new Date().toISOString(),
        status: "error",
      };
    }
  }

  fs.mkdirSync(path.dirname(SNAPSHOT_PATH), { recursive: true });
  fs.writeFileSync(SNAPSHOT_PATH, `${JSON.stringify(next, null, 2)}\n`, "utf8");

  console.log(
    `Checked ${targets.length} program pages. Changed: ${changed.length}, Errors: ${errors.length}`,
  );
  for (const item of changed) {
    console.log(`CHANGED [${item.state ?? "National"}] ${item.label}: ${item.url}`);
  }
  for (const item of errors) {
    console.log(`ERROR [${item.target.state ?? "National"}] ${item.target.label}: ${item.message}`);
  }

  // A few unreachable pages are normal. Every page failing means the monitor
  // learned nothing and should say so instead of reporting a clean run.
  if (targets.length > 0 && errors.length === targets.length) {
    console.error(
      "::error::Every monitored grant page failed to load; the change monitor did not run.",
    );
    process.exitCode = 1;
  }
}

run();
