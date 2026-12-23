/**
 * Write the frozen public directory snapshot used by the public grant pages.
 *
 * The snapshot comes from the checked directory file at build time. Public hub
 * and state pages read this file in the browser, so moving between them never
 * calls a server function on the Worker. Rebuild the site to refresh the list.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { directoryPreviewPrograms, directoryUpdatedAt } from "../src/lib/grants/directory";

const today = new Date().toISOString().slice(0, 10);
const snapshot = {
  note: "Frozen public directory snapshot. Written when the site is built. Public grant pages read it instead of the Worker.",
  snapshotDate: today,
  checkedDate: directoryUpdatedAt.slice(0, 10),
  rows: directoryPreviewPrograms(today),
};

const output = fileURLToPath(new URL("../build/public-directory-snapshot.json", import.meta.url));
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, `${JSON.stringify(snapshot)}\n`);
console.log(
  `Public directory snapshot: ${snapshot.rows.length} rows written to build/public-directory-snapshot.json`,
);
