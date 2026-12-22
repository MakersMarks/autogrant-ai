import type { UnifiedGrant } from "@/lib/grants";

/**
 * Live DoD SBIR/STTR topic lookup through the public DSIP API.
 *
 * The daily sync already writes DSIP topics to `site_grants`. This live read
 * adds topics that opened since the last sync when a founder's profile is a
 * technology or hardware business. It returns an empty list on failure so a
 * DSIP outage never breaks the rest of the multi-source scout.
 */

const SOLICITATIONS_URL = "https://www.dodsbirsttr.mil/topics/api/public/topics/solicitations";
const RELEASES_URL = "https://www.dodsbirsttr.mil/topics/api/public/baa/filter/release";
const TOPICS_URL = "https://www.dodsbirsttr.mil/topics/api/public/topics/search";
const HEADERS = {
  accept: "application/json",
  "user-agent": "AutoGrant/1.0 (+https://github.com/MakersMarks/autogrant-ai)",
};

type JsonRecord = Record<string, unknown>;

function record(value: unknown): JsonRecord | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

function isoDay(value: unknown): string {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/u.test(value)) return value.slice(0, 10);
  const date = new Date(typeof value === "number" ? value : Number(value));
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : "";
}

function clean(value: unknown, max = 160): string {
  return String(value ?? "")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, max);
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 80);
}

async function getJson(url: string, timeoutMs = 6000): Promise<unknown> {
  const response = await fetch(url, {
    headers: HEADERS,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

export function dsipTopicToUnifiedGrant(topic: JsonRecord, now = new Date()): UnifiedGrant | null {
  const topicCode = clean(topic["topicCode"], 60);
  const topicId = clean(topic["topicId"], 120);
  const title = clean(topic["topicTitle"], 160);
  if (!topicCode || !topicId || title.length < 8) return null;
  const openDate = isoDay(topic["topicStartDate"]);
  const closeDate = isoDay(topic["topicEndDate"]);
  const today = now.toISOString().slice(0, 10);
  if (!openDate || !closeDate || closeDate < today) return null;
  if (topic["topicStatus"] !== "Open" || openDate > today) return null;
  const program = clean(topic["program"], 10) || "SBIR";
  const component = clean(topic["component"], 40);
  const page = `https://www.dodsbirsttr.mil/topics-app/?topic=${encodeURIComponent(topicCode)}`;
  const funder = component
    ? `U.S. Department of Defense (${component})`
    : "U.S. Department of Defense";
  return {
    id: `dod-sbir-${slug(topicCode)}`,
    grantTier: "Federal",
    poolTier: "federal",
    title,
    funderName: funder,
    funderType: "government",
    awardFloor: 0,
    awardCeiling: 0,
    deadline: closeDate,
    openDate,
    closeDate,
    isRolling: false,
    costSharingRequired: false,
    eligibleEntityTypes: ["for_profit"],
    demographicSetAsides: [],
    geographicScope: { level: "national", allowedStates: [] },
    applicationMethod: "online_portal",
    directApplyUrl: page,
    sourceUrl: page,
    isFreeToApply: true,
    directoryOnly: false,
    status: "open",
    summaryText: `Official DoD ${program} topic ${topicCode}: “${title}”. Opened ${openDate} and closes ${closeDate}. Submit through the DoD DSIP portal. The topic list does not publish an award amount; confirm the current topic notice.`,
  };
}

function topicsUrl(cycleName: string, release: string, keyword: string): string {
  const searchParam = {
    searchText: keyword.trim() || null,
    components: null,
    programYear: null,
    solicitationCycleNames: [cycleName],
    releaseNumbers: [release],
    topicReleaseStatus: ["Open"],
    modernizationPriorities: [],
    sortBy: "finalTopicCode,asc",
    technologyAreaIds: [],
    component: null,
    program: null,
  };
  return `${TOPICS_URL}?searchParam=${encodeURIComponent(JSON.stringify(searchParam))}&size=50&page=0`;
}

const cache = new Map<string, { grants: UnifiedGrant[]; expiresAt: number }>();

/** Fetch open DoD topics for one keyword. Never throws. */
export async function fetchOpenDsipTopics(keyword = "", now = new Date()): Promise<UnifiedGrant[]> {
  const key = keyword.trim().toLowerCase();
  const hit = cache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.grants;
  try {
    const solicitations = record(await getJson(SOLICITATIONS_URL));
    const active = Array.isArray(solicitations?.["active"])
      ? (solicitations["active"] as unknown[])
          .map(record)
          .filter((item): item is JsonRecord => Boolean(item))
      : [];
    const cycles = active.slice(0, 3);
    const found = new Map<string, UnifiedGrant>();
    for (const cycle of cycles) {
      const cycleName = clean(cycle["cycleName"], 80);
      if (!cycleName) continue;
      let releasesRaw: unknown;
      try {
        releasesRaw = await getJson(
          `${RELEASES_URL}?solicitationIds=${encodeURIComponent(cycleName)}&valueAsNumber=Y&searchByCycleName=Y`,
          5000,
        );
      } catch {
        continue;
      }
      const releases = (Array.isArray(releasesRaw) ? releasesRaw : [])
        .map(record)
        .filter((item): item is JsonRecord => Boolean(item))
        .slice(0, 3);
      const pages = await Promise.all(
        releases.map(async (release) => {
          const releaseKey = clean(release["key"], 40);
          if (!releaseKey) return [] as JsonRecord[];
          try {
            const payload = record(await getJson(topicsUrl(cycleName, releaseKey, keyword), 5000));
            return Array.isArray(payload?.["data"])
              ? (payload["data"] as unknown[])
                  .map(record)
                  .filter((item): item is JsonRecord => Boolean(item))
              : [];
          } catch {
            return [] as JsonRecord[];
          }
        }),
      );
      for (const topic of pages.flat()) {
        const grant = dsipTopicToUnifiedGrant(topic, now);
        if (grant) found.set(grant.id, grant);
      }
    }
    const grants = [...found.values()].slice(0, 25);
    cache.set(key, { grants, expiresAt: Date.now() + 10 * 60 * 1000 });
    return grants;
  } catch {
    return [];
  }
}
