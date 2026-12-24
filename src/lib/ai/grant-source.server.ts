import { extractDocumentText } from "./documents.server";
import { htmlToText, normalizeDocumentText } from "@/lib/grants/document-text";
import {
  applicationFormNote,
  applicationFormText,
  discoverEmbeddedFormLinks,
  extractApplicationForm,
  type ApplicationFormReading,
} from "@/lib/grants/application-form";
import {
  READER_LIMITS,
  readerLimitReport,
  type ReaderLimitsReport,
} from "@/lib/grants/dossier-state";

/**
 * Full-document reader for grant notices.
 *
 * Earlier versions of AutoGrant truncated every grant at 30,000 characters and
 * read at most one page plus two linked PDFs. Real NOFOs run to hundreds of
 * pages, so requirements on later pages were invisible. This module reads the
 * complete text of each source document and reports exactly what it covered.
 *
 * `MAX_TOTAL_SOURCE_CHARACTERS` is a memory guard, not a summarization budget.
 * When it is hit, the package says so and the UI must show the truncation.
 */

export const MAX_TOTAL_SOURCE_CHARACTERS = READER_LIMITS.totalSourceCharacters;
export const MAX_SOURCE_BYTES = READER_LIMITS.sourceBytes;
export const MAX_HTML_BYTES = READER_LIMITS.htmlBytes;
export const MAX_LINKED_DOCUMENTS = READER_LIMITS.linkedDocuments;
export const MAX_DISCOVERED_DOCUMENT_LINKS = READER_LIMITS.discoveredDocumentLinks;

export type GrantSourceKind = "html" | "pdf" | "docx" | "text" | "image";

export type GrantSourceDocument = {
  id: string;
  label: string;
  url: string | null;
  kind: GrantSourceKind;
  characters: number;
  text: string;
};

export type GrantSourcePackage = {
  documents: GrantSourceDocument[];
  text: string;
  characters: number;
  truncated: boolean;
  notes: string[];
  /** Every reader cap, plus the notes that show a cap was reached. */
  limits: ReaderLimitsReport;
};

const BLOCKED_HOST =
  /^(?:localhost|.*\.localhost|.*\.local|.*\.internal|.*\.test|0\.0\.0\.0|127\..*|10\..*|192\.168\..*|169\.254\..*|172\.(?:1[6-9]|2\d|3[01])\..*)$/iu;

/**
 * Private or non-routable IPv6 forms: unique-local (fc00::/7), link-local
 * (fe80::/10), unspecified (::), loopback (::1), and IPv4-mapped addresses.
 */
function isPrivateIpv6(hostname: string) {
  return (
    /^f[cd][0-9a-f]{0,2}:/iu.test(hostname) ||
    /^fe[89ab][0-9a-f]?:/iu.test(hostname) ||
    /^::/u.test(hostname)
  );
}

/** Allow only public HTTPS sources; blocks loopback, link-local, and private ranges. */
/**
 * Google Docs and Sheets posed as ordinary links hold rules and worksheets.
 * Read their plain-text export so the rules are not lost behind a viewer page.
 */
export function readableGrantDocumentUrl(value: string): URL {
  const url = assertPublicHttpsUrl(value);
  if (url.hostname.toLowerCase() === "docs.google.com") {
    const doc = url.pathname.match(/^\/document\/d\/([A-Za-z0-9_-]+)/u);
    if (doc?.[1]) {
      return assertPublicHttpsUrl(
        `https://docs.google.com/document/d/${doc[1]}/export?format=txt`,
      );
    }
    const sheet = url.pathname.match(/^\/spreadsheets\/d\/([A-Za-z0-9_-]+)/u);
    if (sheet?.[1]) {
      return assertPublicHttpsUrl(
        `https://docs.google.com/spreadsheets/d/${sheet[1]}/export?format=csv`,
      );
    }
  }
  return url;
}

function isPublicHostname(hostname: string) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/gu, "");
  return !BLOCKED_HOST.test(host) && !isPrivateIpv6(host);
}

export function assertPublicHttpsUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Enter a valid public grant webpage URL.");
  }
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/gu, "");
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    !isPublicHostname(hostname)
  ) {
    throw new Error("Only public HTTPS grant pages can be fetched.");
  }
  return url;
}

/**
 * A public read mirror for sites whose bot check blocks direct server reads.
 * The URL still points at the same public page; Google Translate only fetches
 * and serves the public page in English.
 */
export function translatedGrantUrl(value: string): URL {
  const url = assertPublicHttpsUrl(value);
  const host = `${url.hostname.replace(/\./gu, "-")}.translate.goog`;
  const proxy = new URL(`https://${host}${url.pathname}`);
  proxy.search = url.search;
  proxy.searchParams.set("_x_tr_sl", "auto");
  proxy.searchParams.set("_x_tr_tl", "en");
  proxy.searchParams.set("_x_tr_hl", "en");
  proxy.hash = "";
  return proxy;
}

function unwrapTranslatedUrl(link: string, original: URL, htmlBase?: string): string {
  try {
    const url = new URL(link, htmlBase ?? original.toString());
    const hostLower = url.hostname.toLowerCase();
    if (hostLower === "translate.google.com" && url.pathname.startsWith("/website")) {
      const target = url.searchParams.get("u");
      if (target) return assertPublicHttpsUrl(target).toString();
    }
    if (!hostLower.endsWith(".translate.goog")) return url.toString();
    const encoded = url.hostname.slice(0, -".translate.goog".length).toLowerCase();
    const originalHost = original.hostname.toLowerCase();
    const baseHost = htmlBase
      ? new URL(htmlBase, original.toString()).hostname.toLowerCase()
      : originalHost;
    const host =
      encoded === originalHost.replace(/\./gu, "-")
        ? originalHost
        : encoded === baseHost.replace(/\./gu, "-")
          ? baseHost
          : encoded.replace(/-/gu, ".");
    const params = new URLSearchParams(url.search);
    for (const key of [...params.keys()]) {
      const cleanKey = key.replace(/^amp;/iu, "");
      if (cleanKey.startsWith("_x_tr_")) params.delete(key);
    }
    const query = params.toString();
    return `${original.protocol}//${host}${url.pathname}${query ? `?${query}` : ""}`;
  } catch {
    return link;
  }
}

