/**
 * Autonomous owner-only SEO site audit.
 *
 * It crawls the public AutoGrant marketing site and checks the same
 * no-credit basics as OpenSEO's site audit: status codes, titles, meta
 * descriptions, headings, canonicals, alt text, duplicate metadata and
 * broken internal links. It makes no DataForSEO calls and no AI model calls.
 *
 * The crawl is split into small chunks so it fits inside a Cloudflare Worker's
 * per-request subrequest limit. A checkpoint in owner metadata lets the next
 * chunk continue on another request. The final report is compact enough to
 * live in owner metadata, so no database migration is needed.
 */

export type SiteAuditSeverity = "critical" | "warning" | "info";

type SiteAuditIssueDefinition = {
  severity: SiteAuditSeverity;
  label: string;
  fix: string;
};

export const SITE_AUDIT_ISSUE_TYPES = {
  "server-error": {
    severity: "critical",
    label: "Server error (5xx)",
    fix: "Fix the server error, or redirect this page to a live one.",
  },
  "broken-internal-link": {
    severity: "critical",
    label: "Broken internal link",
    fix: "Update or remove the link that points to a broken page.",
  },
  "missing-title": {
    severity: "critical",
    label: "Missing title tag",
    fix: "Add a unique title of 50 to 60 characters.",
  },
  "fetch-failed": {
    severity: "warning",
    label: "Page did not load",
    fix: "Check that the page answers for visitors and search engines.",
  },
  "broken-page": {
    severity: "warning",
    label: "Page returns an error (4xx)",
    fix: "Restore the page or redirect it, and remove it from the sitemap.",
  },
  "duplicate-title": {
    severity: "warning",
    label: "Duplicate title",
    fix: "Write a unique title for each page.",
  },
  "duplicate-meta-description": {
    severity: "warning",
    label: "Duplicate meta description",
    fix: "Write a unique meta description for each page.",
  },
  "missing-meta-description": {
    severity: "warning",
    label: "Missing meta description",
    fix: "Add a description of 70 to 160 characters.",
  },
  "missing-h1": {
    severity: "warning",
    label: "Missing H1 heading",
    fix: "Add one H1 heading that names the page topic.",
  },
  "multiple-h1": {
    severity: "warning",
    label: "Multiple H1 headings",
    fix: "Keep one H1 heading, and make the others H2 or H3.",
  },
  "thin-content": {
    severity: "warning",
    label: "Thin content",
    fix: "Add useful text, or merge this page into a stronger one.",
  },
  "images-missing-alt": {
    severity: "warning",
    label: "Images missing alt text",
    fix: "Add short alt text to meaningful images.",
  },
  "canonical-conflict": {
    severity: "warning",
    label: "Conflicting canonical signals",
    fix: "Use one canonical URL in either the HTML head or the Link header.",
  },
  "title-too-long": {
    severity: "info",
    label: "Title too long",
    fix: "Shorten the title to 60 characters or fewer.",
  },
  "title-too-short": {
    severity: "info",
    label: "Title too short",
    fix: "Make the title more descriptive, about 50 to 60 characters.",
  },
  "meta-description-too-long": {
    severity: "info",
    label: "Meta description too long",
    fix: "Shorten the meta description to 160 characters or fewer.",
  },
  "meta-description-too-short": {
    severity: "info",
    label: "Meta description too short",
    fix: "Describe the page in 70 to 160 characters.",
  },
  "canonicalized-page": {
    severity: "info",
    label: "Canonical points to another URL",
    fix: "Leave it for a view variant, or give this page its own URL to rank.",
  },
  "noindex-page": {
    severity: "info",
    label: "Page asks search engines not to index it",
    fix: "Remove the noindex rule if this page should rank.",
  },
  "heading-level-skip": {
    severity: "info",
    label: "Heading level skipped",
    fix: "Do not jump from one heading level to a deeper one.",
  },
} as const satisfies Record<string, SiteAuditIssueDefinition>;

export type SiteAuditIssueType = keyof typeof SITE_AUDIT_ISSUE_TYPES;

export type SiteAuditIssue = {
  key: string;
  type: SiteAuditIssueType;
  /** Path and query on the audited site, for example "/platform?service=trial". */
  page: string;
  detail: string;
};

export type SiteAuditCounts = { critical: number; warning: number; info: number };

export type SiteAuditReport = {
  auditedAt: string;
  siteUrl: string;
  pagesCrawled: number;
  sitemapUrls: number;
  internalLinks: number;
  complete: boolean;
  counts: SiteAuditCounts;
  issues: SiteAuditIssue[];
};

export type SiteAuditRunSummary = {
  at: string;
  pages: number;
  critical: number;
  warning: number;
  info: number;
  complete: boolean;
};

export type FixedSiteAuditIssue = {
  key: string;
  type: SiteAuditIssueType;
  page: string;
  detail: string;
};

// The real public app. www.autogrant.ai is a different site on another host,
// so the audit must not use it. SEO_AUDIT_SITE_URL overrides this when the
// owner connects a custom domain.
export const SITE_AUDIT_DEFAULT_SITE_URL =
  "https://makersmarks-autogrant-ai.jeremiahdaniels95.workers.dev";
export const SITE_AUDIT_META_KEY = "autogrant_site_audit";
export const SITE_AUDIT_USER_AGENT =
  "AutoGrant-SiteAudit/1.0 (+https://makersmarks-autogrant-ai.jeremiahdaniels95.workers.dev)";
export const SITE_AUDIT_MIN_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const SITE_AUDIT_RETRY_MS = 24 * 60 * 60 * 1000;
export const SITE_AUDIT_FORCE_COOLDOWN_MS = 60 * 60 * 1000;
export const SITE_AUDIT_MAX_STORED_CHARS = 7000;
export const SITE_AUDIT_MAX_STORED_ISSUES = 40;
export const SITE_AUDIT_HISTORY_RUNS = 6;
export const SITE_AUDIT_MAX_PREVIOUS_KEYS = 100;
export const SITE_AUDIT_DEFAULT_MAX_PAGES = 80;
// One page per invocation keeps HTML parsing under the Workers Free 10 ms CPU limit.
export const SITE_AUDIT_DEFAULT_CHUNK_SIZE = 1;
export const SITE_AUDIT_CONCURRENCY = 6;
export const SITE_AUDIT_TIMEOUT_MS = 8000;
export const SITE_AUDIT_MAX_HTML_CHARS = 1_200_000;

export function issueTypeInfo(
  type: string,
): (SiteAuditIssueDefinition & { type: SiteAuditIssueType }) | null {
  if (!Object.prototype.hasOwnProperty.call(SITE_AUDIT_ISSUE_TYPES, type)) return null;
  const typed = type as SiteAuditIssueType;
  return { type: typed, ...SITE_AUDIT_ISSUE_TYPES[typed] };
}

function severityRank(severity: SiteAuditSeverity): number {
  return severity === "critical" ? 0 : severity === "warning" ? 1 : 2;
}

export function issueKey(type: SiteAuditIssueType, page: string, dedupe = ""): string {
  return dedupe ? `${type}|${page}|${dedupe}` : `${type}|${page}`;
}

function issueSeverity(issue: Pick<SiteAuditIssue, "type">): SiteAuditSeverity {
  return issueTypeInfo(issue.type)?.severity ?? "info";
}

