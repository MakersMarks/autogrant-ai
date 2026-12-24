/**
 * One source for the public site name, URL and structured data.
 *
 * The site URL is set at build time with VITE_SITE_URL. Until the owner sets a
 * custom domain, the Workers address is the real public origin. Canonical tags
 * stay relative, so they follow whatever domain serves the page.
 */

const FALLBACK_SITE_URL = "https://makersmarks-autogrant-ai.jeremiahdaniels95.workers.dev";

function configuredSiteUrl(): string {
  try {
    const value = (import.meta.env as Record<string, string | undefined>)["VITE_SITE_URL"];
    return typeof value === "string" ? value.trim() : "";
  } catch {
    return "";
  }
}

export const SITE_URL = (configuredSiteUrl() || FALLBACK_SITE_URL).replace(/\/+$/u, "");
export const SITE_NAME = "AutoGrant AI";
export const SITE_DESCRIPTION =
  "Find open small business grants you actually qualify for. Check real requirements first, then draft your application in your own voice.";
export const SITE_IMAGE = `${SITE_URL}/images/landing-team.jpg`;
export const SITE_IMAGE_ALT =
  "Small business owner reviewing a grant application beside a laptop in her bakery";

export function absoluteUrl(path: string): string {
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

function organizationNode() {
  return {
    "@type": "Organization",
    "@id": `${SITE_URL}/#organization`,
    name: SITE_NAME,
    url: SITE_URL,
    description:
      "AutoGrant AI helps small businesses find non-dilutive grants and prepare grant applications.",
    areaServed: "US",
    parentOrganization: { "@type": "Organization", name: "Magonee" },
  };
}

function websiteNode() {
  return {
    "@type": "WebSite",
    "@id": `${SITE_URL}/#website`,
    url: SITE_URL,
    name: SITE_NAME,
    description: SITE_DESCRIPTION,
    inLanguage: "en-US",
    publisher: { "@id": `${SITE_URL}/#organization` },
  };
}

function applicationNode() {
  return {
    "@type": "SoftwareApplication",
    "@id": `${SITE_URL}/#application`,
    name: SITE_NAME,
    url: SITE_URL,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    description: SITE_DESCRIPTION,
    featureList: [
      "Grant directory with federal, state, local and foundation programs",
      "Eligibility screen before a draft starts",
      "Proposal drafting from saved business facts and documents",
      "Budget and document checklist",
      "Deadline tracker",
    ],
    publisher: { "@id": `${SITE_URL}/#organization` },
  };
}

export function landingGraph(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@graph": [organizationNode(), websiteNode(), applicationNode()],
  };
}

export function pageGraph(input: {
  path: string;
  title: string;
  description: string;
  type?: "WebPage" | "AboutPage" | "FAQPage" | "CollectionPage";
  /** ISO date the facts on the page were last checked. Never a guess. */
  dateModified?: string;
}): Record<string, unknown> {
  const url = absoluteUrl(input.path);
  return {
    "@context": "https://schema.org",
    "@graph": [
      organizationNode(),
      {
        "@type": input.type ?? "WebPage",
        "@id": `${url}#webpage`,
        url,
        name: input.title,
        description: input.description,
        isPartOf: { "@id": `${SITE_URL}/#website` },
        about: { "@id": `${SITE_URL}/#organization` },
        inLanguage: "en-US",
        ...(input.dateModified ? { dateModified: input.dateModified } : {}),
      },
      {
        "@type": "BreadcrumbList",
        "@id": `${url}#breadcrumb`,
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_URL}/` },
          { "@type": "ListItem", position: 2, name: input.title, item: url },
        ],
      },
    ],
  };
}
