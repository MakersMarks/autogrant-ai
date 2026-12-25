#!/usr/bin/env node
/**
 * Merge the committed ledger with the cached crawler runtime state.
 *
 * GitHub Actions restores the previous run's ledger from the workflow cache so
 * cadence counters and scout rotation survive without a daily git commit. The
 * committed ledger can still carry newer weekly demand weights, so the merge
 * keeps the newer demand block and the cached runtime state.
 *
 * Usage: node scripts/merge-grant-ledger-state.mjs <committed.json> <runtime.json>
 */
import fs from "node:fs";

import { mergeLedgerRuntime } from "./grant-source-ledger.mjs";

function readJson(filePath) {
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

const [committedPath, runtimePath] = process.argv.slice(2);
if (!runtimePath) {
  console.error("Usage: node scripts/merge-grant-ledger-state.mjs <committed.json> <runtime.json>");
  process.exit(1);
}

const committed = committedPath ? readJson(committedPath) : null;
const runtime = readJson(runtimePath);
if (!runtime) {
  console.log("No cached ledger state; keeping the committed ledger.");
  process.exit(0);
}

const merged = mergeLedgerRuntime(committed, runtime);
fs.writeFileSync(runtimePath, `${JSON.stringify(merged, null, 2)}\n`, "utf8");
console.log("Restored crawler schedule, scout rotation and newer demand weights.");
