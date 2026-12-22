import { directoryPreviewPrograms, directoryUpdatedAt } from "@/lib/grants/directory";
import {
  businessFor,
  regionFor,
  restrictionLine,
  tradeFits,
  type OwnerType,
} from "@/lib/grants/preview-fit";
import {
  isMicrograntAmount,
  type PreviewProgram,
  type PreviewRegion,
} from "@/lib/grants/preview-ranking";
import { US_STATE_OPTIONS } from "@/lib/intake-choices";
import { isConfirmedOpenOpportunity } from "@/lib/grants/opportunity-status";

/**
 * The public grant hubs: one page per owner group, industry, award size and
 * state. Every page is built from the same checked directory the product uses,
 * so a hub can never promise a program the feed does not hold.
 *
 * The rule is the same on every page: a row appears only when the funder's own
 * page states an amount, the program still takes applications (or is rolling),
 * and a for-profit small business may apply.
 *
 * A page leads with the programs that make it different: those whose own text
 * names the owner group, or the trade. A short list of programs open to any
 * small business follows. A hub without enough programs of its own is not
 * published, so the sitemap never offers a page with nothing on it.
 *
 * The list of pages follows the data. Two tables below add a page for a trade
 * or an owner group that no hand-written hub covers, so a checked grant with no
 * page today gets its page the next time the directory is read. The page is
 * still gated by MIN_LEAD_ROWS, so a new trade cannot publish an empty page.
 */

export type PublicHubKind = "owner" | "industry" | "amount";

export type PublicHub = {
  /** Last part of /grants/<slug>. */
  slug: string;
  kind: PublicHubKind;
  /** H1. */
  heading: string;
  /** Meta description, one sentence. */
  description: string;
  /** Honest lead paragraph. */
  intro: string;
  /**
   * The funder's own words for the group or trade. A lead row must match this
   * text, so the page never borrows relevance it cannot show.
   */
  leadPattern?: RegExp;
  /**
   * The set-aside tags the funder's page carries. A row with one of these tags
   * leads the page even when its summary does not repeat the group's name.
   */
  owner?: readonly Exclude<OwnerType, "any">[];
  /** Trades the page may show. A program that excludes the trade is dropped. */
  trades?: readonly string[];
  /** Largest published maximum award the page keeps. */
  maxAward?: number;
  /** True when the trade or owner table built this hub, not hand-written copy. */
  generated?: true;
};

/** A hub page needs at least this many programs of its own to be worth a page. */
export const MIN_LEAD_ROWS = 2;

