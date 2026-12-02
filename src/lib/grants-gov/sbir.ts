import type { UnifiedGrant } from "@/lib/grants";

export type SbirSolicitation = {
  /** Stable topic ID from the official Topics page, when the record has one. */
  topicId?: string;
  title: string;
  agency: string;
  program: string;
  phase: string;
  closeDate: string;
  status: string;
  topics: string[];
  agencyUrl: string | null;
};

export function shouldSearchSbirSolicitations(
  sectorCode: string,
  industry: string,
  keywords: readonly string[],
): boolean {
  return (
    sectorCode.toUpperCase() === "ST" ||
    /\b(?:technology|tech|software|research|product|engineering|science|innovation|sbir|sttr|biotech|hardware|robotics|artificial intelligence)\b/i.test(
      `${industry} ${keywords.join(" ")}`,
    )
  );
}

export function sbirToUnifiedGrant(
  solicitation: SbirSolicitation,
  now = new Date(),
): UnifiedGrant | null {
  if (/\b(?:closed|archived|expired|cancelled|canceled)\b/i.test(solicitation.status)) return null;

  if (solicitation.closeDate) {
    const closeDate = new Date(solicitation.closeDate);
    if (Number.isNaN(closeDate.getTime())) {
      throw new Error("SBIR.gov returned an invalid solicitation close date.");
    }
    if (closeDate.toISOString().slice(0, 10) < now.toISOString().slice(0, 10)) return null;
  }

  const slug = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
  const id = solicitation.topicId
    ? `sbir-topic-${slug(solicitation.topicId)}`
    : `sbir-${slug(solicitation.agency)}-${slug(solicitation.program)}-${slug(solicitation.phase)}-${slug(solicitation.title)}`.slice(
        0,
        120,
      );
  return {
    id,
    grantTier: "Federal",
    poolTier: "federal",
    title: solicitation.title,
    funderName:
      solicitation.agency && solicitation.program
        ? `${solicitation.agency} (${solicitation.program})`
        : solicitation.agency || solicitation.program || "SBIR/STTR",
    funderType: "government",
    awardFloor: 0,
    awardCeiling: 0,
    deadline: solicitation.closeDate || "Not listed",
    ...(solicitation.closeDate ? { closeDate: solicitation.closeDate } : {}),
    isRolling: false,
    costSharingRequired: false,
    eligibleEntityTypes: ["for_profit"],
    demographicSetAsides: [],
    geographicScope: { level: "national" },
    applicationMethod: "online_portal",
    directApplyUrl: solicitation.agencyUrl || "https://www.sbir.gov/topics",
    isFreeToApply: true,
    summaryText: `Official SBIR/STTR solicitation from ${solicitation.agency || "the listed agency"}. Topics: ${solicitation.topics.slice(0, 3).join(", ") || "See official notice"}.`,
  };
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown) {
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}

const HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  "#39": "'",
  "#039": "'",
  "#8217": "’",
  "#8216": "‘",
  "#8220": "“",
  "#8221": "”",
  "#8211": "–",
  "#8212": "—",
};

