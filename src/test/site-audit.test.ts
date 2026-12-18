import { describe, expect, it } from "vitest";

import {
  SITE_AUDIT_MAX_STORED_CHARS,
  SITE_AUDIT_MAX_STORED_ISSUES,
  compactStoredSiteAudit,
  crawlAndAuditSite,
  emptySiteAuditState,
  parseHtmlDocument,
  parseRobotsTxt,
  planSiteAuditRun,
  runSiteAuditChunk,
  sanitizeStoredSiteAudit,
  siteAuditDiff,
  siteAuditNextRunAt,
  type SiteAuditFetch,
  type SiteAuditFetchResponse,
  type SiteAuditReport,
} from "@/lib/site-audit/site-audit";

type Route =
  | string
  | {
      body: string;
      status?: number;
      contentType?: string;
      headers?: Record<string, string>;
    };

function response(route: Route): SiteAuditFetchResponse {
  const config = typeof route === "string" ? { body: route } : route;
  const status = config.status ?? 200;
  const headers = new Map<string, string>();
  headers.set("content-type", config.contentType ?? "text/html; charset=utf-8");
  for (const [name, value] of Object.entries(config.headers ?? {})) {
    headers.set(name.toLowerCase(), value);
  }
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (name) => headers.get(name.toLowerCase()) ?? null },
    text: async () => config.body,
    body: null,
  };
}

function fakeSite(routes: Record<string, Route>): {
  fetchImpl: SiteAuditFetch;
  calls: string[];
} {
  const calls: string[] = [];
  const fetchImpl: SiteAuditFetch = async (input) => {
    calls.push(input);
    const route = routes[input];
    if (route === undefined) return response({ status: 404, body: "Not found" });
    return response(route);
  };
  return { fetchImpl, calls };
}

const LONG_TEXT =
  "Our team helps small businesses find grants and write clear plans for growth. ".repeat(18);
const SHARED_META =
  "Find grants for small businesses and learn how to write a strong grant plan for your team.";

function page(input: {
  title?: string;
  meta?: string;
  h1?: string | null;
  body?: string;
  extraHead?: string;
  extraBody?: string;
}): string {
  const title = input.title === undefined ? "Grant help for small teams" : input.title;
  const meta =
    input.meta === undefined
      ? "Learn how we check grant eligibility and draft clear answers for small teams."
      : input.meta;
  const h1 = input.h1 === undefined ? "Helpful grant guide" : input.h1;
  return [
    "<!doctype html><html><head>",
    `<meta charset="utf-8">`,
    title ? `<title>${title}</title>` : "",
    meta ? `<meta name="description" content="${meta}">` : "",
    input.extraHead ?? "",
    "</head><body>",
    h1 ? `<h1>${h1}</h1>` : "",
    `<p>${input.body ?? LONG_TEXT}</p>`,
    input.extraBody ?? "",
    "</body></html>",
  ].join("");
}

const ORIGIN = "https://example.test";
const URL = (path: string) => `${ORIGIN}${path}`;

