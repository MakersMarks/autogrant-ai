/**
 * Write the public sitemap as a static asset after the Vite build.
 *
 * The live sitemap route builds the same list from the route tree and the
 * checked directory. Writing it at build time lets Cloudflare serve it from
 * the static asset binding, so a crawler request never uses Worker CPU.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { SITE_URL } from "../src/lib/seo";
import { sitemapXML } from "../src/lib/sitemap";

const paths = JSON.parse(
  readFileSync(fileURLToPath(new URL("../build/prerender-paths.json", import.meta.url)), "utf8"),
) as string[];

const origin = (process.env["VITE_SITE_URL"]?.trim() || SITE_URL).replace(/\/+$/u, "");
const output = fileURLToPath(new URL("../.output/public/sitemap.xml", import.meta.url));
mkdirSync(dirname(output), { recursive: true });
writeFileSync(
  output,
  sitemapXML(
    origin,
    paths.map((path) => ({ path })),
  ),
);
console.log(`Static sitemap: ${paths.length} URLs written to .output/public/sitemap.xml`);
