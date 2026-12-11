/**
 * Public-record research links for a funder.
 *
 * Paid grant platforms sell 990-based funder intelligence. AutoGrant instead
 * links to the public records those products are built on, plus an honest web
 * search, and says what each source can and cannot prove.
 */

export type FunderResearchLink = {
  label: string;
  href: string;
  note: string;
};

export type FunderResearchInput = {
  funderName: string;
  /** `government`, `private_foundation`, `nonprofit`, `corporate`, ... */
  funderType?: string | null;
  officialUrl?: string | null;
};

function safeHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function funderResearchLinks(input: FunderResearchInput): FunderResearchLink[] {
  const name = input.funderName.trim().slice(0, 160);
  if (!name) return [];
  const encoded = encodeURIComponent(name);
  const type = (input.funderType ?? "").trim().toLowerCase();
  const isGovernment = type === "government";
  const links: FunderResearchLink[] = [];

  const officialUrl = safeHttpUrl(input.officialUrl);
  if (officialUrl) {
    links.push({
      label: "Official listing",
      href: officialUrl,
      note: "The funder's own page is the source of truth for current programs, rules and deadlines.",
    });
  }

  if (!isGovernment) {
    links.push({
      label: "990 filings & finances",
      href: `https://projects.propublica.org/nonprofits/search?q=${encoded}`,
      note: "ProPublica's Nonprofit Explorer shows IRS filings when the funder is a registered nonprofit. No result means it files differently or not at all.",
    });
    links.push({
      label: "Candid Foundation Directory",
      href: "https://fconline.foundationcenter.org/",
      note: "Candid's paid grantmaker database. Sign in with your Candid account, search this funder, and open its grants history. AutoGrant has no Candid API key and does not copy or invent Candid records.",
    });
    links.push({
      label: "Candid 990 Finder",
      href: "https://candid.org/research-and-verify-nonprofits/990-finder",
      note: "Free Candid lookup. Open the funder's latest Form 990 or 990-PF and read the grants paid section. A filing is history, not a current deadline.",
    });
  }

  if (isGovernment) {
    links.push({
      label: "Federal award history",
      href: "https://www.usaspending.gov/keyword_search",
      note: `Open USAspending and search “${name}” to see federal awards where the agency appears. Absence is not proof it never funded a project.`,
    });
  }

  links.push({
    label: "Search past grantees",
    href: `https://duckduckgo.com/?q=${encodeURIComponent(`"${name}" grant awarded recipients`)}`,
    note: "A web search for public winner announcements. Treat it as a starting point, not a verified recipient list.",
  });

  return links;
}
