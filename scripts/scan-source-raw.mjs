// Reads the raw HTML of a funder page, not just the rendered text, because
// dollars, dates and "applications open" lines often sit in markup that a text
// reader drops. Prints money mentions and window sentences with their context.
// Run: node scripts/scan-source-raw.mjs [--watchlist | --directory | URL ...]
import { readFileSync } from "node:fs";

const UA =
  "Mozilla/5.0 (compatible; AutoGrantSourceRaw/1.0; +https://makersmarks-autogrant-ai.jeremiahdaniels95.workers.dev/trust)";
const plainText = (html) =>
  html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&rsquo;/g, "'")
    .replace(/\s+/g, " ");

const nearby = (text, at, span = 110) =>
  `${text
    .slice(Math.max(0, at - span), at + span)
    .trim()
    .replace(/^(.{0,2})$/, "")}`;

async function scan(url) {
  const started = Date.now();
  let res;
  try {
    res = await fetch(url, {
      headers: { "user-agent": UA, accept: "text/html,*/*" },
      redirect: "follow",
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    console.log(
      `\n== ${url}\n   FAILED: ${error instanceof Error ? error.message : String(error)}`,
    );
    return;
  }
  const html = await res.text().catch(() => "");
  const text = plainText(html);
  console.log(
    `\n== ${url}\n   HTTP ${res.status} · ${html.length} bytes · ${Date.now() - started} ms`,
  );

  const money = [...text.matchAll(/\$\s?\d[\d,]*(?:\.\d+)?/g)].slice(0, 6);
  for (const hit of money) console.log(`   $ ${nearby(text, hit.index ?? 0)}`);

  const windows = [
    ...text.matchAll(
      /[^.!?]{0,90}(?:applications?|apply|deadline|closing|closes|opens|rolling|accepting)[^.!?]{0,90}[.!?]/gi,
    ),
  ].slice(0, 4);
  for (const hit of windows) console.log(`   win ${hit[0].trim()}`);
  if (money.length === 0 && windows.length === 0)
    console.log("   (no money or window words in the raw page)");
}

const args = process.argv.slice(2);
const urls = [];

if (args.includes("--watchlist")) {
  const file = JSON.parse(readFileSync("src/data/grant-watchlist.json", "utf8"));
  for (const entry of [...file.programs, ...file.notPrograms]) urls.push(entry.sourceUrl);
} else if (args.includes("--directory")) {
  const file = JSON.parse(readFileSync("src/data/grant-directory.json", "utf8"));
  const state = args.find((value) => /^[A-Z]{2}$/u.test(value));
  for (const row of file.programs) {
    if (state && !(row.geographicScope?.allowedStates ?? []).includes(state)) continue;
    urls.push(row.sourceUrl);
  }
} else {
  urls.push(...args.filter((value) => /^https?:\/\//u.test(value)));
}

if (urls.length === 0) {
  console.error("Give --watchlist, --directory or one or more URLs.");
  process.exit(2);
}

const unique = [...new Set(urls)];
console.log(`Scanning ${unique.length} pages.`);

// Six at a time keeps a batch inside a short command.
for (let index = 0; index < unique.length; index += 6) {
  await Promise.all(unique.slice(index, index + 6).map(scan));
}
