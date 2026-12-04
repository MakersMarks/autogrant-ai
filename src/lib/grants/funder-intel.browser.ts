import {
  PROPUBLICA_API,
  funderUnavailableReason,
  funderQueryVariants,
  parseFunderIntel,
  parseFunderPayload,
  pickBestFunderMatch,
  type FunderIntelLookup,
} from "./funder-intel";

/**
 * Second path for the same public record. The hosting platform's own edge is
 * refused by the filing source, so when the server function reports itself
 * unavailable the browser asks a keyless reader relay for the identical JSON.
 * Only a funder's name leaves the app, and only public filings come back.
 */
const RELAY = "https://r.jina.ai/";
const TIMEOUT_MS = 20_000;
const NO_MATCH_REASON =
  "No matching tax-exempt organization was found for this funder. Businesses and government agencies do not file these returns.";

const cache = new Map<string, FunderIntelLookup>();

/**
 * One lookup at a time. Opening several funder cards in a row would otherwise
 * spend the relay's per-minute allowance in a burst and make the later cards
 * look unavailable when they are merely queued.
 */
let queue: Promise<unknown> = Promise.resolve();

function inQueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

async function relayJson(url: string): Promise<unknown> {
  const response = await fetch(`${RELAY}${url}`, {
    headers: { accept: "text/plain" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`answered ${response.status}`);
  return parseFunderPayload(await response.text());
}

export async function fetchFunderIntelInBrowser(name: string): Promise<FunderIntelLookup> {
  const key = name.trim().toLowerCase();
  const cached = cache.get(key);
  if (cached) return cached;

  let result: FunderIntelLookup;
  try {
    result = await inQueue(() => lookup(name));
  } catch (error) {
    result = { status: "unavailable", reason: funderUnavailableReason(error) };
  }
  if (result.status !== "unavailable") cache.set(key, result);
  return result;
}

async function lookup(name: string): Promise<FunderIntelLookup> {
  let searched = false;
  for (const query of funderQueryVariants(name)) {
    const search = await relayJson(`${PROPUBLICA_API}/search.json?q=${encodeURIComponent(query)}`);
    searched = true;
    const match = pickBestFunderMatch(search, name);
    if (!match) continue;
    const detail = await relayJson(`${PROPUBLICA_API}/organizations/${match.ein}.json`);
    const intel = parseFunderIntel(detail);
    if (intel) return { status: "ok", intel };
  }
  return searched
    ? { status: "none", reason: NO_MATCH_REASON }
    : {
        status: "unavailable",
        reason: "Public filing data could not be read for this funder.",
      };
}