function buildTestSite() {
  const sitemapPaths = [
    "/",
    "/about",
    "/copy-title",
    "/canon",
    "/img",
    "/thin",
    "/long",
    "/noindex",
    "/heading",
    "/missing",
  ];
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${sitemapPaths
    .map((path) => `<url><loc>${URL(path)}</loc></url>`)
    .join("")}</urlset>`;
  const routes: Record<string, Route> = {
    [`${ORIGIN}/robots.txt`]: {
      contentType: "text/plain",
      body: `User-agent: *\nAllow: /\nSitemap: ${ORIGIN}/sitemap.xml\n`,
    },
    [`${ORIGIN}/sitemap.xml`]: { contentType: "application/xml", body: sitemap },
    [URL("/")]: page({
      title: "Grant help home page",
      meta: SHARED_META,
      extraBody: [
        `<a href="${URL("/about")}">About</a>`,
        `<a href="${URL("/copy-title")}">Copy</a>`,
        `<a href="${URL("/canon")}">Canon</a>`,
        `<a href="${URL("/img")}">Images</a>`,
        `<a href="${URL("/thin")}">Thin</a>`,
        `<a href="${URL("/long")}">Long</a>`,
        `<a href="${URL("/noindex")}">Noindex</a>`,
        `<a href="${URL("/heading")}">Heading</a>`,
        `<a href="${URL("/missing")}">Missing</a>`,
        `<a href="${URL("/gone")}">Gone</a>`,
        `<a href="${URL("/server-error")}">Server error</a>`,
        `<a href="https://other.example/out">External</a>`,
      ].join(""),
    }),
    [URL("/about")]: page({ title: "About our grant team", meta: SHARED_META }),
    [URL("/copy-title")]: page({
      title: "About our grant team",
      meta: "Read about our grant review process and the checks every draft receives before export.",
    }),
    [URL("/canon")]: page({
      title: "Canonical test page",
      meta: "Read the canonical test page for a small team that needs a clear grant plan before it applies.",
      extraHead: `<link rel="canonical" href="${URL("/about")}">`,
    }),
    [URL("/img")]: page({
      title: "Image alt text test",
      meta: "Learn how image alt text helps search engines and screen readers understand each page.",
      extraBody: `<img src="/one.png"><img src="/two.png" alt="">`,
    }),
    [URL("/thin")]: page({
      meta: "A short page about a single grant topic that is still long enough to avoid a missing description.",
      body: "Too short to rank well.",
    }),
    [URL("/long")]: page({
      title: "A very long grant page title that runs past sixty characters in total length",
      meta: "This meta description is far too long for a search result snippet and needs to be shortened because it has more than one hundred and sixty characters in total right now.",
    }),
    [URL("/noindex")]: page({
      title: "Noindex test page",
      meta: "This test page asks search engines not to list it in search results for this domain.",
      extraHead: `<meta name="robots" content="noindex">`,
    }),
    [URL("/heading")]: page({
      title: "Heading order test",
      meta: "See how heading order helps readers follow a page and find the main sections quickly.",
      extraBody: `<h4>Jumped heading level</h4>`,
    }),
    [URL("/missing")]: page({ title: "", meta: "", h1: null }),
    [URL("/gone")]: { status: 404, body: "Not found" },
    [URL("/server-error")]: { status: 500, body: "Server error" },
  };
  return { routes, sitemapPaths };
}

describe("site audit HTML parsing", () => {
  it("reads metadata, headings, images and links from HTML", () => {
    const html = [
      "<html><head>",
      `<title>  Grant &amp; proposal help </title>`,
      `<meta content="A useful description for this page with enough detail." name="description">`,
      `<link rel="canonical" href="/canonical-page">`,
      `<meta name="robots" content="noindex, follow">`,
      "</head><body>",
      `<h1>Main</h1><h4>Jump</h4>`,
      `<img src="/a.png"><img src="/b.png" alt="">`,
      `<p>One two three <a href="/about">About</a> <a href="mailto:x@example.test">Mail</a></p>`,
      "<script>var hidden = '<h1>No</h1>';</script>",
      "</body></html>",
    ].join("");
    const doc = parseHtmlDocument(html, "https://example.test/page");
    expect(doc.title).toBe("Grant & proposal help");
    expect(doc.metaDescription).toBe("A useful description for this page with enough detail.");
    expect(doc.canonicalUrl).toBe("https://example.test/canonical-page");
    expect(doc.robotsMeta).toContain("noindex");
    expect(doc.h1Count).toBe(1);
    expect(doc.headingSkip).toBe(true);
    expect(doc.imagesTotal).toBe(2);
    expect(doc.imagesMissingAlt).toBe(1);
    expect(doc.links).toEqual(["https://example.test/about"]);
    expect(doc.wordCount).toBe(7);
  });

  it("skips hidden blocks, quoted tag ends and duplicate links", () => {
    const html = [
      "<html><head>",
      `<meta content="A useful > description &amp; more" name="description">`,
      `<link rel="canonical" href="/page?x=1&amp;y=2">`,
      "</head><body>",
      "<h1>Main</h1><h3>Jump</h3>",
      `<a href="/about?x=1&amp;y=2">About</a><a href="/about?x=1&amp;y=2">Again</a>`,
      `<img src="/a.png" alt=""><img src="/b.png">`,
      "<!-- <h1>Hidden</h1> -->",
      "<script>var hidden = '<h1>No</h1>';</script>",
      "<style>body { color: red; }</style>",
      "<p>Two &amp; words.</p>",
      "</body></html>",
    ].join("");
    const doc = parseHtmlDocument(html, "https://example.test/page");
    expect(doc.title).toBeNull();
    expect(doc.metaDescription).toBe("A useful > description & more");
    expect(doc.canonicalUrl).toBe("https://example.test/page?x=1&y=2");
    expect(doc.h1Count).toBe(1);
    expect(doc.headingSkip).toBe(true);
    expect(doc.imagesTotal).toBe(2);
    expect(doc.imagesMissingAlt).toBe(1);
    expect(doc.links).toEqual(["https://example.test/about?x=1&y=2"]);
    expect(doc.wordCount).toBe(6);
  });

  it("reads robots groups for the audit user agent", () => {
    const parsed = parseRobotsTxt(
      "User-agent: *\nDisallow: /private\nAllow: /\nSitemap: https://example.test/sitemap.xml\n",
    );
    expect(parsed.sitemaps).toEqual(["https://example.test/sitemap.xml"]);
    expect(parsed.rules.length).toBeGreaterThan(0);
  });
});

describe("autonomous site audit crawl", () => {
  it("finds metadata, heading, canonical, image and link issues across chunks", async () => {
    const { routes, sitemapPaths } = buildTestSite();
    const { fetchImpl, calls } = fakeSite(routes);
    const report = await crawlAndAuditSite({
      origin: ORIGIN,
      fetchImpl,
      chunkSize: 2,
      now: new Date("2026-12-17T12:00:00.000Z"),
    });

    expect(report.auditedAt).toBe("2026-12-17T12:00:00.000Z");
    expect(report.siteUrl).toBe(ORIGIN);
    expect(report.complete).toBe(true);
    expect(report.sitemapUrls).toBe(sitemapPaths.length);
    expect(report.pagesCrawled).toBe(12);
    expect(calls.filter((url) => url.endsWith("/sitemap.xml"))).toHaveLength(1);
    expect(new Set(calls).size).toBe(calls.length);

    const keys = new Set(report.issues.map((issue) => issue.key));
    expect(keys.has("duplicate-meta-description|/")).toBe(true);
    expect(keys.has("duplicate-meta-description|/about")).toBe(true);
    expect(keys.has("duplicate-title|/about")).toBe(true);
    expect(keys.has("duplicate-title|/copy-title")).toBe(true);
    expect(keys.has("canonicalized-page|/canon")).toBe(true);
    expect(keys.has("images-missing-alt|/img")).toBe(true);
    expect(keys.has("thin-content|/thin")).toBe(true);
    expect(keys.has("title-too-long|/long")).toBe(true);
    expect(keys.has("meta-description-too-long|/long")).toBe(true);
    expect(keys.has("noindex-page|/noindex")).toBe(true);
    expect(keys.has("heading-level-skip|/heading")).toBe(true);
    expect(keys.has("missing-title|/missing")).toBe(true);
    expect(keys.has("missing-meta-description|/missing")).toBe(true);
    expect(keys.has("missing-h1|/missing")).toBe(true);
    expect(keys.has("broken-page|/gone")).toBe(true);
    expect(keys.has("server-error|/server-error")).toBe(true);
    expect(keys.has("broken-internal-link|/|/gone")).toBe(true);
    expect(keys.has("broken-internal-link|/|/server-error")).toBe(true);

    expect(report.issues.find((issue) => issue.key === "images-missing-alt|/img")?.detail).toBe(
      "1 of 2 images has no alt text.",
    );
    expect(report.counts).toEqual(
      report.issues.reduce(
        (counts, issue) => {
          const severity =
            issue.type === "server-error" ||
            issue.type === "broken-internal-link" ||
            issue.type === "missing-title"
              ? "critical"
              : issue.type === "canonicalized-page" ||
                  issue.type === "title-too-long" ||
                  issue.type === "meta-description-too-long" ||
                  issue.type === "noindex-page" ||
                  issue.type === "heading-level-skip"
                ? "info"
                : "warning";
          counts[severity] += 1;
          return counts;
        },
        { critical: 0, warning: 0, info: 0 },
      ),
    );
    expect(report.counts.critical).toBe(4);
    expect(report.counts.warning).toBe(9);
    expect(report.counts.info).toBe(5);
  });

  it("stops at the page limit and marks the crawl partial", async () => {
    const { routes } = buildTestSite();
    const { fetchImpl } = fakeSite(routes);
    const result = await runSiteAuditChunk({
      checkpoint: null,
      origin: ORIGIN,
      fetchImpl,
      chunkSize: 2,
      maxPages: 5,
      now: new Date("2026-12-17T12:00:00.000Z"),
    });
    expect(result.report).toBeNull();
    expect(result.checkpoint?.fetchedCount).toBe(2);
    expect(Object.keys(result.checkpoint?.known ?? {}).length).toBe(5);
    expect(result.checkpoint?.limited).toBe(true);
  });

  it("returns a partial checkpoint that another call can finish", async () => {
    const { routes } = buildTestSite();
    const { fetchImpl } = fakeSite(routes);
    const first = await runSiteAuditChunk({
      checkpoint: null,
      origin: ORIGIN,
      fetchImpl,
      chunkSize: 3,
      now: new Date("2026-12-17T12:00:00.000Z"),
    });
    expect(first.report).toBeNull();
    expect(first.checkpoint?.fetchedCount).toBe(3);
    expect(first.checkpoint?.queue.length).toBeGreaterThan(0);

    let checkpoint = first.checkpoint;
    let report = null as SiteAuditReport | null;
    for (let guard = 0; guard < 20 && !report; guard += 1) {
      const next = await runSiteAuditChunk({
        checkpoint,
        origin: ORIGIN,
        fetchImpl,
        chunkSize: 3,
        now: new Date("2026-12-17T12:00:00.000Z"),
      });
      checkpoint = next.checkpoint;
      report = next.report;
    }
    expect(report?.complete).toBe(true);
    expect(report?.pagesCrawled).toBe(12);
  });
});

describe("site audit schedule, storage and comparison", () => {
  it("runs weekly, waits a day after a failed try, and rate-limits a manual run", () => {
    const now = Date.parse("2026-12-17T12:00:00.000Z");
    const report = {
      auditedAt: "2026-12-16T12:00:00.000Z",
    } as SiteAuditReport;
    expect(
      planSiteAuditRun({ report, attemptedAt: report.auditedAt, force: false, now }).action,
    ).toBe("return_fresh");
    expect(planSiteAuditRun({ report: null, attemptedAt: null, force: false, now }).action).toBe(
      "run",
    );
    expect(
      planSiteAuditRun({
        report: null,
        attemptedAt: "2026-12-17T06:00:00.000Z",
        force: false,
        now,
      }).action,
    ).toBe("wait");
    expect(
      planSiteAuditRun({
        report,
        attemptedAt: "2026-12-17T11:30:00.000Z",
        force: true,
        now,
      }).action,
    ).toBe("wait");
    expect(
      planSiteAuditRun({
        report,
        attemptedAt: "2026-12-17T10:00:00.000Z",
        force: true,
        now,
      }).action,
    ).toBe("run");
    expect(
      siteAuditNextRunAt({
        report,
        previousKeys: [],
        previousAt: null,
        attemptedAt: "2026-12-17T06:00:00.000Z",
        runs: [],
        checkpoint: null,
      }),
    ).toBe("2026-12-18T06:00:00.000Z");
    expect(siteAuditNextRunAt(emptySiteAuditState())).toBeNull();
  });

  it("shows new issues and fixed issues against the prior run", () => {
    const report = {
      auditedAt: "2026-12-17T12:00:00.000Z",
      siteUrl: ORIGIN,
      pagesCrawled: 2,
      sitemapUrls: 2,
      internalLinks: 1,
      complete: true,
      counts: { critical: 0, warning: 1, info: 0 },
      issues: [
        {
          key: "duplicate-meta-description|/platform",
          type: "duplicate-meta-description" as const,
          page: "/platform",
          detail: "Shares this meta description with /.",
        },
      ],
    } satisfies SiteAuditReport;
    const previousKeys = ["title-too-long|/resources"];
    const diff = siteAuditDiff(report, previousKeys, "2026-12-10T12:00:00.000Z");
    expect(diff.firstRun).toBe(false);
    expect(diff.newIssues).toHaveLength(1);
    expect(diff.fixedIssues.map((issue) => issue.key)).toEqual(["title-too-long|/resources"]);
    expect(siteAuditDiff(report, [], null)).toEqual({
      firstRun: true,
      newIssues: [],
      fixedIssues: [],
    });
  });

  it("rejects hand-edited metadata and keeps the stored state compact", () => {
    expect(sanitizeStoredSiteAudit("garbage")).toEqual(emptySiteAuditState());
    expect(sanitizeStoredSiteAudit({ report: { auditedAt: "not a date" } }).report).toBeNull();

    const base = {
      auditedAt: "2026-12-17T12:00:00.000Z",
      siteUrl: ORIGIN,
      pagesCrawled: 100,
      sitemapUrls: 100,
      internalLinks: 1000,
      complete: true,
      counts: { critical: 10, warning: 20, info: 30 },
      issues: Array.from({ length: 60 }, (_, index) => ({
        key: `title-too-long|/page-${index}-${"x".repeat(60)}`,
        type: "title-too-long" as const,
        page: `/page-${index}-${"x".repeat(60)}`,
        detail: "D".repeat(160),
      })),
    } satisfies SiteAuditReport;
    const compacted = compactStoredSiteAudit({
      report: base,
      previousKeys: Array.from({ length: 150 }, (_, index) => `missing-title|/old-${index}`),
      previousAt: "2026-12-10T12:00:00.000Z",
      attemptedAt: "2026-12-17T12:00:00.000Z",
      runs: Array.from({ length: 10 }, (_, index) => ({
        at: `2026-12-${String(index + 1).padStart(2, "0")}T12:00:00.000Z`,
        pages: 100,
        critical: 10,
        warning: 20,
        info: 30,
        complete: true,
      })),
      checkpoint: null,
    });
    expect(compacted.checkpoint).toBeNull();
    expect(compacted.report?.issues.length).toBeLessThanOrEqual(SITE_AUDIT_MAX_STORED_ISSUES);
    expect(compacted.runs.length).toBeLessThanOrEqual(1);
    expect(JSON.stringify(compacted).length).toBeLessThanOrEqual(SITE_AUDIT_MAX_STORED_CHARS);

    const sanitized = sanitizeStoredSiteAudit({
      report: { ...base, issues: [...base.issues.slice(0, 1), { type: "not-a-real-issue" }] },
      previousKeys: ["title-too-long|/resources", 5, ""],
      attemptedAt: "bad date",
      runs: [{ at: "bad date" }],
    });
    expect(sanitized.report?.issues).toHaveLength(1);
    expect(sanitized.previousKeys).toEqual(["title-too-long|/resources"]);
    expect(sanitized.attemptedAt).toBeNull();
    expect(sanitized.runs).toEqual([]);
  });
});
