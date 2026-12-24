#!/usr/bin/env node
/**
 * Record the daily crawler outcomes in .github/grant-sync-status.json.
 *
 * The file is written only when an outcome changes. A run where every step has
 * the same outcome as last time leaves the previous file untouched, so its
 * timestamp alone cannot make a daily commit.
 */
import fs from "node:fs";
import path from "node:path";
import { syncStatusOutcomesChanged } from "./tracked-state.mjs";

const STATUS_PATH = path.resolve(process.cwd(), ".github/grant-sync-status.json");

const outcomes = {
  iowa: process.env.IOWA_OUTCOME ?? "",
  states: process.env.STATES_OUTCOME ?? "",
  national: process.env.NATIONAL_OUTCOME ?? "",
  local: process.env.LOCAL_OUTCOME ?? "",
  discovery: process.env.DISCOVERY_OUTCOME ?? "",
  scout: process.env.SCOUT_OUTCOME ?? "",
};

let previous = null;
try {
  previous = JSON.parse(fs.readFileSync(STATUS_PATH, "utf8"));
} catch {
  previous = null;
}

const next = { syncedAt: new Date().toISOString(), outcomes };
if (!syncStatusOutcomesChanged(previous, next)) {
  console.log("Grant sync outcomes are unchanged; keeping the previous status file.");
} else {
  fs.mkdirSync(path.dirname(STATUS_PATH), { recursive: true });
  fs.writeFileSync(STATUS_PATH, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  console.log("Recorded daily grant sync status.");
}