/** The hand-written hubs, with copy that reads like a person wrote it. */
const EDITORIAL_HUBS: readonly PublicHub[] = [
  {
    slug: "women-owned",
    kind: "owner",
    heading: "Grants for Women-Owned Small Businesses",
    description:
      "Checked grants and prizes for women-owned small businesses. Each one shows the funder's amount, deadline and application page.",
    intro:
      "Each program here names women-owned businesses in its own text. That text can be the title or the summary. It can also be the line about who can apply. A short list of programs open to any small business follows. A woman-owned business can apply to those too.",
    leadPattern:
      /\bwomen[- ]owned\b|\bwoman[- ]owned\b|\bwomen(?:['’]s)? (?:business|founders?|entrepreneurs?|owned)|\\bmompreneur|\\bwomen-owned\\b/iu,
    owner: ["woman"],
  },
  {
    slug: "veteran-owned",
    kind: "owner",
    heading: "Grants for Veteran-Owned Small Businesses",
    description:
      "Checked grants and prizes for veteran-owned small businesses. Each one shows the funder's amount, deadline and application page.",
    intro:
      "Each program here names veterans or veteran-owned businesses in its own text. A line on each card says who the funder allows.",
    leadPattern: /\bveteran/iu,
    owner: ["veteran"],
  },
  {
    slug: "minority-owned",
    kind: "owner",
    heading: "Grants for Minority-Owned Small Businesses",
    description:
      "Checked grants and prizes for minority-owned small businesses. This includes Black, Hispanic, Asian American, Indigenous and Middle Eastern founders.",
    intro:
      "Each program here names a minority founder group in its own text or set-aside list. The card says which group the funder allows. Check it against your own business.",
    leadPattern:
      /\bminority[- ]owned\b|\bblack[- ]owned\b|\bhispanic\b|\blatin[oa]\b|\basian[- ]owned\b|\bnative american\b|\bindigenous\b/iu,
    owner: ["minority", "black", "hispanic", "asian", "pacific_islander", "indigenous", "mena"],
  },
  {
    slug: "microgrants",
    kind: "amount",
    heading: "Small Business Microgrants Under $25,000",
    description:
      "Checked microgrants for small businesses that list a top award of $25,000 or less. Each one shows the deadline and the funder's page.",
    intro:
      "Every program on this page lists a top award of $25,000 or less. A small award is often the fastest first win. It also gives you a track record for larger funders.",
    maxAward: 25_000,
  },
  {
    slug: "food-and-beverage",
    kind: "industry",
    heading: "Grants for Restaurants, Cafes and Food Businesses",
    description:
      "Checked grants and prizes for restaurants, cafes, bakeries and food trucks. Each one shows the funder's amount and deadline.",
    intro:
      "Each program here names a kitchen or food business in its own text. That includes restaurants, cafes, bakeries, caterers and food trucks. A program that names another trade only is left off the page.",
    trades: ["restaurant", "bakery", "events"],
    leadPattern:
      /\brestaurant|\bcaf[eé]\b|\bbakery|\bbaker\b|\bfood\b|\bcoffee\b|\bpastry|\bcatering|\bkitchen\b|\bfood truck/iu,
  },
  {
    slug: "retail-and-ecommerce",
    kind: "industry",
    heading: "Grants for Retail Shops and Online Stores",
    description:
      "Checked grants and prizes for retail shops, boutiques and online stores. Each one shows the funder's amount and deadline.",
    intro:
      "Each program here names a shop or online store in its text. This includes retail shops, boutiques and online stores. Marketplace sellers count too. Each row shows the funder's amount and window.",
    trades: ["retail", "ecommerce"],
    leadPattern:
      /\bretail|\bstorefront|\bshop\b|\bboutique|\be-?commerce|\bonline store|\betsy\b|\bshopify/iu,
  },
  {
    slug: "skilled-trades",
    kind: "industry",
    heading: "Grants for Contractors, Trades and Cleaning Businesses",
    description:
      "Checked grants and prizes for contractors, landscapers, auto shops and cleaning businesses. Each one shows the funder's amount and deadline.",
    intro:
      "Each program here names a trade in its own text. Trades here include construction, HVAC, plumbing and electrical work. Landscaping, auto repair and cleaning count too. Equipment grants are common in this group.",
    trades: ["construction", "cleaning", "landscaping", "auto"],
    leadPattern:
      /\bconstruction|\bcontractor|\bplumb|\belectrical|\bhvac\b|\blandscap|\blaw n\b|\bauto repair|\bmechanic|\bcleaning\b|\bjanitorial/iu,
  },
  {
    slug: "tech-and-software",
    kind: "industry",
    heading: "Grants for Software and Tech Companies",
    description:
      "Checked grants and prizes for software, SaaS and technology companies. Each one shows the funder's amount and deadline.",
    intro:
      "Each program here names software, technology or a new technical product in its text. This includes federal research money for small firms. Each row names who the funder allows to apply.",
    trades: ["tech"],
    leadPattern: /\bsoftware\b|\bsaas\b|\btechnology\b|\bdeveloper\b|\bstartup|\bdigital\b/iu,
  },
  {
    slug: "childcare-and-education",
    kind: "industry",
    heading: "Grants for Daycares, Preschools and Child Care",
    description:
      "Checked grants and prizes for daycares, preschools and early childhood businesses. Each one shows the funder's amount and deadline.",
    intro:
      "Each program here names a child care business in its own text. This includes daycare, preschool and early childhood programs. Each row shows the amount and who may apply.",
    trades: ["childcare"],
    leadPattern: /\bchild ?care\b|\bdaycare\b|\bpreschool\b|\bearly childhood\b/iu,
  },
];

/**
 * A page for every other trade the directory can name. The trade key is the
 * same key the match quiz uses, so the page and the quiz read one list. A hub
 * built here is published only when its own text match finds MIN_LEAD_ROWS.
 */
const TRADE_HUB_COPY: Record<string, { heading: string; description: string; pattern: RegExp }> = {
  salon: {
    heading: "Grants for Salons, Barbers and Spas",
    description:
      "Checked grants and prizes for salons, barbers and spas. Each one shows the funder's amount and deadline.",
    pattern:
      /\b(?:salons?|beauty|barbers?(?:shop)?|cosmetolog\w*|stylists?|spas?|personal care)\b/iu,
  },
  professional: {
    heading: "Grants for Consultants and Professional Services",
    description:
      "Checked grants and prizes for consultants, bookkeepers and marketers. And for architects and engineers too. Each one shows the funder's amount and deadline.",
    pattern:
      /\b(?:consult(?:ant|ants|ing)?|accountants?|accounting|bookkeeping|law firms?|marketing|advertis\w*|architects?|engineers?|engineering)\b/iu,
  },
  healthcare: {
    heading: "Grants for Clinics, Dental and Health Practices",
    description:
      "Checked grants and prizes for clinics, dental practices, therapists and pharmacies. Each one shows the funder's amount and deadline.",
    pattern:
      /\b(?:clinics?|dental|dentists?|medical|health ?care|therapy|therapists?|pharmac(?:y|ies)|chiropract\w*|physicians?)\b/iu,
  },
  fitness: {
    heading: "Grants for Gyms, Studios and Fitness Businesses",
    description:
      "Checked grants and prizes for gyms, yoga and pilates studios and personal trainers. Each one shows the funder's amount and deadline.",
    pattern: /\b(?:gyms?|fitness|yoga|pilates|personal training|martial arts|dance studio)\b/iu,
  },
  creative: {
    heading: "Grants for Artists, Photographers and Makers",
    description:
      "Checked grants and prizes for artists, photographers, designers and makers. Each one shows the funder's amount and deadline.",
    pattern:
      /\b(?:artists?|photograph\w*|creatives?|designers?|illustrators?|musicians?|makers?|craft\w*|videograph\w*)\b/iu,
  },
  transportation: {
    heading: "Grants for Trucking, Delivery and Logistics",
    description:
      "Checked grants and prizes for trucking, courier, delivery and logistics firms. Each one shows the funder's amount and deadline.",
    pattern:
      /\b(?:trucks?|trucking|freight|logistics|transportation|rideshare|couriers?|delivery)\b/iu,
  },
  manufacturing: {
    heading: "Grants for Manufacturers and Makers",
    description:
      "We check grants and prizes for manufacturers and factories. We check them for fabrication shops too. Each one shows the funder's amount and deadline.",
    pattern: /\b(?:manufactur\w*|factor(?:y|ies)|fabricat\w*|assembly)\b/iu,
  },
  farm: {
    heading: "Grants for Farms, Ranches and Agriculture",
    description:
      "Checked grants and prizes for farms, ranches and agricultural businesses. Each one shows the funder's amount and deadline.",
    pattern:
      /\b(?:farms?|farmers?|farming|ranch\w*|agricultur\w*|livestock|crops?|dairy|greenhouses?|vineyards?|orchards?)\b/iu,
  },
  realestate: {
    heading: "Grants for Real Estate and Property Businesses",
    description:
      "Checked grants and prizes for realtors and landlords. Also for firms that manage property. Each one shows the funder's amount and deadline.",
    pattern: /\b(?:real estate|property management|landlords?|realtors?|rental property)\b/iu,
  },
  pets: {
    heading: "Grants for Pet Care and Grooming",
    description:
      "Checked grants and prizes for pet care, grooming, kennels and veterinary businesses. Each one shows the funder's amount and deadline.",
    pattern: /\b(?:pets?|pet care|grooming|kennels?|veterinary|veterinarians?|animal care)\b/iu,
  },
};

/** A page for an owner group the hand-written hubs do not cover. */
const OWNER_HUB_COPY: readonly {
  slug: string;
  heading: string;
  description: string;
  owner: readonly Exclude<OwnerType, "any">[];
}[] = [
  {
    slug: "lgbtq-owned",
    heading: "Grants for LGBTQ+-Owned Small Businesses",
    description:
      "Checked grants and prizes for LGBTQ+-owned small businesses. Each one shows the funder's amount, deadline and application page.",
    owner: ["lgbtq"],
  },
  {
    slug: "rural-businesses",
    heading: "Grants for Rural Small Businesses",
    description:
      "Checked grants and prizes for small businesses in a rural county or town. Each one shows the funder's amount and deadline.",
    owner: ["rural"],
  },
  {
    slug: "immigrant-owned",
    heading: "Grants for Immigrant and Refugee Founders",
    description:
      "Checked grants and prizes for immigrant and refugee owners. Each one shows the funder's amount and deadline.",
    owner: ["immigrant"],
  },
  {
    slug: "military-spouse-owned",
    heading: "Grants for Military Spouse-Owned Businesses",
    description:
      "Checked grants and prizes for military spouse business owners. Each one shows the funder's amount and deadline.",
    owner: ["military_spouse"],
  },
  {
    slug: "disability-owned",
    heading: "Grants for Founders with a Disability",
    description:
      "Checked grants and prizes for founders with a disability. Each one shows the funder's amount and deadline.",
    owner: ["disability"],
  },
  {
    slug: "low-income-founders",
    heading: "Grants for Low-Income and HUBZone Founders",
    description:
      "Checked grants and prizes for founders in a low-income area or HUBZone. Each one shows the funder's amount and deadline.",
    owner: ["low_income"],
  },
  {
    slug: "justice-impacted-owned",
    heading: "Grants for Justice-Impacted Entrepreneurs",
    description:
      "Checked grants and prizes for founders with a past conviction. Each one shows the funder's amount and deadline.",
    owner: ["justice_impacted"],
  },
  {
    slug: "student-founders",
    heading: "Grants for Student Founders",
    description:
      "Checked grants and prizes for student business owners. Each one shows the funder's amount and deadline.",
    owner: ["student"],
  },
];

function generatedTradeHubs(): PublicHub[] {
  const covered = new Set(EDITORIAL_HUBS.flatMap((hub) => hub.trades ?? []));
  return Object.entries(TRADE_HUB_COPY)
    .filter(([key]) => !covered.has(key))
    .map(([key, copy]) => ({
      slug: key,
      kind: "industry" as const,
      heading: copy.heading,
      description: copy.description,
      intro: `Each program here names this trade in its own text. Each card shows the funder's amount, deadline and application page. You also get a short list of programs open to any small business.`,
      trades: [key],
      leadPattern: copy.pattern,
      generated: true as const,
    }));
}

function generatedOwnerHubs(): PublicHub[] {
  const covered = new Set(EDITORIAL_HUBS.flatMap((hub) => hub.owner ?? []));
  return OWNER_HUB_COPY.filter((copy) => copy.owner.every((type) => !covered.has(type))).map(
    (copy) => ({
      slug: copy.slug,
      kind: "owner" as const,
      heading: copy.heading,
      description: copy.description,
      intro: `A program here carries the funder's own set-aside for this group. The card says who may apply, so you can check it against your own business. A short list of programs open to any small business follows.`,
      owner: copy.owner,
      generated: true as const,
    }),
  );
}

/**
 * Every hub the site knows. Publication is still decided by hubGroups, so this
 * list may hold a page with too few checked programs to publish today.
 */
export const PUBLIC_HUBS: readonly PublicHub[] = [
  ...EDITORIAL_HUBS,
  ...generatedTradeHubs(),
  ...generatedOwnerHubs(),
];

/** How many programs open to any business a hub page lists. */
export const OPEN_ROW_CAP = 12;

export type HubGroup = {
  key: "lead" | "open" | "in-state" | "national";
  heading: string;
  note: string;
  rows: PreviewProgram[];
  /** More rows exist than this page lists. */
  truncated?: boolean;
};

function byClosing(a: PreviewProgram, b: PreviewProgram): number {
  const left = a.close_date ?? "9999-12-31";
  const right = b.close_date ?? "9999-12-31";
  if (left !== right) return left.localeCompare(right);
  return (b.amount_max ?? 0) - (a.amount_max ?? 0);
}

/** The text a hub pattern reads: the row's own words, never the app's. */
function rowText(row: PreviewProgram): string {
  return `${row.title} ${row.summary_text ?? ""} ${row.eligibility_line ?? ""} ${(
    row.keywords ?? []
  ).join(" ")}`;
}

/** The base rule every hub row passes: award size and the trade rule. */
// All hubs use the same public data. Build the preview once for a given
// day, then filter into fresh arrays before sorting. No user data is cached.
let cachedDirectory: { day: string; rows: PreviewProgram[] } | undefined;
function hubDirectory(day: string): readonly PreviewProgram[] {
  if (cachedDirectory?.day !== day) {
    cachedDirectory = { day, rows: directoryPreviewPrograms(day) };
  }
  return cachedDirectory.rows;
}

function hubBaseRows(
  hub: PublicHub,
  today: string,
  rows: readonly PreviewProgram[] = hubDirectory(today),
): PreviewProgram[] {
  return rows.filter((row) => {
    if (!isConfirmedOpenOpportunity(row)) return false;
    if (hub.maxAward !== undefined) {
      if (!isMicrograntAmount(row.amount_max)) return false;
      if ((row.amount_max ?? 0) > hub.maxAward) return false;
    }
    if (hub.trades?.length && !hub.trades.some((key) => tradeFits(row, businessFor(key)))) {
      return false;
    }
    return true;
  });
}

/**
 * The set-aside tag the matcher reads, and the owner type it stands for. This
 * table mirrors `ownerFits` in preview-fit.ts, and a test compares the two on
 * every directory row so a new tag cannot be added in one place only.
 */
const OWNER_TYPES_FOR_TAG: Record<string, readonly Exclude<OwnerType, "any">[]> = {
  women_owned: ["woman"],
  woman_owned: ["woman"],
  women: ["woman"],
  veteran_owned: ["veteran"],
  veteran: ["veteran"],
  minority_owned: ["minority"],
  minority: ["minority"],
  african_diaspora: ["black"],
  black_owned: ["black"],
  hispanic_owned: ["hispanic"],
  asian_owned: ["asian"],
  pacific_islander_owned: ["pacific_islander"],
  indigenous_owned: ["indigenous"],
  mena_owned: ["mena"],
  lgbtq: ["lgbtq"],
  lgbtq_owned: ["lgbtq"],
  rural: ["rural"],
  rural_business: ["rural"],
  immigrant_owned: ["immigrant"],
  refugee_owned: ["immigrant"],
  military_spouse_owned: ["military_spouse"],
  disability_owned: ["disability"],
  hubzone_or_low_income: ["low_income"],
  justice_impacted: ["justice_impacted"],
  student: ["student"],
  student_founder: ["student"],
  youth: ["student"],
};

/** True when the funder's set-aside list includes a group this page covers. */
function taggedForOwner(
  owners: readonly Exclude<OwnerType, "any">[],
  row: PreviewProgram,
): boolean {
  const tags = (row.set_asides ?? []).map((tag) => tag.toLowerCase());
  if (!tags.length) return false;
  const matched = (tag: string) =>
    (OWNER_TYPES_FOR_TAG[tag] ?? []).some((type) => owners.includes(type));
  // "all" means every named set-aside is required, so a row that also asks for
  // another group is not a page for this one alone.
  return row.demographic_match === "all" ? tags.every(matched) : tags.some(matched);
}

/** The rows that make a hub different: its own group or trade is named. */
export function hubLeadRows(
  hub: PublicHub,
  today = new Date().toISOString().slice(0, 10),
  rows: readonly PreviewProgram[] = hubDirectory(today),
): PreviewProgram[] {
  const base = hubBaseRows(hub, today, rows);
  if (!hub.leadPattern && !hub.owner?.length) return base.sort(byClosing);
  return base
    .filter((row) => {
      if (hub.owner?.length && taggedForOwner(hub.owner, row)) return true;
      return hub.leadPattern ? hub.leadPattern.test(rowText(row)) : false;
    })
    .sort(byClosing);
}

/** Programs open to any small business, for the short second list. */
export function hubOpenRows(
  hub: PublicHub,
  today = new Date().toISOString().slice(0, 10),
  directory: readonly PreviewProgram[] = hubDirectory(today),
): { rows: PreviewProgram[]; more: number } {
  const lead = new Set(hubLeadRows(hub, today, directory).map((row) => row.id));
  const rows = hubBaseRows(hub, today, directory)
    .filter((row) => !lead.has(row.id) && restrictionLine(row) === null)
    // "Open to any small business" must also mean anywhere in the country. A
    // program fenced to one state belongs on that state's page, not here.
    .filter((row) => regionFor(row).scope === "nationwide")
    .sort(byClosing);
  return { rows: rows.slice(0, OPEN_ROW_CAP), more: Math.max(rows.length - OPEN_ROW_CAP, 0) };
}

/**
 * The groups a hub page shows. A page with fewer than MIN_LEAD_ROWS of its own
 * programs has no group at all, so it is not published.
 */
export function hubGroups(
  hub: PublicHub,
  today = new Date().toISOString().slice(0, 10),
  rows: readonly PreviewProgram[] = hubDirectory(today),
): HubGroup[] {
  const lead = hubLeadRows(hub, today, rows);
  if (lead.length < MIN_LEAD_ROWS) return [];
  const groups: HubGroup[] = [
    {
      key: "lead",
      heading:
        hub.kind === "owner"
          ? "Programs for this owner group"
          : hub.kind === "industry"
            ? "Programs for this trade"
            : hub.heading,
      note:
        hub.kind === "owner"
          ? "The funder's own text names the owner group. The card says who may apply."
          : hub.kind === "industry"
            ? "The program's own text names this trade. Confirm every detail on the funder's page."
            : "The funder wrote each amount and deadline. Confirm every detail on the funder's page.",
      rows: lead,
    },
  ];
  if (hub.kind !== "amount") {
    const open = hubOpenRows(hub, today, rows);
    if (open.rows.length) {
      groups.push({
        key: "open",
        heading: "Also open to any small business",
        note: "These programs accept a business like yours and are not limited to one trade or owner group.",
        rows: open.rows,
        ...(open.more > 0 ? { truncated: true } : {}),
      });
    }
  }
  return groups;
}

export function hubBySlug(slug: string): PublicHub | undefined {
  const key = slug.trim().toLowerCase().replace(/\/+$/u, "");
  return PUBLIC_HUBS.find((hub) => hub.slug === key);
}

/** What the hub route does with one address today. */
export type HubRouteAction = "page" | "redirect" | "not-found";

/**
 * A real hub page renders. A real hub with too few open programs today sends
 * the visitor to /grants with a temporary redirect, so a bookmarked or indexed
 * page still lands on useful grant pages instead of a 404. A slug the site
 * never had stays a 404. The redirect is temporary because the page returns
 * as soon as the directory has enough open programs for it.
 */
export function hubRouteAction(
  slug: string,
  today = new Date().toISOString().slice(0, 10),
  rows: readonly PreviewProgram[] = hubDirectory(today),
): HubRouteAction {
  const hub = hubBySlug(slug);
  if (!hub) return "not-found";
  return hubGroups(hub, today, rows).length > 0 ? "page" : "redirect";
}

export function stateRouteAction(
  code: string,
  today = new Date().toISOString().slice(0, 10),
  rows: readonly PreviewProgram[] = hubDirectory(today),
): HubRouteAction {
  const state = stateHubFor(code);
  if (!state) return "not-found";
  return stateHubGroups(state.code, today, rows).length > 0 ? "page" : "redirect";
}

export function publishedHubs(
  today = new Date().toISOString().slice(0, 10),
  rows: readonly PreviewProgram[] = hubDirectory(today),
): PublicHub[] {
  return PUBLIC_HUBS.filter((hub) => hubGroups(hub, today, rows).length > 0);
}

export type StateHub = {
  /** /grants/state/<slug> */
  slug: string;
  code: string;
  name: string;
  /** Checked programs fenced to this state. */
  statePrograms: number;
  /** Checked national programs a business in this state may also use. */
  nationalPrograms: number;
};

/** The URL name for a state: "new-york", not "New York". */
export function stateSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "");
}