function decodeHtml(value: string): string {
  return value.replace(/&(#?\w+);/g, (match, entity: string) => HTML_ENTITIES[entity] ?? match);
}

function htmlText(value: string): string {
  return decodeHtml(value.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

const HTML_MONTHS: Record<string, string> = {
  january: "01",
  february: "02",
  march: "03",
  april: "04",
  may: "05",
  june: "06",
  july: "07",
  august: "08",
  september: "09",
  october: "10",
  november: "11",
  december: "12",
};

function isoDay(label: string): string {
  const match = /([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/.exec(label);
  if (!match) return "";
  const month = HTML_MONTHS[(match[1] ?? "").toLowerCase()];
  if (!month) return "";
  return `${match[3]}-${month}-${(match[2] ?? "").padStart(2, "0")}`;
}

/**
 * SBIR.gov can answer HTTP 200 while its topic search index is rebuilding. The
 * body then says "Index not found, pardon our dust" and contains no topic rows.
 * That is a source outage, not a parser failure or an empty search result.
 */
export function isSbirTopicsIndexDown(html: string): boolean {
  return /Index not found,\s*pardon our dust/i.test(html);
}

/**
 * A healthy search with no matching topics still returns the Topics shell. When
 * the shell is absent, accept only an explicit no-results message; anything else
 * is an unexpected page and must not be presented as a genuine empty search.
 */
export function isSbirTopicsNoResults(html: string): boolean {
  return /\bno\s+(?:matching\s+)?(?:topics?|solicitations?|results?)\s+(?:were\s+)?found\b|\bthere\s+(?:are|were)\s+no\s+(?:matching\s+)?(?:open\s+)?(?:topics?|solicitations?|results?)\b/i.test(
    html,
  );
}

/**
 * SBIR.gov's public JSON API is in maintenance (it answers 403), but the official
 * Topics page is server-rendered and lists the same open solicitations. Read the
 * page rather than showing a false empty feed. Each result carries the topic's
 * own URL, agency seal, status, and open/close dates.
 */
export function parseSbirTopicsHtml(html: string): SbirSolicitation[] {
  const blocks = html.split(/<h3 class="margin-top-2 line-height-sans-5">/).slice(1);
  const solicitations: SbirSolicitation[] = [];
  const seen = new Set<string>();
  for (const block of blocks) {
    const link = /<a href="\/topics\/(\d+)">([\s\S]*?)<\/a><\/h3>/.exec(block);
    if (!link) continue;
    const topicId = link[1] ?? "";
    const title = htmlText(link[2] ?? "");
    if (!topicId || !title || seen.has(topicId)) continue;
    seen.add(topicId);

    const closeDate = isoDay(/<b>Close Date:<\/b>\s*([^<]+)/.exec(block)?.[1] ?? "");
    const agency = htmlText(/alt="Seal of the Agency: ([^"]+)"/.exec(block)?.[1] ?? "");
    const description = htmlText(/<p class="measure-6">([\s\S]*?)<\/p>/.exec(block)?.[1] ?? "");
    const tags = [...block.matchAll(/<p class="[^"]*bg-base-dark[^"]*">([^<]+)<\/p>/g)].map(
      (match) => htmlText(match[1] ?? ""),
    );
    const program = tags.find((tag) => /^(?:SBIR|STTR)$/i.test(tag)) ?? "";
    // The page can be read without a status filter; trust the badge, not the
    // presence of an open date, so a closed topic is never presented as open.
    const status = /Open<\/span>/.test(block)
      ? "Open"
      : /Closed<\/span>/.test(block)
        ? "Closed"
        : "";

    solicitations.push({
      topicId,
      title,
      agency,
      program,
      phase: "",
      closeDate,
      status,
      topics: description ? [description] : [],
      agencyUrl: `https://www.sbir.gov/topics/${topicId}`,
    });
  }
  return solicitations;
}

export function parseSbirSolicitations(payload: unknown): SbirSolicitation[] {
  const root = record(payload);
  const rows = Array.isArray(payload)
    ? payload
    : Array.isArray(root?.["solicitations"])
      ? root["solicitations"]
      : Array.isArray(root?.["data"])
        ? root["data"]
        : null;
  if (!rows) throw new Error("SBIR.gov returned an unexpected solicitation response.");

  return rows.map((row): SbirSolicitation => {
    const item = record(row);
    if (!item) throw new Error("SBIR.gov returned an invalid solicitation record.");
    const title = text(item["solicitation_title"]);
    if (!title) throw new Error("SBIR.gov returned a solicitation without a title.");
    const rawTopics = item["solicitation_topics"];
    const topics = Array.isArray(rawTopics)
      ? rawTopics
          .map((topic) => {
            const detail = record(topic);
            return text(detail?.["topic_title"] ?? detail?.["topic_number"] ?? topic);
          })
          .filter(Boolean)
      : [];
    const rawUrl = text(item["solicitation_agency_url"]);

    return {
      title,
      agency: text(item["agency"]),
      program: text(item["program"]),
      phase: text(item["phase"]),
      closeDate: text(item["close_date"] ?? item["application_due_date"]),
      status: text(item["current_status"]),
      topics,
      agencyUrl: /^https:\/\//i.test(rawUrl) ? rawUrl : null,
    };
  });
}
