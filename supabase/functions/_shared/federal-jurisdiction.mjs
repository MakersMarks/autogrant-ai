/**
 * Geography for a federal notice.
 *
 * Grants.gov's extract carries no state or county column. The previous bulk
 * ingest hard-coded every federal notice as "national" (eligible_states: []),
 * so a notice that says "Proposed projects must be conducted in Alaska" or
 * "Head Start ... Mahoning County, Ohio" looked open to every state. That was
 * the root cause of out-of-state federal grants showing in an Iowa feed.
 *
 * This module reads the notice's own title, summary and eligibility text and
 * returns the restriction it states. It never invents a restriction: when the
 * text names no place or only names a place as an example or as a demographic
 * group ("American Indian/Alaska Native"), it returns null and the row stays
 * open. The rules are shared by the bulk ingest, the app's read path and the
 * tests so the stored row and the displayed row cannot drift apart.
 */

const STATE_NAMES = Object.freeze({
  Alabama: "AL",
  Alaska: "AK",
  Arizona: "AZ",
  Arkansas: "AR",
  California: "CA",
  Colorado: "CO",
  Connecticut: "CT",
  Delaware: "DE",
  "District of Columbia": "DC",
  Florida: "FL",
  Georgia: "GA",
  Hawaii: "HI",
  Idaho: "ID",
  Illinois: "IL",
  Indiana: "IN",
  Iowa: "IA",
  Kansas: "KS",
  Kentucky: "KY",
  Louisiana: "LA",
  Maine: "ME",
  Maryland: "MD",
  Massachusetts: "MA",
  Michigan: "MI",
  Minnesota: "MN",
  Mississippi: "MS",
  Missouri: "MO",
  Montana: "MT",
  Nebraska: "NE",
  Nevada: "NV",
  "New Hampshire": "NH",
  "New Jersey": "NJ",
  "New Mexico": "NM",
  "New York": "NY",
  "North Carolina": "NC",
  "North Dakota": "ND",
  Ohio: "OH",
  Oklahoma: "OK",
  Oregon: "OR",
  Pennsylvania: "PA",
  "Rhode Island": "RI",
  "South Carolina": "SC",
  "South Dakota": "SD",
  Tennessee: "TN",
  Texas: "TX",
  Utah: "UT",
  Vermont: "VT",
  Virginia: "VA",
  Washington: "WA",
  "West Virginia": "WV",
  Wisconsin: "WI",
  Wyoming: "WY",
  "Puerto Rico": "PR",
  Guam: "GU",
  "U.S. Virgin Islands": "VI",
  "American Samoa": "AS",
  "Northern Mariana Islands": "MP",
});

const STATE_CODE_SET = new Set(Object.values(STATE_NAMES));
const STATE_ENTRIES = Object.entries(STATE_NAMES).sort((a, b) => b[0].length - a[0].length);
const STATE_NAME_BY_CODE = Object.fromEntries(
  Object.entries(STATE_NAMES).map(([name, code]) => [code, name]),
);

const ENTITY_MAP = Object.freeze({
  amp: "&",
  apos: "'",
  quot: '"',
  lt: "<",
  gt: ">",
  nbsp: " ",
  rsquo: "'",
  lsquo: "'",
  rdquo: '"',
  ldquo: '"',
  ndash: "-",
  mdash: "-",
});