export function stateHubFor(slug: string): { code: string; name: string } | undefined {
  const wanted = stateSlug(slug);
  const found = US_STATE_OPTIONS.find(([, name]) => stateSlug(name) === wanted);
  return found ? { code: found[0], name: found[1] } : undefined;
}

function stateFits(region: PreviewRegion, code: string): boolean {
  return (region.scope === "state" || region.scope === "states") && region.states.includes(code);
}

/**
 * Every state gets a map tile. Only verified open opportunities are counted:
 * state-fenced rows and national rows open to any business. A state page is
 * published only when its own verified state programs exist.
 */
export type StateMapDatum = StateHub & {
  /** True only when the state has its own checked programs and a public page. */
  hasPage: boolean;
};

/** All 50 states for the map, including states with no checked in-state program yet. */
export function stateMapData(
  today = new Date().toISOString().slice(0, 10),
  directory: readonly PreviewProgram[] = hubDirectory(today),
): StateMapDatum[] {
  const scoped = new Map<string, number>();
  let national = 0;
  for (const row of directory) {
    if (!isConfirmedOpenOpportunity(row)) continue;
    const region = regionFor(row);
    if (region.scope === "nationwide") {
      national += 1;
      continue;
    }
    if (region.scope !== "state" && region.scope !== "states") continue;
    for (const code of region.states) scoped.set(code, (scoped.get(code) ?? 0) + 1);
  }
  return US_STATE_OPTIONS.filter(
    ([code]) => !["DC", "PR", "GU", "AS", "MP", "VI"].includes(code),
  ).map(([code, name]) => {
    const statePrograms = scoped.get(code) ?? 0;
    return {
      slug: stateSlug(name),
      code,
      name,
      statePrograms,
      nationalPrograms: national,
      hasPage: statePrograms > 0,
    };
  });
}

