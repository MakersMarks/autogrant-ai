/**
 * Fail the build when any public page is missing from the static output.
 *
 * TanStack Start writes one HTML file per prerendered path. A page that throws,
 * redirects or is skipped leaves no file (or an error page). This script checks
 * every path in build/prerender-paths.json and exits non-zero with the list of
 * failures, so a deploy can never replace a working page with a Worker-only
 * route that hits the free plan's 10 ms CPU limit.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const pathsFile = join(root, "build", "prerender-paths.json");
const publicDir = join(root, ".output", "public");

const paths = JSON.parse(readFileSync(pathsFile, "utf8")) as string[];
if (!Array.isArray(paths) || paths.length === 0) {
  console.error("ERROR: build/prerender-paths.json has no public paths.");
  process.exit(1);
}

function htmlFileFor(path: string): string {
  const clean = path.replace(/^\/+|\/+$/gu, "");
  return clean ? join(publicDir, clean, "index.html") : join(publicDir, "index.html");
}

const failures: string[] = [];
for (const path of paths) {
  const file = htmlFileFor(path);
  if (!existsSync(file)) {
    failures.push(`${path}: no HTML file at ${file}`);
    continue;
  }
  const size = statSync(file).size;
  if (size < 500) {
    failures.push(`${path}: HTML file is too small (${size} bytes)`);
    continue;
  }
  const html = readFileSync(file, "utf8");
  if (!/<html[\s>]/iu.test(html) || !/<\/html>/iu.test(html)) {
    failures.push(`${path}: file is not a complete HTML page`);
    continue;
  }
  if (!/<title>[^<]+<\/title>/iu.test(html)) {
    failures.push(`${path}: HTML page has no title`);
    continue;
  }
  if (/Worker exceeded|error code: 1102/iu.test(html)) {
    failures.push(`${path}: HTML page contains a Worker CPU error`);
  }
}

if (failures.length > 0) {
  console.error(`ERROR: ${failures.length} public page(s) were not prerendered:`);
  for (const failure of failures) console.error(`  ${failure}`);
  process.exit(1);
}

console.log(`Prerender check: all ${paths.length} public pages are static HTML in .output/public.`);
