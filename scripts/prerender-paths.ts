/**
 * Write the public paths that TanStack Start should render to static HTML.
 *
 * The route tree only discovers routes with no parameters. The grant hubs use
 * one route with a parameter, so every published hub and state page is listed
 * here. A page that is not published today is left out and stays a Worker
 * redirect, not a static page.
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { publicHubPaths } from "../src/lib/grants/public-hubs";

const staticPaths = ["/", "/about", "/discover-profile", "/privacy", "/terms", "/trust"];

const paths = [...new Set([...staticPaths, ...publicHubPaths()])].sort();

const output = fileURLToPath(new URL("../build/prerender-paths.json", import.meta.url));
writeFileSync(output, `${JSON.stringify(paths, null, 2)}\n`);
console.log(`Prerender paths: ${paths.length} written to build/prerender-paths.json`);