/** Public state pages stay limited to states with checked in-state programs. */
export function stateHubs(
  today = new Date().toISOString().slice(0, 10),
  directory: readonly PreviewProgram[] = hubDirectory(today),
): StateHub[] {
  return stateMapData(today, directory)
    .filter((state) => state.hasPage)
    .map(({ hasPage: _hasPage, ...state }) => state)
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
}

/** The groups a state page shows: its own programs, then a short national list. */
export function stateHubGroups(
  code: string,
  today = new Date().toISOString().slice(0, 10),
  rows: readonly PreviewProgram[] = hubDirectory(today),
): HubGroup[] {
  const openRows = rows.filter(isConfirmedOpenOpportunity);
  const stateRows = openRows.filter((row) => stateFits(regionFor(row), code)).sort(byClosing);
  const nationalRows = openRows
    .filter((row) => regionFor(row).scope === "nationwide")
    .sort(byClosing);
  return [
    {
      key: "in-state" as const,
      heading: "Programs for this state",
      note: "Each program here names a place in this state, or the state itself. Your business must be in that place. The card names it.",
      rows: stateRows,
    },
    {
      key: "national" as const,
      heading: "National programs open in this state",
      note: "These programs accept a small business anywhere in the United States.",
      rows: nationalRows.slice(0, OPEN_ROW_CAP),
      ...(nationalRows.length > OPEN_ROW_CAP ? { truncated: true } : {}),
    },
  ].filter((group) => group.rows.length > 0);
}

/** Every public hub path, for the sitemap. No empty page is listed. */
export function publicHubPaths(
  today = new Date().toISOString().slice(0, 10),
  rows: readonly PreviewProgram[] = hubDirectory(today),
): string[] {
  return [
    "/grants",
    ...publishedHubs(today, rows).map((hub) => `/grants/${hub.slug}`),
    ...stateHubs(today, rows).map((hub) => `/grants/state/${hub.slug}`),
  ];
}

/** How many rows a hub page lists today: its lead rows plus the open list. */
export function hubListedCount(
  hub: PublicHub,
  today = new Date().toISOString().slice(0, 10),
  rows: readonly PreviewProgram[] = hubDirectory(today),
): number {
  return hubGroups(hub, today, rows).reduce((total, group) => total + group.rows.length, 0);
}

/** The date the directory was last checked, for the page and its structured data. */
export const hubCheckedDate: string = directoryUpdatedAt.slice(0, 10);