function decodeText(value) {
  return String(value ?? "")
    .replace(/<[^>]+>/gu, " ")
    .replace(/&#x([0-9a-f]+);/giu, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/gu, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/giu, (match, name) => ENTITY_MAP[name.toLowerCase()] ?? match)
    .replace(/\s+/gu, " ")
    .trim();
}

/** Remove demographic group names that contain a state name. */
function scrubDemographicPlaces(text) {
  return text
    .replace(/\bAmerican\s+Indian\s*(?:\/\s*Alaska\s+Native|\band\s+Alaska\s+Native)?\b/giu, " ")
    .replace(/\bAlaska\s+Native(?:\s+(?:and|&)\s+Native\s+Hawaiian)?\b/giu, " ")
    .replace(/\bNative\s+Hawaiian\b/giu, " ")
    .replace(/\bAmerican\s+Indian\b/giu, " ");
}

/** State codes named by text. Longest names first so West Virginia is not Virginia. */
export function statesNamedInText(input) {
  const text = scrubDemographicPlaces(decodeText(input));
  if (!text) return [];
  const found = [];
  let working = text;
  for (const [name, code] of STATE_ENTRIES) {
    const pattern = new RegExp(`\\b${name.replace(/\s+/gu, "\\s+")}\\b`, "giu");
    if (!pattern.test(working)) continue;
    found.push(code);
    working = working.replace(pattern, " ");
  }
  // "Cedar Rapids, IA" style postal codes. A comma is required so the word
  // "IN" or the pronoun "OR" is never read as Indiana or Oregon.
  for (const match of text.matchAll(/,\s*([A-Z]{2})\b/gu)) {
    const code = match[1];
    if (STATE_CODE_SET.has(code) && !found.includes(code)) found.push(code);
  }
  return found;
}

const NATIONWIDE_WORDING =
  /\b(?:nationwide|nation-wide|national\s+(?:program|competition|initiative|small\s+business)|all\s+(?:50|fifty)\s+states|across\s+(?:the\s+)?(?:entire\s+)?(?:united\s+states|country)|any\s+state\s+in\s+the\s+(?:u\.?s\.?|united\s+states))\b/iu;

const LOCATION_CUE =
  /\b(?:must|shall|should|required|only|exclusively|eligib\w*|located|based|headquartered|situated|operating|doing\s+business|conducted|performed|delivered|implemented|carried\s+out|serve|serving|residents?|businesses?|employers?|organizations?|nonprofits?|projects?|activities|services?)\b[^.;]{0,120}\b(?:in|within|from|of|across|to)\b/iu;

const AGENCY_ADDRESS =
  /^\s*(?:the\s+)?(?:agency|funder|foundation|department|office|headquarters|organization|organization's)\b/iu;

const LOCAL_NAME_STOPWORDS = new Set([
  "The",
  "This",
  "That",
  "These",
  "Those",
  "Each",
  "Any",
  "Every",
  "All",
  "Some",
  "Many",
  "Most",
  "Rural",
  "Urban",
  "Local",
  "State",
  "Federal",
  "United",
  "Tribal",
  "Public",
  "Private",
  "Nonprofit",
  "Small",
  "Business",
  "Community",
  "Regional",
  "Metropolitan",
  "Designated",
  "Eligible",
  "Targeted",
  "Underserved",
  "Low",
  "High",
  "New",
  "North",
  "South",
  "East",
  "West",
  "Central",
  "Greater",
  "Lower",
  "Upper",
]);

function cleanPlaceName(value) {
  const words = value
    .trim()
    .split(/\s+/u)
    .filter(Boolean);
  if (!words.length) return "";
  for (const word of words) {
    const bare = word.replace(/[.'-]+$/gu, "");
    if (LOCAL_NAME_STOPWORDS.has(bare)) return "";
  }
  return value.trim().replace(/\s+/gu, " ");
}

/** Named counties in a title or a restriction sentence, e.g. "Mahoning County". */
function countiesIn(text) {
  const found = [];
  const source = scrubDemographicPlaces(text);
  for (const match of source.matchAll(
    /\bCounty\s+of\s+([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){0,2})\b/gu,
  )) {
    const name = cleanPlaceName(match[1] ?? "");
    if (name && !found.includes(`${name} County`)) found.push(`${name} County`);
  }
  for (const match of source.matchAll(
    /\b([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){0,2})\s+(County|Parish|Borough)\b/gu,
  )) {
    const name = cleanPlaceName(match[1] ?? "");
    if (!name) continue;
    const place = `${name} ${match[2]}`;
    if (!found.includes(place)) found.push(place);
  }
  return found;
}

function citiesIn(text) {
  const found = [];
  const source = scrubDemographicPlaces(text);
  for (const match of source.matchAll(
    /\b(?:City|Town|Village|Borough|Township)\s+of\s+([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){0,2})\b/gu,
  )) {
    const name = cleanPlaceName(match[1] ?? "");
    if (name && !found.includes(name)) found.push(name);
  }
  return found;
}

function sentencesOf(text) {
  return text
    .split(/(?<=[.!?;])\s+|\n+/u)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

/** A restriction only counts when the sentence names a place and limits who or where. */
function restrictedStatesFromSentence(sentence) {
  if (NATIONWIDE_WORDING.test(sentence)) return [];
  const cleaned = scrubDemographicPlaces(sentence);
  const states = statesNamedInText(cleaned);
  if (!states.length) return [];
  if (AGENCY_ADDRESS.test(cleaned) && !/\b(?:applicants?|businesses?|projects?|activities|eligible)\b/iu.test(cleaned)) {
    return [];
  }
  // "American Indian" or "Alaska Native" is a demographic group, not a place,
  // and scrubDemographicPlaces has already removed it.
  if (!LOCATION_CUE.test(cleaned)) return [];
  // Reject a sentence that merely lists the funder's own address without a
  // restriction verb. "Contact our office in Des Moines, Iowa" is not a rule.
  if (
    /\b(?:contact|visit|mail|send|call|office|located\s+at|headquarters\s+at)\b/iu.test(cleaned) &&
    !/\b(?:must|shall|required|only|eligib|residents?|businesses?|projects?|applicants?)\b/iu.test(cleaned)
  ) {
    return [];
  }
  return states;
}

function deriveStatesFromText(title, body) {
  const bodyStates = new Set();
  for (const sentence of sentencesOf(body)) {
    for (const code of restrictedStatesFromSentence(sentence)) bodyStates.add(code);
  }
  const titleClean = scrubDemographicPlaces(title);
  let titleStates = [];
  if (!NATIONWIDE_WORDING.test(titleClean)) {
    const found = statesNamedInText(titleClean);
    // A title naming 1-4 states is a geographic program. A title naming many
    // states is unlikely to be a restriction and is left unstated.
    if (found.length >= 1 && found.length <= 4) titleStates = found;
  }
  if (bodyStates.size >= 1 && bodyStates.size <= 4) {
    // A body restriction is the stronger statement when both exist.
    return { states: [...bodyStates], from: "body" };
  }
  if (titleStates.length) return { states: titleStates, from: "title" };
  return { states: [], from: "" };
}

function deriveLocalPlaces(title, body, states) {
  const titleClean = decodeText(title);
  const bodySentences = sentencesOf(body);
  const counties = [];
  const cities = [];
  const add = (list, value) => {
    if (value && !list.includes(value)) list.push(value);
  };

  // A county or city in the title is part of the program's own name.
  for (const county of countiesIn(titleClean)) add(counties, county);
  for (const city of citiesIn(titleClean)) add(cities, city);

  for (const sentence of bodySentences) {
    if (NATIONWIDE_WORDING.test(sentence)) continue;
    const cleaned = scrubDemographicPlaces(sentence);
    if (!LOCATION_CUE.test(cleaned)) continue;
    // Only a sentence that also names a state or a local limiting phrase.
    const hasState = statesNamedInText(cleaned).length > 0;
    const localCue =
      /\b(?:located|based|residents?|businesses?|employers?|projects?|activities|services?|within|inside|serving|serve|only)\b/iu.test(
        cleaned,
      );
    if (!hasState && !localCue) continue;
    for (const county of countiesIn(cleaned)) add(counties, county);
    for (const city of citiesIn(cleaned)) add(cities, city);
  }
  return { counties, cities };
}

/**
 * The federal notice's stated geography, or null when it names no restriction.
 * Shape matches UnifiedGrant.geographicScope and the site_grants columns.
 */
export function federalGeographicScope({ title = "", summary = "", eligibilityNotes = "" } = {}) {
  const cleanTitle = decodeText(title);
  const cleanSummary = decodeText(summary);
  const cleanNotes = decodeText(eligibilityNotes);
  if (!cleanTitle && !cleanSummary && !cleanNotes) return null;

  const body = [cleanSummary, cleanNotes].filter(Boolean).join(". ");
  const { states, from } = deriveStatesFromText(cleanTitle, body);
  const { counties, cities } = deriveLocalPlaces(cleanTitle, body, states);

  if (!states.length && !counties.length && !cities.length) return null;

  const level = counties.length || cities.length ? "local_county" : "state_specific";
  const restriction =
    counties.length && !cities.length
      ? "county"
      : cities.length && !counties.length
        ? "city"
        : counties.length && cities.length
          ? "county"
          : "state";
  const basis = [
    states.length ? `state(s) ${states.join(", ")}` : "",
    counties.length ? `counties ${counties.join(", ")}` : "",
    cities.length ? `cities ${cities.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("; ");
  return {
    level,
    allowedStates: states,
    ...(cities.length ? { allowedCities: cities } : {}),
    ...(counties.length ? { allowedCounties: counties } : {}),
    restriction,
    basis: `${from === "body" ? "notice text" : "notice title"} names ${basis}`,
  };
}

/** Merge a stored scope with the scope derived from the notice's own words. */
export function mergeGeographicScopes(stored, derived) {
  if (!derived) return stored ?? null;
  const storedStates = (stored?.allowedStates ?? []).filter(
    (code) => code && !["ALL", "US", "NATIONAL"].includes(String(code).toUpperCase()),
  );
  const derivedStates = derived.allowedStates ?? [];
  let allowedStates = derivedStates;
  if (storedStates.length && derivedStates.length) {
    const overlap = derivedStates.filter((code) => storedStates.includes(code));
    allowedStates = overlap.length ? overlap : derivedStates;
  } else if (storedStates.length && !derivedStates.length) {
    // A derived city/county rule without a state keeps the stored state fence.
    allowedStates = storedStates;
  }
  const allowedCities = derived.allowedCities ?? stored?.allowedCities ?? [];
  const allowedCounties = derived.allowedCounties ?? stored?.allowedCounties ?? [];
  const hasLocal = allowedCities.length > 0 || allowedCounties.length > 0;
  return {
    level: hasLocal ? "local_county" : allowedStates.length ? "state_specific" : stored?.level ?? "national",
    allowedStates,
    ...(allowedCities.length ? { allowedCities } : {}),
    ...(allowedCounties.length ? { allowedCounties } : {}),
  };
}

export { STATE_NAME_BY_CODE, STATE_NAMES, decodeText };
