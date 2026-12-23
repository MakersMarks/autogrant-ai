/**
 * Write the public paths that TanStack Start should render to static HTML.
 *
 * The route tree only discovers routes with no parameters. The grant hubs use
 * one route with a parameter, so every published hub and state page is listed
 * here from the same build snapshot the pages read. A page that is not
 * published today is left out and stays a Worker redirect, not a static page.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { publicHubPaths } from "../src/lib/grants/public-hubs";
import type { StaticPublicDirectory } from "../src/lib/grants/public-directory-snapshot";

const staticPaths = ["/", "/about", "/discover-profile", "/privacy", "/terms", "/trust"];

const snapshotPath = fileURLToPath(new URL("../build/public-directory-snapshot.json", import.meta.url));
if (!existsSync(snapshotPath)) {
  console.error(
    "ERROR: build/public-directory-snapshot.json is missing. Run scripts/public-directory-snapshot.ts before this script.",
  );
  process.exit(1);
}
const snapshot = JSON.parse(readFileSync(snapshotPath, "utf8")) as StaticPublicDirectory;

const paths = [
  ...new Set([...staticPaths, ...publicHubPaths(snapshot.snapshotDate, snapshot.rows)]),
].sort();

const output = fileURLToPath(new URL("../build/prerender-paths.json", import.meta.url));
writeFileSync(output, `${JSON.stringify(paths, null, 2)}\n`);
console.log(`Prerender paths: ${paths.length} written to build/prerender-paths.json`);
