/**
 * Shared, testable pieces of the nightly state-grant crawl.
 *
 * The Iowa storefront is a server-rendered table, so it needs no browser and no
 * JavaScript: one HTML fetch yields every open opportunity. That also makes it
 * cheap to retry, which matters because a single dropped request used to turn a
 * whole night's crawl into nothing at all.
 */

export const IOWA_LIST_URL = "https://www.iowagrants.gov/storefrontFOList.do";

const BROWSER_USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Fetch with bounded retries. A 429 or 5xx is retried with backoff; a 404 is an
 * answer about the page, not a reason to hammer the server.
 */
export async function fetchWithRetry(
  url,
  {
    attempts = 3,
    timeout = 30000,
    backoffMs = 2000,
    headers = {},
    fetchImpl = fetch,
    wait = sleep,
  } = {},
) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        redirect: "follow",
        headers: {
          accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "accept-language": "en-US,en;q=0.9",
          "user-agent": BROWSER_USER_AGENT,
          "sec-ch-ua": '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
          "sec-ch-ua-mobile": "?0",
          "sec-ch-ua-platform": '"Linux"',
          "sec-fetch-dest": "document",
          "sec-fetch-mode": "navigate",
          "sec-fetch-site": "none",
          "sec-fetch-user": "?1",
          "upgrade-insecure-requests": "1",
          ...headers,
        },
        signal: AbortSignal.timeout(timeout),
      });
      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable) return response;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    if (attempt < attempts) await wait(backoffMs * attempt);
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

function decodeEntities(value) {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function textOf(html) {
  return decodeEntities(html.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Read the IowaGrants.gov opportunity table.
 *
 * The live table opens cells with `<td …>` and closes them with `</TD>`, so
 * every match has to be case-insensitive. A parser that only accepted `</td>`
 * found zero cells and quietly reported an empty crawl.
 */
export function parseStorefrontList(html) {
  if (typeof html !== "string" || !html) return { headers: [], rows: [] };
  const tableStart = html.search(/<table[^>]*id="storefrontFO"/i);
  const scope = tableStart >= 0 ? html.slice(tableStart) : html;
  const tableEnd = scope.search(/<\/table>/i);
  const table = tableEnd >= 0 ? scope.slice(0, tableEnd) : scope;

  const headerBlock = table.match(/<tr[^>]*>[\s\S]*?<th[\s\S]*?<\/tr>/i)?.[0] ?? "";
  const headers = [...headerBlock.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map((m) => textOf(m[1]));

  const rows = [];
  for (const raw of table.split(/<tr[^>]*>/i).slice(1)) {
    const cells = [...raw.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => textOf(m[1]));
    const anchor = raw.match(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!anchor) continue;
    rows.push({
      cells,
      headers,
      href: anchor[1],
      linkText: textOf(anchor[2]),
    });
  }
  return { headers, rows };
}

function moneyValue(raw) {
  // "$5,000.00" is five thousand, not five hundred thousand: drop cents first.
  const digits = raw.replace(/\.\d{1,2}(?=\D|$)/g, "").replace(/[^\d]/g, "");
  if (!digits) return null;
  const value = Number(digits);
  return Number.isFinite(value) ? value : null;
}

/**
 * The detail page states an award range as free text: "$100.00 - $5,000.00",
 * "No Limit - $250,000.00", or "Not Applicable". Only a parsed number is used,
 * and "Not Applicable" stays null rather than becoming a zero-dollar award.
 */
export function parseAwardAmountRange(text) {
  if (typeof text !== "string" || !text) return null;
  const match = text.match(/Award Amount Range\s*\n?\s*([^\n]{1,120})/i);
  if (!match) return null;
  const raw = match[1]
    .replace(/&#36;/g, "$")
    .replace(/&nbsp;/gi, " ")
    .trim();
  if (!raw || /not applicable|n\/a|none|varies|see guidelines/i.test(raw)) return null;

  const parts = raw.split(/\s+[-–]\s+/);
  if (parts.length >= 2) {
    const floor = /no limit|unlimited/i.test(parts[0]) ? 0 : moneyValue(parts[0]);
    const ceiling = moneyValue(parts[1]);
    if (floor === null && ceiling === null) return null;
    return { floor: floor ?? 0, ceiling };
  }

  const ceiling = moneyValue(raw);
  if (ceiling === null) return null;
  return { floor: /up to/i.test(raw) ? 0 : ceiling, ceiling };
}

/** Strip a page down to readable lines for label-based parsing. */
export function htmlToLines(html) {
  return String(html ?? "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:td|th|div|p|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

/** A row is only usable when it names an opportunity and looks like a record. */
export function isUsableStorefrontRow(row) {
  return Boolean(
    row &&
    Array.isArray(row.cells) &&
    row.cells.length >= 4 &&
    typeof row.linkText === "string" &&
    row.linkText.length >= 4 &&
    !/opportunity title/i.test(row.linkText),
  );
}