function pushIssue(
  list: SiteAuditIssue[],
  type: SiteAuditIssueType,
  page: string,
  detail: string,
  dedupe = "",
): void {
  const cleanPage = page.slice(0, 200);
  const key = issueKey(type, cleanPage, dedupe.slice(0, 200));
  if (list.some((issue) => issue.key === key)) return;
  list.push({
    key,
    type,
    page: cleanPage,
    detail: detail.replace(/\s+/gu, " ").trim().slice(0, 160),
  });
}

function sortedIssues(issues: readonly SiteAuditIssue[]): SiteAuditIssue[] {
  const seen = new Set<string>();
  const out: SiteAuditIssue[] = [];
  for (const issue of issues) {
    if (seen.has(issue.key)) continue;
    seen.add(issue.key);
    out.push(issue);
  }
  return out.sort(
    (left, right) =>
      severityRank(issueSeverity(left)) - severityRank(issueSeverity(right)) ||
      left.type.localeCompare(right.type) ||
      left.page.localeCompare(right.page) ||
      left.key.localeCompare(right.key),
  );
}

export function describeIssueKey(key: string): FixedSiteAuditIssue | null {
  const first = key.indexOf("|");
  if (first <= 0) return null;
  const type = key.slice(0, first);
  const rest = key.slice(first + 1);
  const next = rest.indexOf("|");
  const page = (next < 0 ? rest : rest.slice(0, next)).slice(0, 200);
  const dedupe = next < 0 ? "" : rest.slice(next + 1);
  const info = issueTypeInfo(type);
  if (!info || !page.startsWith("/")) return null;
  return {
    key,
    type: info.type,
    page,
    detail: dedupe ? `Link target: ${dedupe}`.slice(0, 160) : "",
  };
}

// ---------------------------------------------------------------------------
// URL and HTML helpers
// ---------------------------------------------------------------------------

export function resolveAuditUrl(raw: string, base?: string): string | null {
  const value = raw.trim();
  if (!value || value.startsWith("#") || /^(?:javascript|mailto|tel|data):/iu.test(value))
    return null;
  try {
    const url = base ? new URL(value, base) : new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    url.hash = "";
    if (!url.pathname) url.pathname = "/";
    return url.toString();
  } catch {
    return null;
  }
}

export function pagePathOf(url: string): string {
  try {
    const parsed = new URL(url);
    const path = `${parsed.pathname || "/"}${parsed.search}`;
    return (path || "/").slice(0, 200);
  } catch {
    return "/";
  }
}

const NON_HTML_FILE =
  /\.(?:csv|tsv|pdf|zip|gz|png|jpe?g|gif|svg|webp|avif|ico|css|js|mjs|xml|json|txt|rtf|docx?|xlsx?|pptx?|mp[34]|mov|webm|woff2?|ttf|eot)$/iu;

function isCrawlablePage(url: URL): boolean {
  return !NON_HTML_FILE.test(url.pathname);
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
};
const HEX_ENTITY_RE = /&#x([0-9a-f]+);/giu;
const DEC_ENTITY_RE = /&#(\d+);/gu;
const NAMED_ENTITY_RE = /&([a-z]+);/giu;
const WHITESPACE_RE = /\s+/gu;
const SPECIAL_BLOCK_CLOSE: Record<string, RegExp> = {
  script: /<\/script\s*>/giu,
  style: /<\/style\s*>/giu,
  noscript: /<\/noscript\s*>/giu,
  template: /<\/template\s*>/giu,
  svg: /<\/svg\s*>/giu,
  title: /<\/title\s*>/giu,
};

function decodeCodePoint(raw: number): string {
  try {
    return Number.isFinite(raw) && raw > 0 ? String.fromCodePoint(raw) : " ";
  } catch {
    return " ";
  }
}