/** Turn a translated mirror page's links back into the funder's real URLs. */
export function unwrapTranslatedHtml(html: string, original: URL): string {
  const baseMatch = /<base\b[^>]*href=["']([^"']+)["']/iu.exec(html);
  const htmlBase = baseMatch?.[1]
    ? (() => {
        try {
          return new URL(baseMatch[1]!, original).toString();
        } catch {
          return undefined;
        }
      })()
    : undefined;
  const unwrapped = html.replace(
    /https?:\/\/[a-z0-9.-]+\.translate\.goog[^\s"'<>]*/giu,
    (match) => unwrapTranslatedUrl(match, original, htmlBase),
  );
  if (!htmlBase) return unwrapped;
  return unwrapped.replace(
    /(<base\b[^>]*href=["'])[^"']*(["'])/iu,
    `$1${htmlBase.replace(/&/gu, "&amp;")}$2`,
  );
}

const BOT_CHECK_HOST = /(?:^|\.)(?:perfdrive\.com|radware\.com|radwarecloud\.com)$/iu;
const BOT_CHECK_TEXT =
  /\b(?:radware|perfdrive|px-captcha|captcha-delivery|challenge-platform|checking your browser|verify (?:that )?you are (?:a )?human|unusual (?:activity|traffic)|request unsuccessful|bot (?:check|detection|protection)|access denied|just a moment|attention required|enable javascript and cookies|cf-browser-verification|robot challenge|sgcaptcha|captcha|checking the site connection security|requires cookies to be enabled)\b/iu;

// Public funder sites often answer a bare fetch with a 403 or a 404 page and
// load the real page for a browser. Send browser-like request headers while
// still accepting any media type, which Grants.gov attachments require.
const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function looksLikeBotCheck(html: string, url: URL): boolean {
  if (BOT_CHECK_HOST.test(url.hostname)) return true;
  return html.length < 300_000 && BOT_CHECK_TEXT.test(html);
}

/** A script-only app shell with no rendered text in the HTML. */
function isJavaScriptShell(html: string, text: string): boolean {
  if (text.length >= 600) return false;
  return (
    /<script\b/iu.test(html) &&
    /(?:id=["'](?:root|app|__next)["']|data-reactroot|__next_data__|\/_next\/static\/|\/static\/js\/main\.)/iu.test(html)
  );
}

const BOT_CHECK_BLOCKED =
  "The grant site's bot check blocked the reader. Open the funder's page or upload the notice to read it.";

function decodeEntities(value: string) {
  return value
    .replace(/&nbsp;/giu, " ")
    .replace(/&amp;/giu, "&")
    .replace(/&lt;/giu, "<")
    .replace(/&gt;/giu, ">")
    .replace(/&quot;/giu, '"')
    .replace(/&#(?:39|x27|8217);/giu, "'");
}

function labelFromHtml(value: string) {
  return decodeEntities(value.replace(/<[^>]+>/gu, " "))
    .replace(/\s+/gu, " ")
    .trim();
}

/**
 * Find the documents that make up a grant package: the notice itself plus
 * linked PDFs/guideline pages. Pure so the link rules are testable.
 */
export function discoverGrantDocumentLinks(
  html: string,
  baseUrl: string,
  limit: number = MAX_DISCOVERED_DOCUMENT_LINKS,
  onOverflow?: (omitted: number) => void,
): Array<{ url: string; label: string }> {
  const discovered: Array<{ url: string; label: string; score: number; order: number }> = [];
  let omitted = 0;
  const seen = new Set<string>();
  let basePathWords: string[] = [];
  let programTokens: string[] = [];
  let titleTokens: string[] = [];
  const genericSlug = new Set([
    "new",
    "page",
    "home",
    "index",
    "html",
    "jsp",
    "aspx",
    "grant",
    "grants",
    "funding",
    "funding-details",
    "submissions",
    "apply",
    "application",
  ]);
  const genericTitle = new Set([
    "the",
    "and",
    "for",
    "with",
    "from",
    "into",
    "that",
    "this",
    "your",
    "about",
    "are",
    "not",
    "you",
    "our",
    "can",
    "all",
    "more",
    "official",
    "grant",
    "grants",
    "fund",
    "funds",
    "program",
    "programs",
    "apply",
    "application",
    "page",
    "home",
    "state",
    "minnesota",
    "department",
    "agency",
    "foundation",
    "employment",
    "economic",
    "development",
    "commerce",
    "revenue",
    "services",
  ]);
  try {
    const base = new URL(baseUrl);
    base.hash = "";
    seen.add(base.toString());
    basePathWords = base.pathname
      .toLowerCase()
      .split(/[^a-z0-9]+/u)
      .filter((word) => word.length >= 4 && !["index", "html", "jsp", "aspx", "programs"].includes(word));
    const segments = base.pathname.toLowerCase().split("/").filter(Boolean);
    const slug = (segments[segments.length - 1] ?? "").replace(
      /\.(?:jsp|html?|aspx?|php|cfm)$/u,
      "",
    );
    if (segments.length >= 2 && slug && !genericSlug.has(slug)) {
      programTokens = slug
        .split(/[^a-z0-9]+/u)
        .filter((word) => word.length >= 3 && !genericSlug.has(word));
    }
    const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>|<h1[^>]*>([\s\S]*?)<\/h1>/iu.exec(html);
    const title = labelFromHtml(titleMatch?.[1] ?? titleMatch?.[2] ?? "");
    titleTokens = title
      .toLowerCase()
      .split(/[^a-z0-9]+/u)
      .filter((word) => word.length >= 3 && !genericTitle.has(word));
  } catch {
    seen.add(baseUrl);
  }
  for (const match of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/giu)) {
    const href = match[1];
    if (!href) continue;
    const label = labelFromHtml(match[2] ?? "");
    const signal = `${href} ${label}`;
    if (
      !/\.(?:pdf|docx?|xlsx?)(?:$|[?#])|guideline|nofo|notice|instructions|application (?:guidelines|instructions|requirements|process|checklist|form)|\bapply now\b|\bapply (?:online|here|today)\b|\bstart (?:your |the )?application\b|solicitation|\brfp\b|funding opportunity|program guide|eligibil|qualification|requirement|criteria|scoring|rubric|faq|frequently asked|how to apply|grant rules|official rules|\brules\b|award terms|funding terms|terms and conditions|checklist|deadline|timeline|budget (?:template|worksheet|workbook)|worksheet|workbook|program policy|grant policy|funding policy/iu.test(
        signal,
      )
    ) {
      continue;
    }
    try {
      const target = new URL(href, baseUrl);
      // #form and # are links on the same page, not more documents to fetch.
      target.hash = "";
      // On a program page with its own URL slug, do not pull in every unrelated
      // FAQ or eligibility page from the site's main navigation.
      if (programTokens.length > 0) {
        const pathOnly = `${target.pathname} ${href}`.toLowerCase();
        const baseName = target.pathname.split("/").filter(Boolean).pop()?.toLowerCase() ?? "";
        const labelAndName = `${label} ${baseName}`.toLowerCase();
        const matchesProgram = programTokens.some((word) => pathOnly.includes(word));
        const matchesTitle =
          titleTokens.length > 0 && titleTokens.some((word) => labelAndName.includes(word));
        if (!matchesProgram && !matchesTitle) continue;
      }
      const resolved = assertPublicHttpsUrl(target.toString()).toString();
      // Two sharing links for the same Google Doc are one document.
      const canonical = readableGrantDocumentUrl(resolved).toString();
      if (seen.has(canonical) || seen.has(resolved)) continue;
      seen.add(resolved);
      seen.add(canonical);
      // Direct documents come first; HTML pages keep the order the page lists
      // them after the relevance filter, so a site's own priority is respected.
      const score = /\.(?:pdf|docx?|xlsx?)(?:$|[?#])/iu.test(signal) ? 100 : 0;
      void basePathWords;
      discovered.push({
        url: resolved,
        label: label || resolved.split("/").pop() || resolved,
        score,
        order: discovered.length,
      });
    } catch {
      continue;
    }
  }
  const ranked = discovered
    .sort((left, right) => right.score - left.score || left.order - right.order)
    .map((item) => ({ url: item.url, label: item.label }));
  if (ranked.length > limit) {
    omitted = ranked.length - limit;
    onOverflow?.(omitted);
  }
  return ranked.slice(0, limit);
}

function kindFor(contentType: string, url: string): GrantSourceKind | null {
  const type = contentType.toLowerCase();
  // The declared media type wins. A public page reader returns plain text even
  // when the original URL ends in .pdf, so the URL extension is only a fallback.
  if (/(?:text\/html|application\/xhtml\+xml)/u.test(type)) return "html";
  if (/(?:text\/plain|text\/markdown|text\/csv)/u.test(type)) return "text";
  if (type.includes("application/pdf")) return "pdf";
  if (type.includes("wordprocessingml")) return "docx";
  if (/^image\/(?:jpeg|png)/u.test(type)) return "image";
  const generic = !type.trim() || /application\/octet-stream|binary\/octet-stream|application\/download/u.test(type);
  if (!generic) return null;
  if (/\.pdf(?:$|[?#])/iu.test(url)) return "pdf";
  if (/\.docx?(?:$|[?#])/iu.test(url)) return "docx";
  if (/\.html?(?:$|[?#])/iu.test(url)) return "html";
  if (/\.(?:txt|md|csv)(?:$|[?#])/iu.test(url)) return "text";
  return null;
}

async function readBody(response: Response, maxBytes: number) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("The grant source returned no readable content.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value: chunk } = await reader.read();
    if (done) break;
    size += chunk.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error(
        `The grant source is larger than the ${Math.round(maxBytes / 1_000_000)} MB reading limit.`,
      );
    }
    chunks.push(chunk);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

type FetchedDocument = {
  response: Response;
  url: URL;
  translated: boolean;
  reader?: boolean | undefined;
  originalUrl?: URL | undefined;
};

async function fetchViaReader(original: URL): Promise<FetchedDocument> {
  const response = await fetch(`https://r.jina.ai/${original.toString()}`, {
    headers: {
      Accept: "text/plain",
      "X-No-Cache": "true",
      "X-Return-Format": "text",
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Reader returned HTTP ${response.status}.`);
  const raw = await response.text();
  const head = raw.slice(0, 800);
  if (/Unusual Activity Blocked|currently unavailable\. This can happen|Access Denied/iu.test(head)) {
    throw new Error("Reader was blocked.");
  }
  // The reader returns an explanatory page when the target URL is gone.
  // That page is not the grant notice, so reject it instead of extracting it.
  if (/Warning: Target URL returned error|^Title:\s*Page not found\b/imu.test(head)) {
    throw new Error("Reader could not find the funder page.");
  }
  // The reader can also return the site's bot challenge as plain text.
  if (looksLikeBotCheck(raw, original)) {
    throw new Error("Reader returned a bot check page.");
  }
  return {
    response: new Response(raw, {
      status: 200,
      headers: { "content-type": "text/plain; charset=utf-8" },
    }),
    url: original,
    translated: true,
    reader: true,
    originalUrl: original,
  };
}

// Public funder sites often answer a server read with a bot wall or origin
// error status even when the page itself is public. Try the public mirror
// before giving up; the funder's own error is reported when mirrors fail too.
function isBlockedStatus(status: number): boolean {
  return status === 401 || status === 403 || status === 429 || status >= 500;
}

async function fetchTranslated(original: URL, directError?: Error): Promise<FetchedDocument> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const proxy = translatedGrantUrl(original.toString());
      const fetched = await fetchWithRedirects(proxy, false);
      return { ...fetched, translated: true, originalUrl: original };
    } catch {
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  try {
    return await fetchViaReader(original);
  } catch {
    // Report the funder's own answer when the mirrors cannot read it either.
    if (directError) throw directError;
  }
  throw new Error(BOT_CHECK_BLOCKED);
}

async function fetchWithRedirects(url: URL, allowTranslateFallback = true): Promise<FetchedDocument> {
  let current = url;
  for (let hop = 0; hop < 4; hop += 1) {
    let response: Response;
    try {
      response = await fetch(current, {
        redirect: "manual",
        signal: AbortSignal.timeout(25_000),
        // Grants.gov's attachment endpoint rejects a specific Accept list with 406,
        // so ask for any media type and decide from the response.
        headers: {
          Accept: "*/*",
          "Accept-Language": "en-US,en;q=0.9",
          "User-Agent": BROWSER_USER_AGENT,
        },
      });
    } catch (error) {
      const failure =
        error instanceof Error ? error : new Error("The grant webpage could not be fetched.");
      if (allowTranslateFallback) return fetchTranslated(url, failure);
      throw failure;
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        if (allowTranslateFallback) return fetchTranslated(url);
        throw new Error("The grant page redirected without a destination.");
      }
      const target = new URL(location, current);
      const targetHost = target.hostname.toLowerCase().replace(/^\[|\]$/gu, "");
      // Public funder sites often send bot checks to an insecure http host.
      // A private or local destination stays blocked, never retried.
      if (target.protocol !== "https:" && isPublicHostname(targetHost)) {
        if (allowTranslateFallback) {
          return fetchTranslated(url);
        }
        throw new Error(BOT_CHECK_BLOCKED);
      }
      current = assertPublicHttpsUrl(target.toString());
      continue;
    }
    if (!response.ok) {
      const failure = new Error(`The grant webpage returned HTTP ${response.status}.`);
      if (allowTranslateFallback && isBlockedStatus(response.status)) {
        return fetchTranslated(url, failure);
      }
      throw failure;
    }
    if (allowTranslateFallback && BOT_CHECK_HOST.test(current.hostname)) {
      return fetchTranslated(url);
    }
    return { response, url: current, translated: false };
  }
  throw new Error("The grant page redirected too many times.");
}

async function readOneUrl(
  value: string,
  allowTranslate = true,
): Promise<{
  document: GrantSourceDocument;
  html: string | null;
  form: ApplicationFormReading | null;
  notes: string[];
}> {
  const url = readableGrantDocumentUrl(value);
  const notes: string[] = [];
  const load = async (fetched: FetchedDocument) => {
    const canonicalUrl = fetched.translated && fetched.originalUrl ? fetched.originalUrl : fetched.url;
    const contentType = fetched.response.headers.get("content-type") ?? "";
    const kind = kindFor(contentType, canonicalUrl.toString());
    if (!kind) {
      throw new Error("The link did not return a readable HTML, text, or PDF grant document.");
    }
    const maxBytes = kind === "pdf" || kind === "image" ? MAX_SOURCE_BYTES : MAX_HTML_BYTES;
    const bytes = await readBody(fetched.response, maxBytes);
    const raw =
      kind === "pdf"
        ? await extractDocumentText(bytes, "application/pdf")
        : kind === "docx"
          ? await extractDocumentText(
              bytes,
              "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
          : kind === "image"
            ? await extractDocumentText(
                bytes,
                contentType.includes("png") ? "image/png" : "image/jpeg",
              )
            : new TextDecoder().decode(bytes);
    return { canonicalUrl, kind, raw };
  };
  let fetched = await fetchWithRedirects(url, allowTranslate);
  let loaded = await load(fetched);
  const blocked = (candidate: FetchedDocument, result: Awaited<ReturnType<typeof load>>) =>
    result.kind === "html" && looksLikeBotCheck(result.raw, candidate.url);
  if (blocked(fetched, loaded)) {
    if (!allowTranslate) throw new Error(BOT_CHECK_BLOCKED);
    if (!fetched.translated) {
      fetched = await fetchTranslated(url);
      loaded = await load(fetched);
      notes.push(
        fetched.reader
          ? `The site's bot check blocked a direct read. AutoGrant read ${url.toString()} through a public read-only page reader instead.`
          : `The site's bot check blocked a direct read. AutoGrant read ${url.toString()} through a public translation mirror instead.`,
      );
    }
    // A translation mirror can also show the site's challenge page. Try the
    // public read-only reader once before reporting a blocked read.
    if (blocked(fetched, loaded)) {
      try {
        fetched = await fetchViaReader(url);
        loaded = await load(fetched);
      } catch {
        throw new Error(BOT_CHECK_BLOCKED);
      }
      if (blocked(fetched, loaded)) throw new Error(BOT_CHECK_BLOCKED);
      notes.push(
        `The site's bot check blocked a direct read. AutoGrant read ${url.toString()} through a public read-only page reader instead.`,
      );
    }
  }
  if (fetched.translated && notes.length === 0) {
    notes.push(
      fetched.reader
        ? `The site blocked a direct read. AutoGrant read ${url.toString()} through a public read-only page reader instead.`
        : `The site blocked a direct read. AutoGrant read ${url.toString()} through a public translation mirror instead.`,
    );
  }
  let { canonicalUrl, kind } = loaded;
  let raw = loaded.raw;
  let html: string | null = null;
  if (kind === "html") {
    if (fetched.translated) raw = unwrapTranslatedHtml(raw, canonicalUrl);
    html = raw;
  }
  let baseText = kind === "html" ? htmlToText(raw) : normalizeDocumentText(raw);
  // A JavaScript app shell carries almost no text in its HTML. Ask the public
  // read-only page reader to render it so rules shown on the page are not lost.
  // Embedded form hosts are skipped: their own public form data is read below.
  const formHost = /(?:^|\.)(?:tally\.so|typeform\.com|jotform\.com|wufoo\.com|docs\.google\.com|forms\.gle)$/iu.test(
    url.hostname,
  );
  if (
    allowTranslate &&
    !fetched.reader &&
    !formHost &&
    kind === "html" &&
    isJavaScriptShell(raw, baseText)
  ) {
    try {
      const rendered = await fetchViaReader(url);
      const renderedLoaded = await load(rendered);
      const renderedText =
        renderedLoaded.kind === "html"
          ? htmlToText(renderedLoaded.raw)
          : normalizeDocumentText(renderedLoaded.raw);
      if (renderedText.length > baseText.length + 200) {
        fetched = rendered;
        loaded = renderedLoaded;
        ({ canonicalUrl, kind } = loaded);
        raw = loaded.raw;
        html = null;
        baseText = renderedText;
        notes.push(
          `This page loads its text with JavaScript. AutoGrant read ${url.toString()} through a public read-only page reader instead.`,
        );
      }
    } catch {
      // The direct read stays the result when the page reader cannot help.
    }
  }
  if (kind === "html") html = raw;
  // A public application form carries the exact questions a founder must
  // answer. Add them to the readable text with a clear prefix so the extractor
  // keeps the funder's own wording. A login wall or a JavaScript-only portal is
  // reported, never filled with guessed questions.
  const form = kind === "html" ? extractApplicationForm(raw, canonicalUrl.toString()) : null;
  const formText = form ? applicationFormText(form) : "";
  const text = formText ? `${baseText}\n\n${formText}`.trim() : baseText;
  const wallNote = form ? applicationFormNote(form) : null;
  if (!text) {
    const fallback =
      wallNote ??
      (form?.gate === "public_form" && form.questions.length > 0
        ? "Public application form. Only field labels were found; no written question was read."
        : null);
    if (!fallback) throw new Error("The grant source did not contain readable text.");
    return {
      document: {
        id: canonicalUrl.toString(),
        label: canonicalUrl.toString(),
        url: canonicalUrl.toString(),
        kind,
        characters: fallback.length,
        text: fallback,
      },
      html,
      form,
      notes,
    };
  }
  return {
    document: {
      id: canonicalUrl.toString(),
      label: canonicalUrl.toString(),
      url: canonicalUrl.toString(),
      kind,
      characters: text.length,
      text,
    },
    html,
    form,
    notes,
  };
}

/**
 * Read linked documents a few at a time. A 25-document NOFO package would take
 * several minutes sequentially, so small parallel groups keep the request fast
 * while preserving source order and reporting every failure.
 */
const DOCUMENT_READ_CONCURRENCY = 4;

async function readLinkedDocuments(
  links: ReadonlyArray<{ url: string; label: string }>,
  describe: (link: { url: string; label: string }) => string,
  notes: string[],
): Promise<{
  documents: GrantSourceDocument[];
  read: number;
  pages: Array<{ url: string; label: string; html: string }>;
}> {
  const documents: GrantSourceDocument[] = [];
  const pages: Array<{ url: string; label: string; html: string }> = [];
  let read = 0;
  for (let start = 0; start < links.length; start += DOCUMENT_READ_CONCURRENCY) {
    const group = links.slice(start, start + DOCUMENT_READ_CONCURRENCY);
    const settled = await Promise.all(
      group.map(async (link) => {
        try {
          // Linked pages try the funder's own host first. The translation
          // mirror is only a fallback when a bot check blocks that direct read,
          // so a normal page never adds a mirror request.
          const { document, form, html, notes: itemNotes } = await readOneUrl(link.url, true);
          return {
            ok: true as const,
            document: { ...document, label: link.label || document.label },
            form,
            html,
            notes: itemNotes,
          };
        } catch (error) {
          return {
            ok: false as const,
            link,
            message: error instanceof Error ? error.message : "unknown fetch error",
          };
        }
      }),
    );
    for (const item of settled) {
      if (item.ok) {
        documents.push(item.document);
        read += 1;
        if (item.html) {
          pages.push({
            url: item.document.url ?? item.document.id,
            label: item.document.label,
            html: item.html,
          });
        }
        const wallNote = item.form ? applicationFormNote(item.form) : null;
        if (wallNote) notes.push(wallNote);
        for (const note of item.notes) notes.push(note);
      } else {
        notes.push(`Could not read ${describe(item.link)}: ${item.message}`);
      }
    }
  }
  return { documents, read, pages };
}

function assemble(
  documents: GrantSourceDocument[],
  notes: string[],
  options: { complete?: boolean } = {},
): GrantSourcePackage {
  const text: string[] = [];
  let characters = 0;
  let truncated = options.complete === false;
  for (const [index, document] of documents.entries()) {
    const header = `\n\n===== SOURCE ${index + 1}: ${document.label} =====\n\n`;
    const remaining = MAX_TOTAL_SOURCE_CHARACTERS - characters;
    if (remaining <= header.length) {
      truncated = true;
      notes.push(
        `Reading stopped before ${document.label}: the ${MAX_TOTAL_SOURCE_CHARACTERS.toLocaleString("en-US")}-character safety cap was reached.`,
      );
      continue;
    }
    const body =
      document.text.length > remaining - header.length
        ? document.text.slice(0, remaining - header.length)
        : document.text;
    if (body.length < document.text.length) {
      truncated = true;
      notes.push(
        `Reading stopped inside ${document.label} at the ${MAX_TOTAL_SOURCE_CHARACTERS.toLocaleString("en-US")}-character safety cap.`,
      );
    }
    text.push(header, body);
    characters += header.length + body.length;
  }
  return {
    documents,
    text: text.join("").trim(),
    characters,
    truncated,
    notes,
    limits: readerLimitReport(notes),
  };
}

/**
 * Read the full text of a grant notice and every linked guideline document.
 */
export async function readGrantDocumentFromUrl(value: string): Promise<GrantSourcePackage> {
  const notes: string[] = [];
  const {
    document: primary,
    html,
    form: primaryForm,
    notes: primaryNotes,
  } = await readOneUrl(value);
  const documents: GrantSourceDocument[] = [primary];
  notes.push(...primaryNotes);
  const primaryNote = primaryForm ? applicationFormNote(primaryForm) : null;
  if (primaryNote) notes.push(primaryNote);

  if (!html) return assemble(documents, notes);

  const mergedLinks = new Map<string, { url: string; label: string }>();
  let primaryOverflow = 0;
  for (const link of [
    ...discoverGrantDocumentLinks(
      html,
      primary.url ?? value,
      MAX_DISCOVERED_DOCUMENT_LINKS,
      (omitted) => {
        primaryOverflow = omitted;
      },
    ),
    ...discoverEmbeddedFormLinks(html, primary.url ?? value),
  ]) {
    if (!mergedLinks.has(link.url)) mergedLinks.set(link.url, link);
  }
  if (primaryOverflow > 0) {
    notes.push(
      `This page listed at least ${MAX_DISCOVERED_DOCUMENT_LINKS + primaryOverflow} candidate links; AutoGrant considered the first ${MAX_DISCOVERED_DOCUMENT_LINKS}. Open any other linked rules or upload them for a complete check.`,
    );
  }
  const links = [...mergedLinks.values()];
  // Keep direct documents and the most relevant pages first. The relevance
  // filter already drops unrelated site navigation; the remaining pages are
  // the grant's own rules, so read up to twelve of them inside the same
  // 25-document cap and leave slots for linked PDFs and worksheets.
  const attempted: Array<{ url: string; label: string }> = [];
  let linkedHtmlPages = 0;
  for (const link of links) {
    const direct = /\.(?:pdf|docx?|xlsx?)(?:$|[?#])|tally\.so|docs\.google\.com\/(?:forms|document\/d|spreadsheets\/d)|forms\.gle/iu.test(
      link.url,
    );
    if (!direct) {
      if (linkedHtmlPages >= 12) continue;
      linkedHtmlPages += 1;
    }
    attempted.push(link);
    if (attempted.length >= MAX_LINKED_DOCUMENTS) break;
  }
  const {
    documents: linkedDocuments,
    read,
    pages,
  } = await readLinkedDocuments(
    attempted,
    (link) => `linked grant document ${link.url}`,
    notes,
  );
  documents.push(...linkedDocuments);

  // A grant site often puts the real rules one click deeper: the guidelines
  // page links the eligibility page, FAQ, scoring rubric or the PDF notice.
  // Follow links from the pages just read, once, within the same host or to a
  // direct document/form link. Never crawl the whole site.
  const seenUrls = new Set<string>([
    primary.url ?? value,
    ...links.map((link) => link.url),
  ]);
  const secondCandidates: Array<{ url: string; label: string }> = [];
  for (const page of pages) {
    let pageHost = "";
    try {
      pageHost = new URL(page.url).hostname;
    } catch {
      pageHost = "";
    }
    // A Tally/Google form embed is a form, not a guideline page. Its own
    // nav links (for example /embed/ID -> /r/ID) repeat the same questions.
    if (/(?:^|\.)tally\.so$/iu.test(pageHost)) continue;
    // A general FAQ page carries the site-wide navigation. Its text is already
    // read; following its links pulls in every unrelated FAQ on the site.
    if (/\bfaqs?\b|frequently[-_ ]?asked|\bquestions\b/iu.test(`${page.url} ${page.label}`)) {
      continue;
    }
    for (const link of [
      ...discoverGrantDocumentLinks(page.html, page.url),
      ...discoverEmbeddedFormLinks(page.html, page.url),
    ]) {
      if (seenUrls.has(link.url)) continue;
      let sameHost = false;
      try {
        sameHost = new URL(link.url).hostname === pageHost;
      } catch {
        sameHost = false;
      }
      const directDocument =
        /\.(?:pdf|docx?|xlsx?)(?:$|[?#])|tally\.so|docs\.google\.com\/(?:forms|document\/d|spreadsheets\/d)|forms\.gle/iu.test(
          link.url,
        );
      if (!sameHost && !directDocument) continue;
      seenUrls.add(link.url);
      secondCandidates.push(link);
    }
  }
  const remainingSlots = Math.max(0, MAX_LINKED_DOCUMENTS - attempted.length);
  const secondAttempted = secondCandidates.slice(0, remainingSlots);
  const secondRead = await readLinkedDocuments(
    secondAttempted,
    (link) => `linked grant document ${link.url}`,
    notes,
  );
  documents.push(...secondRead.documents);

  if (attempted.length > read) {
    notes.push(
      `${attempted.length - read} linked document(s) could not be read; the checklist may be incomplete.`,
    );
  }
  if (links.length > attempted.length) {
    notes.push(
      `This page links ${links.length} guideline documents; AutoGrant read the first ${attempted.length}. Open the remaining links or upload them for a complete check.`,
    );
  }
  if (secondAttempted.length > secondRead.read) {
    notes.push(
      `${secondAttempted.length - secondRead.read} linked document(s) found on guideline pages could not be read; the checklist may be incomplete.`,
    );
  }
  if (secondCandidates.length > secondAttempted.length) {
    notes.push(
      `Guideline pages link ${secondCandidates.length} more grant pages or documents; AutoGrant read the first ${secondAttempted.length} within the ${MAX_LINKED_DOCUMENTS}-document limit. Open the remaining links for a complete check.`,
    );
  }

  return assemble(documents, notes, {
    complete:
      links.length <= attempted.length && secondCandidates.length <= secondAttempted.length,
  });
}

const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
};

function resolveMime(fileName: string, mimeType: string) {
  const declared = mimeType.trim().toLowerCase();
  if (declared && declared !== "application/octet-stream") return declared;
  const extension = fileName.split(".").pop()?.toLowerCase() ?? "";
  return MIME_BY_EXTENSION[extension] ?? declared;
}

/**
 * Read an uploaded grant notice (PDF, DOCX, TXT, Markdown, or a photo/scan)
 * in full. Images are transcribed by the vision model.
 */
export async function readGrantDocumentFromUpload(input: {
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
}): Promise<GrantSourcePackage> {
  if (!input.bytes.length) throw new Error("The uploaded grant document is empty.");
  if (input.bytes.byteLength > MAX_SOURCE_BYTES) {
    throw new Error(
      `The uploaded grant document is larger than the ${Math.round(MAX_SOURCE_BYTES / 1_000_000)} MB reading limit.`,
    );
  }
  const mime = resolveMime(input.fileName, input.mimeType);
  if (!Object.values(MIME_BY_EXTENSION).includes(mime)) {
    throw new Error(
      "This file type cannot be read. Upload the grant notice as PDF, DOCX, TXT, Markdown, JPG, or PNG.",
    );
  }
  const text = normalizeDocumentText(await extractDocumentText(input.bytes, mime));
  if (!text) {
    throw new Error(
      "No readable text was found in the uploaded grant document. Upload a text-searchable PDF or DOCX, or a clear photo.",
    );
  }
  const kind: GrantSourceKind =
    mime === "application/pdf"
      ? "pdf"
      : mime.includes("wordprocessingml")
        ? "docx"
        : mime.startsWith("image/")
          ? "image"
          : "text";
  const document: GrantSourceDocument = {
    id: `upload:${input.fileName}`,
    label: input.fileName,
    url: null,
    kind,
    characters: text.length,
    text,
  };
  return assemble([document], []);
}

/**
 * Grants.gov support.
 *
 * The public catalog lists federal opportunities by Grants.gov ID, but the
 * opportunity *page* is a JavaScript app and the search API only returns a
 * short synopsis. The full NOFO lives in the opportunity's attachment folder.
 * These helpers fetch that folder so a federal grant can be read in full too.
 */

export const GRANTS_GOV_API = "https://api.grants.gov/v1/api";
export const GRANTS_GOV_ATTACHMENT_BASE =
  "https://apply07.grants.gov/grantsws/rest/opportunity/att/download";

export type GrantsGovAttachment = {
  id: string;
  name: string;
  mimeType: string;
  url?: string;
};

export type GrantsGovOpportunity = {
  id: string;
  title: string;
  synopsisText: string;
  attachments: GrantsGovAttachment[];
};

/** Pull a Grants.gov opportunity id out of the URLs AutoGrant stores. */
export function grantsGovOpportunityIdFromUrl(value: string): string | null {
  const match = /grants\.gov\/(?:search-results-detail|opportunity|apply)\/(\d{3,})/iu.exec(value);
  return match?.[1] ?? null;
}

export function grantsGovAttachmentUrl(attachmentId: string) {
  return `${GRANTS_GOV_ATTACHMENT_BASE}/${attachmentId}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function asMoney(value: unknown): string {
  const amount = typeof value === "number" ? value : Number(asText(value).replace(/[$,]/gu, ""));
  return Number.isFinite(amount) && amount > 0 ? `$${amount.toLocaleString("en-US")}` : "";
}

/** Turn a fetchOpportunity response into readable synopsis text plus attachments. */
export function parseGrantsGovOpportunity(payload: unknown): GrantsGovOpportunity {
  const root = asRecord(payload) ?? {};
  const data = asRecord(root["data"]) ?? root;
  const synopsis = asRecord(data["synopsis"]) ?? asRecord(data["forecast"]) ?? {};
  const title = asText(data["opportunityTitle"]) || asText(synopsis["opportunityTitle"]);
  const number = asText(data["opportunityNumber"]);
  const applicantTypes = Array.isArray(synopsis["applicantTypes"])
    ? synopsis["applicantTypes"]
        .map(asRecord)
        .filter((item): item is Record<string, unknown> => item !== null)
        .map((item) => asText(item["description"]))
        .filter(Boolean)
    : [];

  const lines = [
    "Notice of Funding Opportunity",
    title ? `Program: ${title}` : "",
    number ? `Opportunity number: ${number}` : "",
    asText(synopsis["agencyName"]) ? `Agency: ${asText(synopsis["agencyName"])}` : "",
    asText(synopsis["responseDate"]) ? `Closing date: ${asText(synopsis["responseDate"])}` : "",
    asMoney(synopsis["awardCeiling"]) ? `Award ceiling: ${asMoney(synopsis["awardCeiling"])}` : "",
    asMoney(synopsis["awardFloor"]) ? `Award floor: ${asMoney(synopsis["awardFloor"])}` : "",
    asMoney(synopsis["estimatedFunding"])
      ? `Estimated total funding: ${asMoney(synopsis["estimatedFunding"])}`
      : "",
    asText(synopsis["numberOfAwards"])
      ? `Expected awards: ${asText(synopsis["numberOfAwards"])}`
      : "",
    asText(synopsis["costSharing"]) ? `Cost sharing: ${asText(synopsis["costSharing"])}` : "",
    applicantTypes.length ? `Eligible applicants: ${applicantTypes.join("; ")}` : "",
    "",
    asText(synopsis["synopsisDesc"]) ? "Description" : "",
    htmlToText(asText(synopsis["synopsisDesc"])),
    "",
    asText(synopsis["applicantEligibilityDesc"]) ? "Eligibility" : "",
    htmlToText(asText(synopsis["applicantEligibilityDesc"])),
    "",
    asText(synopsis["responseDateDesc"]) ? "Submission instructions" : "",
    asText(synopsis["responseDateDesc"]),
  ].filter((line, index, all) => line !== "" || all[index - 1] !== "");

  const folders = Array.isArray(data["synopsisAttachmentFolders"])
    ? data["synopsisAttachmentFolders"]
        .map(asRecord)
        .filter((item): item is Record<string, unknown> => item !== null)
    : [];
  // Read every attachment folder. When a revised announcement exists, skip the
  // superseded "Full Announcement" copy but keep supporting-document folders.
  const hasRevised = folders.some((folder) =>
    /^revised full announcement$/iu.test(asText(folder["folderType"]).trim()),
  );
  const chosenFolders = folders.filter(
    (folder) => !(hasRevised && /^full announcement$/iu.test(asText(folder["folderType"]).trim())),
  );
  const folderAttachments = chosenFolders.flatMap((folder) =>
    Array.isArray(folder["synopsisAttachments"])
      ? folder["synopsisAttachments"]
          .map(asRecord)
          .filter((item): item is Record<string, unknown> => item !== null)
          .map((item) => ({
            id: asText(item["id"]),
            name: asText(item["fileName"]) || asText(item["fileDescription"]) || "Attachment",
            mimeType: asText(item["mimeType"]),
          }))
          .filter((item) => item.id)
      : [],
  );
  const documentUrls = Array.isArray(data["synopsisDocumentURLs"])
    ? data["synopsisDocumentURLs"]
        .map((item) => (typeof item === "string" ? item : asText(asRecord(item)?.["url"])))
        .filter(Boolean)
    : [];
  const uniqueAttachments = folderAttachments.filter(
    (attachment, index, all) => all.findIndex((item) => item.id === attachment.id) === index,
  );
  const attachments: GrantsGovAttachment[] = uniqueAttachments.length
    ? uniqueAttachments
    : documentUrls.map((url, index) => ({
        id: `url-${index + 1}`,
        name: url.split("/").pop() || `Document ${index + 1}`,
        mimeType: "",
        url,
      }));

  return {
    id: asText(data["id"]),
    title: title || number || "Grants.gov opportunity",
    synopsisText: normalizeDocumentText(lines.join("\n")),
    attachments,
  };
}

/** Read a Grants.gov opportunity's synopsis and every attached NOFO document. */
export async function readGrantsGovOpportunity(opportunityId: string): Promise<GrantSourcePackage> {
  if (!/^\d{3,}$/u.test(opportunityId)) {
    throw new Error("That is not a valid Grants.gov opportunity ID.");
  }
  const response = await fetch(`${GRANTS_GOV_API}/fetchOpportunity`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(25_000),
    body: JSON.stringify({ opportunityId: Number(opportunityId) }),
  });
  if (!response.ok) {
    throw new Error(`Grants.gov returned HTTP ${response.status} for this opportunity.`);
  }
  const parsed = parseGrantsGovOpportunity(await response.json());
  if (!parsed.synopsisText.trim()) {
    throw new Error("Grants.gov returned no readable synopsis for this opportunity.");
  }
  const notes: string[] = [];
  const documents: GrantSourceDocument[] = [
    {
      id: `grants-gov:${opportunityId}`,
      label: `${parsed.title} — Grants.gov synopsis`,
      url: `https://www.grants.gov/search-results-detail/${opportunityId}`,
      kind: "html",
      characters: parsed.synopsisText.length,
      text: parsed.synopsisText,
    },
  ];
  const attempted = parsed.attachments.slice(0, MAX_LINKED_DOCUMENTS);
  const attachmentLinks = attempted.map((attachment) => ({
    url: attachment.url ?? grantsGovAttachmentUrl(attachment.id),
    label: attachment.name || "Attachment",
  }));
  const { documents: attachmentDocuments, read } = await readLinkedDocuments(
    attachmentLinks,
    (link) => `Grants.gov attachment ${link.label}`,
    notes,
  );
  documents.push(...attachmentDocuments);
  if (attempted.length > read) {
    notes.push(
      `${attempted.length - read} Grants.gov attachment(s) could not be read; confirm the full NOFO on Grants.gov.`,
    );
  }
  if (parsed.attachments.length > attempted.length) {
    notes.push(
      `Grants.gov lists ${parsed.attachments.length - attempted.length} more attachment(s); AutoGrant reads up to ${MAX_LINKED_DOCUMENTS} per opportunity.`,
    );
  }
  return assemble(documents, notes);
}