function decodeEntities(value: string): string {
  if (value.indexOf("&") < 0) return value;
  return value
    .replace(HEX_ENTITY_RE, (_, hex: string) => decodeCodePoint(Number.parseInt(hex, 16)))
    .replace(DEC_ENTITY_RE, (_, dec: string) => decodeCodePoint(Number.parseInt(dec, 10)))
    .replace(NAMED_ENTITY_RE, (match, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? match);
}

function cleanText(value: string): string {
  return decodeEntities(value).replace(WHITESPACE_RE, " ").trim();
}

// JavaScript whitespace, used for both HTML attributes and visible-text words.
function isSpaceCode(code: number): boolean {
  if (code === 32 || (code >= 9 && code <= 13)) return true;
  if (code < 127) return false;
  return (
    code === 160 ||
    code === 5760 ||
    (code >= 8192 && code <= 8202) ||
    code === 8232 ||
    code === 8233 ||
    code === 8239 ||
    code === 8287 ||
    code === 12288 ||
    code === 65279
  );
}

function isAsciiAlnum(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function countWordsInString(text: string): number {
  let count = 0;
  let inWord = false;
  let hasAlnum = false;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (isSpaceCode(code)) {
      if (inWord && hasAlnum) count += 1;
      inWord = false;
      hasAlnum = false;
    } else {
      inWord = true;
      if (isAsciiAlnum(code)) hasAlnum = true;
    }
  }
  return count + (inWord && hasAlnum ? 1 : 0);
}

function countWordsInHtml(html: string, start: number, end: number): number {
  let count = 0;
  let inWord = false;
  let hasAlnum = false;
  for (let index = start; index < end; index += 1) {
    const code = html.charCodeAt(index);
    if (isSpaceCode(code)) {
      if (inWord && hasAlnum) count += 1;
      inWord = false;
      hasAlnum = false;
    } else {
      inWord = true;
      if (isAsciiAlnum(code)) hasAlnum = true;
    }
  }
  return count + (inWord && hasAlnum ? 1 : 0);
}

function findTagEnd(html: string, from: number): number {
  let index = from;
  while (index < html.length) {
    const code = html.charCodeAt(index);
    if (code === 62) return index;
    if (code === 34 || code === 39) {
      const quoteEnd = html.indexOf(code === 34 ? '"' : "'", index + 1);
      if (quoteEnd < 0) return -1;
      index = quoteEnd + 1;
      continue;
    }
    index += 1;
  }
  return -1;
}

function findTagClose(
  html: string,
  from: number,
  name: string,
): { start: number; end: number } | null {
  const pattern = SPECIAL_BLOCK_CLOSE[name];
  if (!pattern) return null;
  pattern.lastIndex = from;
  const match = pattern.exec(html);
  if (!match) return null;
  return { start: match.index, end: match.index + match[0].length };
}

const WANTED_META_ATTRS: Record<string, true> = { name: true, content: true };
const WANTED_LINK_ATTRS: Record<string, true> = { rel: true, href: true };
const WANTED_HREF_ATTR: Record<string, true> = { href: true };
const WANTED_ALT_ATTR: Record<string, true> = { alt: true };
const MAX_WANTED_ATTR_LENGTH = 7;

/** Read only the named attributes; all other attribute values are skipped. */
function parseWantedAttributes(
  html: string,
  start: number,
  end: number,
  wanted: Record<string, true>,
): Record<string, string> {
  const attrs: Record<string, string> = {};
  let index = start;
  while (index < end) {
    while (index < end) {
      const code = html.charCodeAt(index);
      if (isSpaceCode(code) || code === 47 || code === 61) index += 1;
      else break;
    }
    if (index >= end) break;
    const nameStart = index;
    while (index < end) {
      const code = html.charCodeAt(index);
      if (isSpaceCode(code) || code === 61 || code === 47 || code === 62) break;
      index += 1;
    }
    const nameEnd = index;
    while (index < end && isSpaceCode(html.charCodeAt(index))) index += 1;
    let valueStart = -1;
    let valueEnd = -1;
    if (index < end && html.charCodeAt(index) === 61) {
      index += 1;
      while (index < end && isSpaceCode(html.charCodeAt(index))) index += 1;
      if (index < end) {
        const quote = html.charCodeAt(index);
        if (quote === 34 || quote === 39) {
          index += 1;
          const close = html.indexOf(quote === 34 ? '"' : "'", index);
          if (close >= 0 && close < end) {
            valueStart = index;
            valueEnd = close;
            index = close + 1;
          } else {
            valueStart = index;
            valueEnd = end;
            index = end;
          }
        } else {
          valueStart = index;
          while (index < end) {
            const code = html.charCodeAt(index);
            if (
              isSpaceCode(code) ||
              code === 34 ||
              code === 39 ||
              code === 61 ||
              code === 60 ||
              code === 62 ||
              code === 96
            ) {
              break;
            }
            index += 1;
          }
          valueEnd = index;
        }
      }
    }
    if (nameEnd - nameStart <= MAX_WANTED_ATTR_LENGTH) {
      const name = html.slice(nameStart, nameEnd).toLowerCase();
      if (wanted[name] && !(name in attrs)) {
        attrs[name] = valueStart >= 0 ? cleanText(html.slice(valueStart, valueEnd)) : "";
      }
    }
  }
  return attrs;
}

export type ParsedHtmlDocument = {
  title: string | null;
  metaDescription: string | null;
  canonicalUrl: string | null;
  robotsMeta: string;
  h1Count: number;
  headingSkip: boolean;
  wordCount: number;
  imagesTotal: number;
  imagesMissingAlt: number;
  links: string[];
};

/**
 * Parse the audit fields in one pass over the document. Skipped blocks are
 * jumped over by index instead of rebuilding the whole HTML string, and plain
 * text is word-counted in place, so large pages use much less CPU.
 */
export function parseHtmlDocument(html: string, pageUrl: string): ParsedHtmlDocument {
  const length = html.length;
  let title: string | null = null;
  let titleSeen = false;
  let metaDescription: string | null = null;
  let robotsMeta = "";
  let canonicalUrl: string | null = null;
  let h1Count = 0;
  let previousHeading = 0;
  let headingSkip = false;
  let imagesTotal = 0;
  let imagesMissingAlt = 0;
  const links = new Set<string>();
  const resolvedHrefs = new Map<string, string | null>();
  let wordCount = 0;
  let headClosed = false;

  const addVisibleText = (start: number, end: number) => {
    if (start >= end) return;
    const amp = html.indexOf("&", start);
    if (amp >= 0 && amp < end) {
      wordCount += countWordsInString(decodeEntities(html.slice(start, end)));
      return;
    }
    wordCount += countWordsInHtml(html, start, end);
  };

  let pos = 0;
  while (pos < length) {
    const lt = html.indexOf("<", pos);
    if (lt < 0) {
      addVisibleText(pos, length);
      break;
    }
    if (lt > pos) addVisibleText(pos, lt);

    const first = html.charCodeAt(lt + 1);
    if (first === 33 && html.charCodeAt(lt + 2) === 45 && html.charCodeAt(lt + 3) === 45) {
      const commentEnd = html.indexOf("-->", lt + 4);
      if (commentEnd >= 0) {
        pos = commentEnd + 3;
        continue;
      }
      const tagEnd = findTagEnd(html, lt + 4);
      if (tagEnd >= 0) {
        pos = tagEnd + 1;
        continue;
      }
      addVisibleText(lt, length);
      break;
    }

    if (first === 47) {
      let index = lt + 2;
      const nameStart = index;
      while (index < length && isAsciiAlnum(html.charCodeAt(index))) index += 1;
      const name = html.slice(nameStart, index).toLowerCase();
      const tagEnd = findTagEnd(html, index);
      if (tagEnd < 0) {
        addVisibleText(lt, length);
        break;
      }
      if (name === "head" && !headClosed) {
        let onlySpace = true;
        for (let at = index; at < tagEnd; at += 1) {
          if (!isSpaceCode(html.charCodeAt(at))) {
            onlySpace = false;
            break;
          }
        }
        if (onlySpace) {
          wordCount = 0;
          headClosed = true;
        }
      }
      pos = tagEnd + 1;
      continue;
    }

    const isLetter = (first >= 65 && first <= 90) || (first >= 97 && first <= 122);
    if (!isLetter) {
      if (first === 33 || first === 63) {
        const tagEnd = findTagEnd(html, lt + 2);
        if (tagEnd >= 0) {
          pos = tagEnd + 1;
          continue;
        }
      }
      addVisibleText(lt, lt + 1);
      pos = lt + 1;
      continue;
    }

    let index = lt + 1;
    const nameStart = index;
    while (index < length && isAsciiAlnum(html.charCodeAt(index))) index += 1;
    const nameEnd = index;
    const name = html.slice(nameStart, nameEnd).toLowerCase();
    const tagEnd = findTagEnd(html, nameEnd);
    if (tagEnd < 0) {
      addVisibleText(lt, length);
      break;
    }

    if (name === "title" && !titleSeen) {
      titleSeen = true;
      const close = findTagClose(html, tagEnd + 1, "title");
      if (close) {
        const raw = html.slice(tagEnd + 1, close.start);
        title = cleanText(raw).slice(0, 320) || null;
        addVisibleText(tagEnd + 1, close.start);
        pos = close.end;
        continue;
      }
      pos = tagEnd + 1;
      continue;
    }

    if (
      name === "script" ||
      name === "style" ||
      name === "noscript" ||
      name === "template" ||
      name === "svg"
    ) {
      const close = findTagClose(html, tagEnd + 1, name);
      pos = close ? close.end : tagEnd + 1;
      continue;
    }

    if (name === "meta" && (metaDescription === null || !robotsMeta)) {
      const attrs = parseWantedAttributes(html, nameEnd, tagEnd, WANTED_META_ATTRS);
      const metaName = (attrs["name"] ?? "").toLowerCase();
      const content = attrs["content"] ?? "";
      if (metaName === "description" && metaDescription === null && content.trim()) {
        metaDescription = content.trim().slice(0, 500);
      }
      if (metaName === "robots" && !robotsMeta) robotsMeta = content.toLowerCase();
    } else if (name === "link" && !canonicalUrl) {
      const attrs = parseWantedAttributes(html, nameEnd, tagEnd, WANTED_LINK_ATTRS);
      const rel = (attrs["rel"] ?? "").toLowerCase().split(/\s+/u);
      if (rel.includes("canonical") && attrs["href"]) {
        canonicalUrl = resolveAuditUrl(attrs["href"], pageUrl);
      }
    } else if (name === "img") {
      imagesTotal += 1;
      const attrs = parseWantedAttributes(html, nameEnd, tagEnd, WANTED_ALT_ATTR);
      if (!("alt" in attrs)) imagesMissingAlt += 1;
    } else if (name === "a") {
      const attrs = parseWantedAttributes(html, nameEnd, tagEnd, WANTED_HREF_ATTR);
      const href = attrs["href"] ?? "";
      let resolved = resolvedHrefs.get(href);
      if (resolved === undefined) {
        resolved = resolveAuditUrl(href, pageUrl);
        resolvedHrefs.set(href, resolved);
      }
      if (resolved) links.add(resolved);
    } else if (name.length === 2 && name.charCodeAt(0) === 104) {
      const levelCode = name.charCodeAt(1);
      if (levelCode >= 49 && levelCode <= 54) {
        const level = levelCode - 48;
        if (level === 1) h1Count += 1;
        if (previousHeading > 0 && level > previousHeading + 1) headingSkip = true;
        previousHeading = level;
      }
    }

    pos = tagEnd + 1;
  }

  return {
    title,
    metaDescription,
    canonicalUrl,
    robotsMeta,
    h1Count,
    headingSkip,
    wordCount,
    imagesTotal,
    imagesMissingAlt,
    links: [...links],
  };
}

export function parseLinkHeaderCanonical(header: string | null, pageUrl: string): string | null {
  if (!header) return null;
  for (const part of header.split(",")) {
    const match = /<([^>]+)>\s*;([\s\S]*)/u.exec(part);
    if (!match) continue;
    if (/rel\s*=\s*"?canonical"?/iu.test(match[2] ?? "")) {
      return resolveAuditUrl(match[1] ?? "", pageUrl);
    }
  }
  return null;
}

function textHash(text: string): string {
  const normalized = text.toLowerCase().replace(/\s+/gu, " ").trim();
  let hash = 0x811c9dc5;
  for (let index = 0; index < normalized.length; index += 1) {
    hash ^= normalized.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${normalized.length.toString(36)}-${hash.toString(36)}`;
}

// ---------------------------------------------------------------------------
// robots.txt and sitemap
// ---------------------------------------------------------------------------

export type RobotsRule = { allow: boolean; path: string };
export type ParsedRobots = { rules: RobotsRule[]; sitemaps: string[] };

export function parseRobotsTxt(text: string): ParsedRobots {
  const rules: RobotsRule[] = [];
  const sitemaps: string[] = [];
  const groups: Array<{ agents: string[]; rules: RobotsRule[] }> = [];
  let current: { agents: string[]; rules: RobotsRule[] } | null = null;
  let lastWasAgent = false;
  for (const line of text.split(/\r?\n/u)) {
    const clean = line.replace(/#.*$/u, "").trim();
    if (!clean) continue;
    const colon = clean.indexOf(":");
    if (colon < 0) continue;
    const field = clean.slice(0, colon).trim().toLowerCase();
    const value = clean.slice(colon + 1).trim();
    if (field === "sitemap") {
      if (value) sitemaps.push(value);
      continue;
    }
    if (field === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if ((field === "allow" || field === "disallow") && value) {
      current.rules.push({ allow: field === "allow", path: value });
    }
  }
  for (const group of groups) {
    const matchesAgent = group.agents.some(
      (agent) => agent === "*" || SITE_AUDIT_USER_AGENT.toLowerCase().includes(agent),
    );
    if (matchesAgent) rules.push(...group.rules);
  }
  return { rules, sitemaps: [...new Set(sitemaps)] };
}

function robotsAllows(rules: readonly RobotsRule[], path: string): boolean {
  let best: RobotsRule | null = null;
  for (const rule of rules) {
    const prefix = rule.path.replace(/[*$]+$/u, "");
    if (!path.startsWith(prefix)) continue;
    if (!best || prefix.length > best.path.replace(/[*$]+$/u, "").length) best = rule;
    else if (prefix.length === best.path.replace(/[*$]+$/u, "").length && rule.allow) best = rule;
  }
  return best ? best.allow : true;
}

function parseSitemapXml(xml: string): { pages: string[]; indexes: string[] } {
  const isIndex = /<sitemapindex\b/iu.test(xml);
  const locs: string[] = [];
  for (const match of xml.matchAll(/<loc>\s*([\s\S]*?)\s*<\/loc>/giu)) {
    const value = decodeEntities(match[1] ?? "").trim();
    if (/^https?:\/\//iu.test(value)) locs.push(value);
  }
  return isIndex ? { pages: [], indexes: locs } : { pages: locs, indexes: [] };
}

// ---------------------------------------------------------------------------
// Crawl and audit
// ---------------------------------------------------------------------------

export type SiteAuditFetchResponse = {
  status: number;
  ok: boolean;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
  body?: { cancel?: () => Promise<unknown> } | null;
};

export type SiteAuditFetch = (
  input: string,
  init?: { headers?: Record<string, string>; redirect?: "follow"; signal?: AbortSignal },
) => Promise<SiteAuditFetchResponse>;

export type SiteAuditCheckpoint = {
  startedAt: string;
  origin: string;
  queue: string[];
  known: Record<string, "q" | "ok" | "err">;
  robotsRules: RobotsRule[];
  errorStatuses: Record<string, number>;
  pendingIncoming: Record<string, string[]>;
  titleIndex: Record<string, string[]>;
  metaIndex: Record<string, string[]>;
  issues: SiteAuditIssue[];
  fetchedCount: number;
  sitemapUrls: number;
  internalLinks: number;
  limited: boolean;
};

export type StoredSiteAudit = {
  report: SiteAuditReport | null;
  previousKeys: string[];
  previousAt: string | null;
  attemptedAt: string | null;
  runs: SiteAuditRunSummary[];
  checkpoint: SiteAuditCheckpoint | null;
};

export function emptySiteAuditState(): StoredSiteAudit {
  return {
    report: null,
    previousKeys: [],
    previousAt: null,
    attemptedAt: null,
    runs: [],
    checkpoint: null,
  };
}

type FetchedPage = {
  url: string;
  status: number;
  isHtml: boolean;
  html: string | null;
  headerCanonical: string | null;
  xRobotsTag: string;
};

function defaultFetch(): SiteAuditFetch {
  return globalThis.fetch as unknown as SiteAuditFetch;
}

async function fetchText(
  fetchImpl: SiteAuditFetch,
  url: string,
  timeoutMs: number,
): Promise<{ ok: boolean; status: number; text: string }> {
  try {
    const response = await fetchImpl(url, {
      headers: {
        Accept: "text/plain,application/xml,text/xml;q=0.9,*/*;q=0.8",
        "User-Agent": SITE_AUDIT_USER_AGENT,
      },
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return { ok: false, status: response.status, text: "" };
    return { ok: true, status: response.status, text: (await response.text()).slice(0, 2_000_000) };
  } catch {
    return { ok: false, status: 0, text: "" };
  }
}

async function fetchPage(
  fetchImpl: SiteAuditFetch,
  url: string,
  timeoutMs: number,
): Promise<FetchedPage> {
  try {
    const response = await fetchImpl(url, {
      headers: {
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        "User-Agent": SITE_AUDIT_USER_AGENT,
      },
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
    const isHtml =
      contentType.includes("text/html") || contentType.includes("application/xhtml+xml");
    const headerCanonical = parseLinkHeaderCanonical(response.headers.get("link"), url);
    const xRobotsTag = response.headers.get("x-robots-tag") ?? "";
    if (!isHtml || response.status >= 400) {
      try {
        await response.body?.cancel?.();
      } catch {
        // A body that cannot be cancelled does not change the audit.
      }
      return {
        url,
        status: response.status,
        isHtml: false,
        html: null,
        headerCanonical,
        xRobotsTag,
      };
    }
    const text = await response.text();
    return {
      url,
      status: response.status,
      isHtml: true,
      html: text.slice(0, SITE_AUDIT_MAX_HTML_CHARS),
      headerCanonical,
      xRobotsTag,
    };
  } catch {
    return {
      url,
      status: 0,
      isHtml: false,
      html: null,
      headerCanonical: null,
      xRobotsTag: "",
    };
  }
}

async function createCheckpoint(input: {
  origin: string;
  now: Date;
  fetchImpl: SiteAuditFetch;
  maxPages: number;
  timeoutMs: number;
}): Promise<SiteAuditCheckpoint> {
  let origin: string;
  try {
    const parsed = new URL(input.origin);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("bad scheme");
    origin = parsed.origin;
  } catch {
    throw new Error("The site audit needs a valid public site address.");
  }

  const robotsResponse = await fetchText(input.fetchImpl, `${origin}/robots.txt`, input.timeoutMs);
  const robots = robotsResponse.ok
    ? parseRobotsTxt(robotsResponse.text)
    : { rules: [], sitemaps: [] };
  const sitemapQueue: string[] = [];
  for (const raw of robots.sitemaps.length ? robots.sitemaps : [`${origin}/sitemap.xml`]) {
    const normalized = resolveAuditUrl(raw, origin);
    if (normalized && new URL(normalized).origin === origin) sitemapQueue.push(normalized);
  }
  if (!sitemapQueue.length) sitemapQueue.push(`${origin}/sitemap.xml`);

  const pageUrls: string[] = [];
  const seenSitemaps = new Set<string>();
  const collectSitemap = async (sitemapUrl: string) => {
    if (seenSitemaps.has(sitemapUrl) || seenSitemaps.size >= 5) return;
    seenSitemaps.add(sitemapUrl);
    const response = await fetchText(input.fetchImpl, sitemapUrl, input.timeoutMs);
    if (!response.ok) return;
    const parsed = parseSitemapXml(response.text);
    for (const indexUrl of parsed.indexes) {
      const normalized = resolveAuditUrl(indexUrl, origin);
      if (
        normalized &&
        new URL(normalized).origin === origin &&
        !seenSitemaps.has(normalized) &&
        seenSitemaps.size + sitemapQueue.length < 5
      ) {
        sitemapQueue.push(normalized);
      }
    }
    for (const pageUrl of parsed.pages) {
      const normalized = resolveAuditUrl(pageUrl, origin);
      if (!normalized) continue;
      const parsedUrl = new URL(normalized);
      if (parsedUrl.origin !== origin) continue;
      if (!isCrawlablePage(parsedUrl)) continue;
      if (!robotsAllows(robots.rules, `${parsedUrl.pathname}${parsedUrl.search}`)) continue;
      if (!pageUrls.includes(normalized)) pageUrls.push(normalized);
    }
  };

  while (sitemapQueue.length && seenSitemaps.size < 5) {
    await collectSitemap(sitemapQueue.shift()!);
  }
  if (!pageUrls.length && !seenSitemaps.has(`${origin}/sitemap.xml`)) {
    await collectSitemap(`${origin}/sitemap.xml`);
  }

  const start = resolveAuditUrl(`${origin}/`, origin)!;
  const seeds = [start, ...pageUrls.filter((url) => url !== start)];
  const known: Record<string, "q" | "ok" | "err"> = {};
  const queue: string[] = [];
  let limited = false;
  for (const seed of seeds) {
    if (Object.keys(known).length >= input.maxPages) {
      limited = true;
      break;
    }
    if (known[seed] !== undefined) continue;
    known[seed] = "q";
    queue.push(seed);
  }
  if (!queue.length) throw new Error("The site audit found no pages to check.");

  return {
    startedAt: input.now.toISOString(),
    origin,
    queue,
    known,
    robotsRules: robots.rules,
    errorStatuses: {},
    pendingIncoming: {},
    titleIndex: {},
    metaIndex: {},
    issues: [],
    fetchedCount: 0,
    sitemapUrls: pageUrls.length,
    internalLinks: 0,
    limited,
  };
}

function markPageError(
  checkpoint: SiteAuditCheckpoint,
  url: string,
  status: number,
  detail: string,
): void {
  const page = pagePathOf(url);
  if (status >= 500) pushIssue(checkpoint.issues, "server-error", page, detail);
  else if (status >= 400) pushIssue(checkpoint.issues, "broken-page", page, detail);
  else pushIssue(checkpoint.issues, "fetch-failed", page, detail);
  checkpoint.known[url] = "err";
  checkpoint.errorStatuses[url] = status;
  const sources = checkpoint.pendingIncoming[url] ?? [];
  const targetPath = pagePathOf(url);
  for (const source of sources) {
    pushIssue(
      checkpoint.issues,
      "broken-internal-link",
      source,
      status > 0
        ? `Links to ${targetPath}, which returned HTTP ${status}.`
        : `Links to ${targetPath}, which did not load.`,
      targetPath,
    );
  }
  delete checkpoint.pendingIncoming[url];
}

function processPage(checkpoint: SiteAuditCheckpoint, page: FetchedPage, maxPages: number): void {
  checkpoint.fetchedCount += 1;
  const pagePath = pagePathOf(page.url);

  if (page.status === 0) {
    markPageError(checkpoint, page.url, 0, "The page did not load.");
    return;
  }
  if (page.status >= 400) {
    markPageError(checkpoint, page.url, page.status, `Returned HTTP ${page.status}.`);
    return;
  }

  checkpoint.known[page.url] = "ok";
  delete checkpoint.pendingIncoming[page.url];
  if (!page.isHtml || page.html === null) return;

  const doc = parseHtmlDocument(page.html, page.url);
  const title = doc.title;
  const meta = doc.metaDescription;
  const effectiveCanonical = doc.canonicalUrl ?? page.headerCanonical;
  const canonicalized = Boolean(effectiveCanonical && effectiveCanonical !== page.url);

  if (!title) {
    pushIssue(checkpoint.issues, "missing-title", pagePath, "Add a title tag to this page.");
  } else {
    if (title.length > 60) {
      pushIssue(
        checkpoint.issues,
        "title-too-long",
        pagePath,
        `Title is ${title.length} characters (keep it at 60 or fewer).`,
      );
    }
    if (title.length < 10) {
      pushIssue(
        checkpoint.issues,
        "title-too-short",
        pagePath,
        `Title is ${title.length} characters (aim for 50 to 60).`,
      );
    }
    // A page that points its canonical elsewhere is not indexed under this URL,
    // so its title and description do not count as duplicates. It still gets
    // its own canonicalized-page notice.
    if (!canonicalized) {
      const hash = textHash(title);
      checkpoint.titleIndex[hash] = [...(checkpoint.titleIndex[hash] ?? []), pagePath];
    }
  }

  if (!meta) {
    pushIssue(
      checkpoint.issues,
      "missing-meta-description",
      pagePath,
      "Add a meta description to this page.",
    );
  } else {
    if (meta.length > 160) {
      pushIssue(
        checkpoint.issues,
        "meta-description-too-long",
        pagePath,
        `Meta description is ${meta.length} characters (keep it at 160 or fewer).`,
      );
    }
    if (meta.length < 70) {
      pushIssue(
        checkpoint.issues,
        "meta-description-too-short",
        pagePath,
        `Meta description is ${meta.length} characters (aim for 70 to 160).`,
      );
    }
    if (!canonicalized) {
      const hash = textHash(meta);
      checkpoint.metaIndex[hash] = [...(checkpoint.metaIndex[hash] ?? []), pagePath];
    }
  }

  if (doc.h1Count === 0) {
    pushIssue(checkpoint.issues, "missing-h1", pagePath, "Add one H1 heading to this page.");
  } else if (doc.h1Count > 1) {
    pushIssue(
      checkpoint.issues,
      "multiple-h1",
      pagePath,
      `${doc.h1Count} H1 headings found (keep one).`,
    );
  }
  if (doc.headingSkip) {
    pushIssue(checkpoint.issues, "heading-level-skip", pagePath, "A heading jumps down one level.");
  }
  if (doc.wordCount < 150) {
    pushIssue(
      checkpoint.issues,
      "thin-content",
      pagePath,
      `Only ${doc.wordCount} words of visible text (aim for 150 or more).`,
    );
  }
  if (doc.imagesMissingAlt > 0) {
    pushIssue(
      checkpoint.issues,
      "images-missing-alt",
      pagePath,
      `${doc.imagesMissingAlt} of ${doc.imagesTotal} images ${doc.imagesMissingAlt === 1 ? "has" : "have"} no alt text.`,
    );
  }

  if (doc.canonicalUrl && page.headerCanonical && doc.canonicalUrl !== page.headerCanonical) {
    pushIssue(
      checkpoint.issues,
      "canonical-conflict",
      pagePath,
      "HTML canonical and Link header canonical differ.",
    );
  }
  if (canonicalized && effectiveCanonical) {
    pushIssue(
      checkpoint.issues,
      "canonicalized-page",
      pagePath,
      `Canonical points to ${pagePathOf(effectiveCanonical)}.`,
    );
  }

  const robots = `${doc.robotsMeta} ${page.xRobotsTag}`.toLowerCase();
  if (robots.includes("noindex")) {
    pushIssue(
      checkpoint.issues,
      "noindex-page",
      pagePath,
      "A robots tag asks search engines not to index this page.",
    );
  }

  const targets = new Set<string>();
  for (const link of doc.links) {
    try {
      if (new URL(link).origin !== checkpoint.origin) continue;
    } catch {
      continue;
    }
    targets.add(link);
  }
  checkpoint.internalLinks += targets.size;

  for (const target of targets) {
    const parsedTarget = new URL(target);
    const state = checkpoint.known[target];
    if (state === "err") {
      const status = checkpoint.errorStatuses[target] ?? 0;
      pushIssue(
        checkpoint.issues,
        "broken-internal-link",
        pagePath,
        status > 0
          ? `Links to ${pagePathOf(target)}, which returned HTTP ${status}.`
          : `Links to ${pagePathOf(target)}, which did not load.`,
        pagePathOf(target),
      );
      continue;
    }
    if (state === undefined) {
      if (!isCrawlablePage(parsedTarget)) continue;
      if (!robotsAllows(checkpoint.robotsRules, `${parsedTarget.pathname}${parsedTarget.search}`)) {
        continue;
      }
      if (Object.keys(checkpoint.known).length >= maxPages) {
        checkpoint.limited = true;
        continue;
      }
      checkpoint.known[target] = "q";
      checkpoint.queue.push(target);
    }
    if (checkpoint.known[target] === "q") {
      const sources = checkpoint.pendingIncoming[target] ?? [];
      if (!sources.includes(pagePath)) {
        sources.push(pagePath);
        checkpoint.pendingIncoming[target] = sources;
      }
    }
  }
}

function finalizeReport(checkpoint: SiteAuditCheckpoint, now: Date): SiteAuditReport {
  const issues = [...checkpoint.issues];

  const addDuplicates = (
    index: Record<string, string[]>,
    type: "duplicate-title" | "duplicate-meta-description",
    noun: string,
  ) => {
    for (const pages of Object.values(index)) {
      const unique = [...new Set(pages)];
      if (unique.length < 2) continue;
      for (const page of unique) {
        const others = unique.filter((other) => other !== page).slice(0, 2);
        pushIssue(issues, type, page, `Shares this ${noun} with ${others.join(", ")}.`);
      }
    }
  };
  addDuplicates(checkpoint.titleIndex, "duplicate-title", "title");
  addDuplicates(checkpoint.metaIndex, "duplicate-meta-description", "meta description");

  const clean = sortedIssues(issues);
  const counts: SiteAuditCounts = { critical: 0, warning: 0, info: 0 };
  for (const issue of clean) counts[issueSeverity(issue)] += 1;

  return {
    auditedAt: now.toISOString(),
    siteUrl: checkpoint.origin,
    pagesCrawled: checkpoint.fetchedCount,
    sitemapUrls: checkpoint.sitemapUrls,
    internalLinks: checkpoint.internalLinks,
    complete: !checkpoint.limited && checkpoint.queue.length === 0,
    counts,
    issues: clean,
  };
}

/**
 * Run one crawl chunk. Pass a checkpoint from the previous chunk to continue.
 * Returns either the finished report (checkpoint is null) or the next
 * checkpoint (report is null). Each call makes at most `chunkSize` page
 * fetches plus the first call's robots.txt and sitemap reads.
 */
export async function runSiteAuditChunk(input: {
  checkpoint: SiteAuditCheckpoint | null;
  origin?: string;
  fetchImpl?: SiteAuditFetch;
  now?: Date;
  chunkSize?: number;
  maxPages?: number;
  timeoutMs?: number;
}): Promise<{ checkpoint: SiteAuditCheckpoint | null; report: SiteAuditReport | null }> {
  const fetchImpl = input.fetchImpl ?? defaultFetch();
  const now = input.now ?? new Date();
  const maxPages = Math.max(1, Math.floor(input.maxPages ?? SITE_AUDIT_DEFAULT_MAX_PAGES));
  const chunkSize = Math.max(
    1,
    Math.min(40, Math.floor(input.chunkSize ?? SITE_AUDIT_DEFAULT_CHUNK_SIZE)),
  );
  const timeoutMs = input.timeoutMs ?? SITE_AUDIT_TIMEOUT_MS;

  const checkpoint =
    input.checkpoint ??
    (await createCheckpoint({
      origin: input.origin ?? SITE_AUDIT_DEFAULT_SITE_URL,
      now,
      fetchImpl,
      maxPages,
      timeoutMs,
    }));

  let remaining = chunkSize;
  while (remaining > 0 && checkpoint.queue.length > 0) {
    const count = Math.min(SITE_AUDIT_CONCURRENCY, remaining, checkpoint.queue.length);
    const batch = checkpoint.queue.splice(0, count);
    remaining -= batch.length;
    const pages = await Promise.all(batch.map((url) => fetchPage(fetchImpl, url, timeoutMs)));
    for (const page of pages) processPage(checkpoint, page, maxPages);
  }

  if (checkpoint.queue.length > 0) return { checkpoint, report: null };
  return { report: finalizeReport(checkpoint, now), checkpoint: null };
}

/** Run the whole crawl in memory, useful for tests and local verification. */
export async function crawlAndAuditSite(
  input: {
    origin?: string;
    fetchImpl?: SiteAuditFetch;
    now?: Date;
    chunkSize?: number;
    maxPages?: number;
    timeoutMs?: number;
  } = {},
): Promise<SiteAuditReport> {
  let checkpoint: SiteAuditCheckpoint | null = null;
  for (let guard = 0; guard < 100; guard += 1) {
    const result = await runSiteAuditChunk({
      checkpoint,
      ...(input.origin !== undefined ? { origin: input.origin } : {}),
      ...(input.fetchImpl !== undefined ? { fetchImpl: input.fetchImpl } : {}),
      ...(input.now !== undefined ? { now: input.now } : {}),
      ...(input.chunkSize !== undefined ? { chunkSize: input.chunkSize } : {}),
      ...(input.maxPages !== undefined ? { maxPages: input.maxPages } : {}),
      ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {}),
    });
    if (result.report) return result.report;
    checkpoint = result.checkpoint;
  }
  throw new Error("The site audit did not finish.");
}

// ---------------------------------------------------------------------------
// Runs, comparison and stored state
// ---------------------------------------------------------------------------

export type SiteAuditRunPlan =
  { action: "return_fresh" } | { action: "wait"; reason: string } | { action: "run" };

export function siteAuditIsFresh(report: SiteAuditReport | null, now = Date.now()): boolean {
  if (!report) return false;
  const at = Date.parse(report.auditedAt);
  return Number.isFinite(at) && now - at < SITE_AUDIT_MIN_AGE_MS;
}

/** Decide what one owner page open should do. A saved checkpoint always continues. */
export function planSiteAuditRun(input: {
  report: SiteAuditReport | null;
  attemptedAt: string | null;
  force: boolean;
  now?: number;
}): SiteAuditRunPlan {
  const now = input.now ?? Date.now();
  if (!input.force && siteAuditIsFresh(input.report, now)) return { action: "return_fresh" };
  const attempted = input.attemptedAt ? Date.parse(input.attemptedAt) : Number.NaN;
  const since = Number.isFinite(attempted) ? now - attempted : Number.POSITIVE_INFINITY;
  const wait = input.force ? SITE_AUDIT_FORCE_COOLDOWN_MS : SITE_AUDIT_RETRY_MS;
  if (since < wait) {
    const next = new Date(attempted + wait).toISOString().replace("T", " ").slice(0, 16);
    return {
      action: "wait",
      reason: input.force
        ? `The last site audit ran in the past hour. Try again after ${next} UTC.`
        : `The last site audit did not finish. The next try opens after ${next} UTC.`,
    };
  }
  return { action: "run" };
}

export function siteAuditDiff(
  report: SiteAuditReport | null,
  previousKeys: readonly string[],
  previousAt: string | null,
): { firstRun: boolean; newIssues: SiteAuditIssue[]; fixedIssues: FixedSiteAuditIssue[] } {
  if (!report) return { firstRun: false, newIssues: [], fixedIssues: [] };
  const firstRun = previousAt === null;
  if (firstRun) return { firstRun: true, newIssues: [], fixedIssues: [] };
  const previous = new Set(previousKeys);
  const current = new Set(report.issues.map((issue) => issue.key));
  const newIssues = report.issues.filter((issue) => !previous.has(issue.key));
  const fixedIssues = previousKeys
    .filter((key) => !current.has(key))
    .map(describeIssueKey)
    .filter((issue): issue is FixedSiteAuditIssue => issue !== null);
  return { firstRun: false, newIssues, fixedIssues };
}

function cleanString(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/gu, " ").trim().slice(0, max) : "";
}

function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && value.length <= 40 && Number.isFinite(Date.parse(value));
}

function sanitizeIssue(value: unknown): SiteAuditIssue | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const info = issueTypeInfo(String(row["type"] ?? ""));
  const page = cleanString(row["page"], 200);
  if (!info || !page.startsWith("/")) return null;
  const detail = cleanString(row["detail"], 160);
  const dedupePart = cleanString(row["key"], 260).split("|").slice(2).join("|");
  const key = issueKey(info.type, page, dedupePart).slice(0, 260);
  return { key, type: info.type, page, detail };
}

function sanitizeCount(value: unknown, fallback = 0): number {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return fallback;
  return Math.min(10_000, Math.floor(number));
}

function sanitizeReport(value: unknown): SiteAuditReport | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (!isIsoDate(row["auditedAt"])) return null;
  const siteUrl = cleanString(row["siteUrl"], 200).replace(/\/+$/u, "");
  if (!/^https?:\/\/[^\s]+$/iu.test(siteUrl)) return null;
  const rawIssues = Array.isArray(row["issues"]) ? row["issues"] : [];
  const issues: SiteAuditIssue[] = [];
  for (const entry of rawIssues) {
    const issue = sanitizeIssue(entry);
    if (!issue || issues.some((existing) => existing.key === issue.key)) continue;
    issues.push(issue);
    if (issues.length >= SITE_AUDIT_MAX_STORED_ISSUES) break;
  }
  const cleanIssues = sortedIssues(issues);
  const rawCounts = (row["counts"] ?? {}) as Record<string, unknown>;
  const counts: SiteAuditCounts = {
    critical: sanitizeCount(rawCounts["critical"]),
    warning: sanitizeCount(rawCounts["warning"]),
    info: sanitizeCount(rawCounts["info"]),
  };
  const computed: SiteAuditCounts = { critical: 0, warning: 0, info: 0 };
  for (const issue of cleanIssues) computed[issueSeverity(issue)] += 1;
  // Counts can be larger than the kept issue list when a report is trimmed.
  counts.critical = Math.max(counts.critical, computed.critical);
  counts.warning = Math.max(counts.warning, computed.warning);
  counts.info = Math.max(counts.info, computed.info);

  return {
    auditedAt: row["auditedAt"],
    siteUrl,
    pagesCrawled: sanitizeCount(row["pagesCrawled"]),
    sitemapUrls: sanitizeCount(row["sitemapUrls"]),
    internalLinks: sanitizeCount(row["internalLinks"]),
    complete: row["complete"] === true,
    counts,
    issues: cleanIssues,
  };
}

function sanitizeRun(value: unknown): SiteAuditRunSummary | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (!isIsoDate(row["at"])) return null;
  return {
    at: row["at"],
    pages: sanitizeCount(row["pages"]),
    critical: sanitizeCount(row["critical"]),
    warning: sanitizeCount(row["warning"]),
    info: sanitizeCount(row["info"]),
    complete: row["complete"] === true,
  };
}

function sanitizeStringArray(value: unknown, maxItems: number, maxChars: number): string[] {
  const out: string[] = [];
  for (const entry of Array.isArray(value) ? value : []) {
    if (typeof entry !== "string") continue;
    const clean = entry.trim().slice(0, maxChars);
    if (!clean || out.includes(clean)) continue;
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

function sanitizeCheckpoint(value: unknown): SiteAuditCheckpoint | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const origin = cleanString(row["origin"], 200).replace(/\/+$/u, "");
  if (!/^https?:\/\/[^\s]+$/iu.test(origin)) return null;
  if (!isIsoDate(row["startedAt"])) return null;

  const known: Record<string, "q" | "ok" | "err"> = {};
  const rawKnown = row["known"];
  if (rawKnown && typeof rawKnown === "object") {
    for (const [url, state] of Object.entries(rawKnown as Record<string, unknown>)) {
      if (state !== "q" && state !== "ok" && state !== "err") continue;
      if (!/^https?:\/\//iu.test(url) || Object.keys(known).length >= 300) continue;
      known[url.slice(0, 2000)] = state;
    }
  }
  const queue = sanitizeStringArray(row["queue"], 300, 2000).filter((url) =>
    /^https?:\/\//iu.test(url),
  );

  const robotsRules: RobotsRule[] = [];
  for (const entry of Array.isArray(row["robotsRules"]) ? row["robotsRules"] : []) {
    if (!entry || typeof entry !== "object") continue;
    const rule = entry as Record<string, unknown>;
    const path = cleanString(rule["path"], 300);
    if (!path) continue;
    robotsRules.push({ allow: rule["allow"] === true, path });
    if (robotsRules.length >= 100) break;
  }

  const errorStatuses: Record<string, number> = {};
  if (row["errorStatuses"] && typeof row["errorStatuses"] === "object") {
    for (const [url, status] of Object.entries(row["errorStatuses"] as Record<string, unknown>)) {
      if (!/^https?:\/\//iu.test(url) || Object.keys(errorStatuses).length >= 300) continue;
      errorStatuses[url.slice(0, 2000)] = sanitizeCount(status);
    }
  }

  const stringMap = (
    raw: unknown,
    maxKeys: number,
    maxPerKey: number,
  ): Record<string, string[]> => {
    const out: Record<string, string[]> = {};
    if (!raw || typeof raw !== "object") return out;
    for (const [key, list] of Object.entries(raw as Record<string, unknown>)) {
      if (Object.keys(out).length >= maxKeys) break;
      const values = sanitizeStringArray(list, maxPerKey, 500);
      if (values.length) out[key.slice(0, 500)] = values;
    }
    return out;
  };

  const issues: SiteAuditIssue[] = [];
  for (const entry of Array.isArray(row["issues"]) ? row["issues"] : []) {
    const issue = sanitizeIssue(entry);
    if (!issue || issues.some((existing) => existing.key === issue.key)) continue;
    issues.push(issue);
    if (issues.length >= 120) break;
  }

  return {
    startedAt: row["startedAt"],
    origin,
    queue,
    known,
    robotsRules,
    errorStatuses,
    pendingIncoming: stringMap(row["pendingIncoming"], 250, 80),
    titleIndex: stringMap(row["titleIndex"], 300, 80),
    metaIndex: stringMap(row["metaIndex"], 300, 80),
    issues,
    fetchedCount: sanitizeCount(row["fetchedCount"]),
    sitemapUrls: sanitizeCount(row["sitemapUrls"]),
    internalLinks: sanitizeCount(row["internalLinks"]),
    limited: row["limited"] === true,
  };
}

/** Validate metadata before it reaches a component or a comparison. */
export function sanitizeStoredSiteAudit(value: unknown): StoredSiteAudit {
  if (!value || typeof value !== "object") return emptySiteAuditState();
  const row = value as Record<string, unknown>;
  const report = sanitizeReport(row["report"]);
  const previousKeys = sanitizeStringArray(row["previousKeys"], SITE_AUDIT_MAX_PREVIOUS_KEYS, 260);
  const previousAt = isIsoDate(row["previousAt"]) ? row["previousAt"] : null;
  const attemptedAt = isIsoDate(row["attemptedAt"]) ? row["attemptedAt"] : null;
  const runs: SiteAuditRunSummary[] = [];
  for (const entry of Array.isArray(row["runs"]) ? row["runs"] : []) {
    const run = sanitizeRun(entry);
    if (!run) continue;
    runs.push(run);
  }
  const checkpoint = sanitizeCheckpoint(row["checkpoint"]);
  return {
    report,
    previousKeys,
    previousAt,
    attemptedAt,
    runs: runs.slice(-SITE_AUDIT_HISTORY_RUNS),
    checkpoint,
  };
}

export function reportSummary(report: SiteAuditReport): SiteAuditRunSummary {
  return {
    at: report.auditedAt,
    pages: report.pagesCrawled,
    critical: report.counts.critical,
    warning: report.counts.warning,
    info: report.counts.info,
    complete: report.complete,
  };
}

/** Keep the stored final state small enough for the owner's session metadata. */
export function compactStoredSiteAudit(state: StoredSiteAudit): StoredSiteAudit {
  const report = state.report
    ? {
        ...state.report,
        issues: state.report.issues.slice(0, SITE_AUDIT_MAX_STORED_ISSUES).map((issue) => ({
          ...issue,
          detail: issue.detail.slice(0, 140),
        })),
      }
    : null;
  const compact: StoredSiteAudit = {
    report,
    previousKeys: [...new Set(state.previousKeys)].slice(0, SITE_AUDIT_MAX_PREVIOUS_KEYS),
    previousAt: state.previousAt,
    attemptedAt: state.attemptedAt,
    runs: state.runs.slice(-SITE_AUDIT_HISTORY_RUNS),
    checkpoint: null,
  };

  const fits = () => JSON.stringify(compact).length <= SITE_AUDIT_MAX_STORED_CHARS;
  if (fits()) return compact;

  // Drop optional history first, then shorten details, then drop low-priority
  // issue rows from the end (the list is sorted critical, warning, info).
  compact.runs = compact.runs.slice(-3);
  if (fits()) return compact;
  compact.runs = compact.runs.slice(-1);
  if (fits()) return compact;
  for (const issue of compact.report?.issues ?? []) issue.detail = issue.detail.slice(0, 80);
  if (fits()) return compact;
  while (!fits() && compact.report && compact.report.issues.length > 0) {
    compact.report.issues.pop();
  }
  if (fits()) return compact;
  compact.previousKeys = compact.previousKeys.slice(0, 40);
  if (fits()) return compact;
  compact.previousKeys = compact.previousKeys.slice(0, 12);
  return compact;
}

export function siteAuditNextRunAt(state: StoredSiteAudit): string | null {
  const reportAt = state.report ? Date.parse(state.report.auditedAt) : Number.NaN;
  const attemptedAt = state.attemptedAt ? Date.parse(state.attemptedAt) : Number.NaN;
  // A failed attempt after the last report waits a day before the next try.
  if (Number.isFinite(attemptedAt) && (!Number.isFinite(reportAt) || attemptedAt > reportAt)) {
    return new Date(attemptedAt + SITE_AUDIT_RETRY_MS).toISOString();
  }
  if (Number.isFinite(reportAt)) {
    return new Date(reportAt + SITE_AUDIT_MIN_AGE_MS).toISOString();
  }
  return null;
}
