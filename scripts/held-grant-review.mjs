/**
 * Pure review rules for held grant rows.
 *
 * A held row is one the strict admission gate would not admit on its last crawl.
 * The review reads the funder's page again and resolves it one of three ways:
 *  - admit: the page proves a business may apply and states a place, with a real
 *    window (actionable) or, when no window is printed, as a directory lead
 *    whose missing fact is written on the row;
 *  - reject: the page says the round is closed, the date has passed, the
 *    program is a loan or equity deal, the applicants are not businesses, or
 *    the URL is an aggregator, article or application form rather than a program;
 *  - hold: the page could not be read, or still lacks business eligibility proof.
 *
 * Nothing here guesses: a quote, date or amount is only published when it is
 * read from the live page. The gate stays strict; this module only decides
 * which rows are worth sending through it and records why the rest are out.
 */
import {
  businessExclusion,
  closedReasonFromText,
  eligibilityExcludesBusiness,
  eligibilityQuoteFromText,
  eligibilitySectionText,
  gateGrantRow,
  quoteSupportsBusiness,
} from "./grant-admission-gate.mjs";
import {
  amountFromPage,
  deadlineFromPage,
  isArticleUrl,
  isJunkProgramPage,
  pastDeadlineFromPage,
  rollingFromText,
} from "../supabase/functions/_shared/funder-discovery.mjs";
import { isNonDilutiveText, isRepayableGrant } from "../supabase/functions/_shared/repayable-policy.mjs";
import { extractRequiredDocuments } from "../supabase/functions/_shared/required-documents.mjs";
import { isRolling } from "./state-parsers/sc.mjs";

/** Aggregators and search pages are never the funder of a grant. */
const AGGREGATOR_HOST =
  /(?:^|\.)(?:grantdb\.org|grantwatch\.com|grantwatch\.org|instrumentl\.com|usgrants\.org|grantstation\.com|thegrantportal\.com|grantors\.org|fundsforngos\.org|grantconnect\.com|grantconnect\.org|candid\.org|guidestar\.org|grantfinder\.io|freshgrants\.com|grantexec\.com|stategrantsguide\.com|grantcompass\.co)$/iu;

/** A page title that labels an index or a form, not one named program. */
const GENERIC_PAGE_TITLE =
  /^(?:apply(?: now)?|grant details?|program applications?|grants?|grants? (?:and|&) (?:funding|resources)|funding opportunities|small business grant programs?|small business grants?|business grants?|incentives|economic development|community (?:&|and) economic development)$/iu;

/** A form-center page (city or county portal) is a form, not a program page. */
const FORM_TITLE = /^form\s*center\b/iu;

/** Press releases and newsroom posts about a program, not its rules page. */
const PRESS_PATH = /(?:^|\/)(?:press[-_]?releases?|newsroom|press[-_]?room|in-the-news)(?:\/|$)/iu;

/** A form or application portal page, not the program's rules page. */
const FORM_PATH =
  /\/(?:application-process|how-to-apply|apply-now|application-checklist|application-form|formcenter|form-center|forms?)(?:\/|$)/iu;

/** A repayment, equity or royalty instrument described on the page. */
const REPAYABLE_PAGE_SIGNAL =
  /\b(?:loan[- ]loss reserve|loan application|loan guarantee|loan program|lending program|loans? to (?:small )?business(?:es)?|micro-?lending|low-interest loans?|equity investment program|equity financing|revenue[- ]based financing|royalt(?:y|ies) agreement)\b/iu;

/** A page that covers several funds or tracks, not one program with one rule. */
const MULTI_TRACK =
  /\b(?:program hub|the fund includes|business support programs|multiple programs|(?:two|three|four|five|several|multiple|separate)\s+(?:grant\s+)?(?:grants?|grant programs?|grant opportunities|tracks?)|one of the following grants|current grant opportunities|grants? and resources|each of the business grant programs|several separate grant programs)\b/iu;

/** Named tracks on one fund page ("the Growth track", "the Impact track"). */
function distinctTracks(text) {
  const names = new Set();
  for (const match of String(text ?? "").matchAll(/\b([A-Z][a-z]{2,14})\s+track\b/gu)) {
    names.add(match[1].toLowerCase());
  }
  return names.size;
}

/** A city page that lists separate programs, forms, loans or tax credits. */
const HUB_PAGE_SIGNAL =
  /\b(?:listed below are (?:incentives|grants|programs)|incentives that are (?:currently )?available|new markets tax credit|current grant opportunities|grants and resources)\b/iu;

/** A hub page that mixes grants with loans or tax credits is not one grant. */
const LOAN_OR_TAX_HUB = /\b(?:loan program|new markets tax credit|tax increment financing|tax abatement|loan and grant)\b/iu;

/** A plain incentives index page, not one named program. */
const INCENTIVES_HUB_TITLE = /^(?:(?:business|economic|community|state)\s+incentives?|incentives(?:\s*(?:&|and)\s*tools)?)$/iu;

/** Lending, credit or equity mechanics that settle the question even when a
 * business-friendly sentence sits elsewhere on the page. */
const STRONG_LOAN_PAGE =
  /\b(?:loan[- ]loss reserve|lines? of credit|loan application|fillable loan|commercial loans|equity investment|equity financing|revenue[- ]based financing|royalt(?:y|ies) agreement)\b/iu;

/** Funding words a real grant page uses at least once. */
const FUNDING_WORD = /\b(?:grants?|funding|funds?|awards?|financ\w*|loans?|reimburs\w*|\$)\b/iu;

/** A discretionary incentive or a tax credit is not an open grant. */
const DISCRETIONARY =
  /\bdiscretionary\b[^.]{0,40}\b(?:incentive|grant|program)\b|\b(?:incentive|grant) program\b[^.]{0,40}\bdiscretionary\b/iu;
const RFP_PAGE = /\b(?:request for proposals?|RFP)\b/u;

/** "City must be the applicant" and similar applicant-only rules on the page. */
const APPLICANT_ONLY =
  /\b(?:city|county|municipality|local\s+government|public\s+agency|state\s+agency|school\s+district)\s+(?:must|shall)\s+be\s+the\s+applicant\b|\b(?:must|shall)\s+be\s+(?:a|an)\s+(?:city|county|municipality|local\s+government|public\s+agency|state\s+agency|school\s+district)\b|\b(?:non[- ]?profits?|501\s*\(\s*c\s*\)\s*\(\s*3\s*\))\s+only\b|\b(?:applications?|proposals?)\s+must\s+(?:include|come\s+from|be\s+(?:submitted|filed)\s+by)\b[^.]{0,80}\b(?:school\s+districts?|community\s+colleges?|cities|counties|municipalities|non-?profits?|local\s+governments?|public\s+agenc(?:y|ies)|government\s+agenc(?:y|ies)|tribes?)\b|\bonly\s+(?:[a-z]+\s+){0,5}(?:governments?|cities|counties|school\s+districts?|non-?profits?|organizations?)\s+(?:may|can)\s+apply\b|\b(?:request|application)\s+must\s+be\s+made\s+by\b[^.]{0,80}\b(?:government\s+agenc(?:y|ies)|state\s+agenc(?:y|ies)|local\s+government|county|city)\b|\b(?:school\s+districts?|cities|counties|local\s+governments?)\s+may\s+(?:receive|seek)\s+funding\b/iu;

/** Pages whose only audience is schools, teachers or students. */
const EDUCATOR_ONLY = /\b(?:school\s+districts?|educators?|teachers?|students?|endorsements?|community\s+colleges?|universities|institutions?\s+of\s+higher\s+(?:education|learning))\b/iu;

/**
 * The page has a who-may-apply sentence that names applicant types
 * ("Eligible applicants are arts organizations...") and names no business.
 */
function namedApplicantsExcludeBusiness(text) {
  const section = eligibilitySectionText(text);
  if (!section) return null;
  const sentence = /\beligible (?:applicants?|organizations?|entities|grantees)\s+(?:are|include|is|must be|:)\s*([^.]{4,160})/iu.exec(section);
  if (!sentence) return null;
  const named = sentence[1];
  const applicantNoun =
    /\b(?:organizations?|orgs?|agencies|districts?|schools?|non-?profits?|artists?|individuals?|groups?|businesses?|companies|firms?|institutions?|associations?|councils?|tribe|tribal|governments?|cities|city|counties|county|municipalities|providers?|students?|teachers?|residents?|hospitals?|health\s+systems?|housing\s+authorit\w+)\b/iu;
  if (!applicantNoun.test(named)) return null;
  const cleaned = sentence[0]
    .replace(/non[-\s]?profits?|not[-\s]for[-\s]?profit/giu, " ")
    .replace(/\b501\s*\(\s*c\s*\)\s*\(\s*3\s*\)/giu, " ");
  if (
    /\b(?:for[-\s]?profit|business(?:es)?|small\s+business|companies|company|firms?|corporations?|start-?ups?|entrepreneurs?|contractors?|retailers?|farmers?|producers?|manufacturers?)\b/iu.test(
      cleaned,
    )
  ) {
    return null;
  }
  return sentence[0].replace(/\s+/gu, " ").trim().slice(0, 100);
}

/** Reasons a stored hold entry already records that the gate rejected the row. */
const STORED_REJECT_REASONS = [
  /^who may apply does not include a for-profit business$/iu,
  /^program is for a school, students, teachers or a clinical residency/iu,
  /^listing is closed$/iu,
  /^reads as a loan, equity or repayable program$/iu,
  /^who may apply excludes a for-profit business/iu,
  /^the closing date has passed$/iu,
];

/** The stored reject reason for a held entry, or null when it is a true hold. */
export function storedRejectReason(entry) {
  const reasons = Array.isArray(entry?.reasons) ? entry.reasons : [];
  const match = reasons.find((reason) => STORED_REJECT_REASONS.some((pattern) => pattern.test(reason)));
  return match ? String(match) : null;
}

function money(value) {
  return `$${Number(value).toLocaleString("en-US")}`;
}

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./u, "");
  } catch {
    return "";
  }
}

/** Distinct "up to $X" caps the page prints; more than one means several tracks. */
function upToCaps(text) {
  const caps = new Set();
  for (const match of String(text ?? "").matchAll(/\bup to \$([\d,]+(?:\.\d+)?)\s*(million|thousand|k)?\b/giu)) {
    const base = Number(match[1].replace(/,/gu, ""));
    if (!Number.isFinite(base)) continue;
    const unit = String(match[2] ?? "").toLowerCase();
    const value = unit === "million" ? base * 1_000_000 : unit ? base * 1_000 : base;
    if (value >= 500) caps.add(value);
  }
  return [...caps];
}

/** Distinct program headings on one page (two or more means a hub page). */
function distinctGrantHeadings(text) {
  const names = new Set();
  for (const raw of String(text ?? "").split(/\n+/u)) {
    const line = raw.trim().replace(/^\d+/u, "").trim();
    if (line.length < 6 || line.length > 64) continue;
    if (/^[A-Z][A-Za-z&'’ -]{3,50}\b(?:Grant|Grant Program|Fund)$/u.test(line)) names.add(line.toLowerCase());
  }
  return names.size;
}

/** One page that lists several distinct grant forms (not one form with tracks). */
function listsSeparateForms(text) {
  const names = new Set();
  for (const match of String(text ?? "").matchAll(/\b([A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+){0,3})\s+(?:Grant|Program)\s+Application\b/gu)) {
    names.add(match[1].toLowerCase());
  }
  return names.size >= 2;
}

/**
 * Build a `site_grants` row from live page text for a held entry.
 * Identity (id, state, source, title, funder) comes from the held entry so an
 * admitted row replaces the same id the crawler will look for next time.
 */
export function buildReviewRow({ entry, text, now = new Date() }) {
  const nowIso = now.toISOString();
  const day = nowIso.slice(0, 10);
  const title = String(entry.title ?? "").trim().slice(0, 160);
  const url = String(entry.url ?? "").trim();
  const state = String(entry.state ?? "").trim().toUpperCase();
  const host = hostOf(url);
  const quote = eligibilityQuoteFromText(text) ?? "";
  const quoteOk = Boolean(quote) && quoteSupportsBusiness(quote);
  const deadline = deadlineFromPage(text, nowIso);
  const rolling = !deadline && (rollingFromText(text) || isRolling(String(text).split(/\n+/u)));
  const caps = upToCaps(text);
  const multiTrack = MULTI_TRACK.test(text) || distinctTracks(text) >= 2;
  let amount = amountFromPage(text);
  if (multiTrack && caps.length > 1) amount = { min: 0, max: 0 };
  const exclusion = businessExclusion(`${title}. ${quote}`);
  const nonBusiness = quoteOk ? null : eligibilityExcludesBusiness(text);
  const separateForms = listsSeparateForms(text);
  const hubPage =
    HUB_PAGE_SIGNAL.test(text) ||
    separateForms ||
    distinctGrantHeadings(text) >= 2 ||
    (/incentives[-_]tools/iu.test(url) && !quoteOk);

  const actionable = Boolean(quoteOk) && Boolean(deadline || rolling) && !multiTrack && !hubPage && state !== "";
  const directoryOnly = !actionable;
  const leadReasons = [];
  if (hubPage) leadReasons.push("the page lists several separate grant programs; confirm which one fits");
  else if (multiTrack) leadReasons.push("the page describes several grant tracks; confirm which one fits");
  if (quoteOk && !deadline && !rolling) leadReasons.push("no closing window is printed on the funder page");
  if (!(amount.max > 0)) leadReasons.push("no single award amount is printed on the funder page");
  const leadReason = directoryOnly && leadReasons.length > 0 ? leadReasons.join("; ") : null;

  const facts = [
    deadline
      ? `closes ${deadline}`
      : rolling
        ? "rolling applications"
        : "no closing date printed on the page",
    amount.max > 0
      ? amount.min > 0
        ? `awards of ${money(amount.min)} to ${money(amount.max)}`
        : `awards up to ${money(amount.max)}`
      : "no single award amount printed on the page",
  ].join("; ");
  const description = (quote || text.split(/(?<=[.!?])\s+/u).find((line) => line.length > 60) || title)
    .replace(/\s+/gu, " ")
    .slice(0, 300);
  const summary = [
    `Live page checked ${day}:`,
    description,
    `deadline and amount read from the funder's page on ${day} — ${facts}.`,
    state ? `This program serves ${state}.` : "",
    leadReason ? `Listed as a lead only: ${leadReason}.` : "",
    "Confirm the current cycle and eligibility on the funder's page before applying.",
  ]
    .filter(Boolean)
    .join(" ");

  const scope = state
    ? { level: "state_specific", allowedStates: [state] }
    : { level: "national", allowedStates: [] };
  return {
    id: String(entry.id),
    pool_tier: "state_territory",
    grant_tier: "State",
    title,
    funder_name: String(entry.funder ?? host ?? "Funder").slice(0, 160),
    funder: String(entry.funder ?? host ?? "Funder").slice(0, 160),
    funder_type: /\.(?:gov|us)$/u.test(host) ? "government" : "nonprofit",
    award_floor: amount.min,
    award_ceiling: amount.max,
    amount_min: amount.min,
    amount_max: amount.max,
    min_months_in_business: null,
    eligible_states: state ? [state] : [],
    states: state ? [state] : [],
    application_time_minutes: null,
    deadline: deadline ?? (rolling ? "Rolling" : "Check Current Cycle"),
    open_date: null,
    close_date: deadline,
    is_rolling: rolling,
    cost_sharing_required: false,
    cost_sharing_percentage: null,
    eligible_entity_types: quoteOk ? ["for_profit", "small_business"] : ["for_profit"],
    demographic_set_asides: [],
    demographic_tags: [],
    requires_strict_demographic: false,
    required_documents: extractRequiredDocuments(text),
    stage_tags: ["0_plus", "all_stages"],
    geographic_restriction: state ? "state" : null,
    geographic_scope: {
      ...scope,
      admission: {
        eligibilityQuote: quote,
        checkedAt: nowIso,
        ...(leadReason ? { leadReason } : {}),
      },
    },
    application_method: "online_portal",
    direct_apply_url: url,
    official_application_url: url,
    portal_url: url,
    source_solicitation_url: url,
    is_free_to_apply: true,
    directory_only: directoryOnly,
    status: directoryOnly ? "unknown" : "open",
    summary_text: summary,
    prerequisites: [
      leadReason ? `Lead only: ${leadReason}` : "Confirm the current cycle on the funder's page",
      deadline
        ? `Page printed ${deadline}; confirm it is still open`
        : rolling
          ? "Page offers rolling applications; confirm the current cycle"
          : "No closing date was printed; confirm the current cycle",
      amount.max > 0
        ? "Award size was read from the page; confirm the current round's amount"
        : "Award size was not printed as one figure on the page",
    ],
    source_system: String(entry.source ?? "state_scout"),
    source_external_id: `${entry.source ?? "state_scout"}:${url}`,
    last_synced_at: nowIso,
    updated_at: nowIso,
    // Used only to report why a row stays a lead; not a database column set.
    ...(leadReason && quoteOk ? { reviewNote: "lead" } : {}),
  };
}

/**
 * Resolve one held entry from the live page text (or absence of a page).
 * Returns { entry, action: "admit" | "reject" | "hold", category, reason, row? }.
 */
export function classifyHeldPage({ entry, text, html = "", now = new Date() }) {
  const nowIso = now.toISOString();
  const url = String(entry.url ?? "");
  const title = String(entry.title ?? "");
  const host = hostOf(url);
  const body = String(text ?? "").trim();
  const storedReject = storedRejectReason(entry);

  // URL and title alone can settle a row: no page read is needed for an
  // aggregator, a press release, an index page or a PDF form.
  if (AGGREGATOR_HOST.test(host)) {
    return { entry, action: "reject", category: "aggregator", reason: "aggregator or directory page, not the funder" };
  }
  if (isArticleUrl(url) || PRESS_PATH.test(url)) {
    return { entry, action: "reject", category: "article", reason: "news article, not a program page" };
  }
  if (
    /\b(?:press release|news release|for immediate release|receives?\b[^.]{0,60}\b(?:funding|grant|award)|announces?\b[^.]{0,60}\b(?:grant|funding|applications)|enters?\b[^.]{0,20}\bcycle|still time to apply|deadline extended|announcing)\b/iu.test(
      title,
    )
  ) {
    return { entry, action: "reject", category: "article", reason: "news announcement, not the program's rules page" };
  }
  if (GENERIC_PAGE_TITLE.test(title.trim())) {
    return {
      entry,
      action: "reject",
      category: "hub",
      reason: "generic grants page title; the page is an index or form, not one named program",
    };
  }
  if (FORM_TITLE.test(title.trim()) || FORM_PATH.test(url)) {
    return {
      entry,
      action: "reject",
      category: "process-page",
      reason: "application form or steps page, not the program's rules page",
    };
  }
  if (/\bshovel[- ]ready\b/iu.test(title)) {
    return { entry, action: "reject", category: "non-grant", reason: "site certification program, not a grant" };
  }
  if (INCENTIVES_HUB_TITLE.test(title.trim())) {
    return { entry, action: "reject", category: "hub", reason: "incentives hub listing several separate programs, not one grant" };
  }
  if (/\.pdf(?:$|[?#])/iu.test(url)) {
    return { entry, action: "reject", category: "form", reason: "PDF form or notice, not the program's rules page" };
  }

  if (body.length < 250) {
    if (storedReject) {
      return { entry, action: "reject", category: "stored-reject", reason: storedReject };
    }
    return {
      entry,
      action: "hold",
      category: "unreadable",
      reason: "the funder page could not be read on this check; keep for the next review",
    };
  }

  if (isJunkProgramPage(url, title)) {
    return { entry, action: "reject", category: "junk", reason: "article, form or help page, not a grant program" };
  }
  const closed = closedReasonFromText(body);
  if (closed) {
    return { entry, action: "reject", category: "closed", reason: `page says applications are closed: "${closed}"` };
  }
  const past = pastDeadlineFromPage(body, nowIso);
  if (past) {
    return { entry, action: "reject", category: "deadline-passed", reason: `closing date has passed (${past})` };
  }
  if (isRepayableGrant({ id: entry.id, title })) {
    return { entry, action: "reject", category: "repayable", reason: "the program is a loan, equity or repayable deal, not a grant" };
  }
  const applicantOnly = APPLICANT_ONLY.exec(body);
  if (applicantOnly) {
    return {
      entry,
      action: "reject",
      category: "excluded-applicant",
      reason: `who may apply excludes a for-profit business: "${applicantOnly[0].replace(/\s+/gu, " ").slice(0, 70)}"`,
    };
  }
  const firstChunk = body.slice(0, 1200);
  const eligibilityStart = body.search(/\b(?:who may apply|eligible applicants?|eligibility)\b/iu);
  const eligibilityChunk =
    eligibilityStart >= 0 ? body.slice(eligibilityStart, eligibilityStart + 700) : "";
  const quote = eligibilityQuoteFromText(body) ?? "";
  const quoteOk = Boolean(quote) && quoteSupportsBusiness(quote);
  const hubSignals = HUB_PAGE_SIGNAL.test(body) || listsSeparateForms(body) || distinctGrantHeadings(body) >= 2;
  // A grant page can link to a separate loan program in its menu (MN PROMISE
  // links the DEED loan program). Only call the page repayable when the grant
  // sentence itself is missing or reads like lending.
  // Lending mechanics count against the row only near the program description
  // or eligibility block; a "line of credit" tip in a footer is not the program.
  const leadText = `${quote} ${eligibilityChunk} ${firstChunk} ${body.slice(0, 1600)}`;
  const repayableRead = quoteOk
    ? !isNonDilutiveText(quote) || STRONG_LOAN_PAGE.test(leadText)
    : REPAYABLE_PAGE_SIGNAL.test(body) || !isNonDilutiveText(`${firstChunk} ${eligibilityChunk}`);
  if (repayableRead) {
    return {
      entry,
      action: "reject",
      category: "repayable",
      reason: quoteOk
        ? "eligibility wording describes a loan, equity or royalty deal, not a grant"
        : "page describes loans, equity or royalties, not a grant",
    };
  }
  if (hubSignals && LOAN_OR_TAX_HUB.test(body)) {
    return {
      entry,
      action: "reject",
      category: "hub",
      reason: "incentives hub that lists loans or tax credits, not one grant program",
    };
  }
  const exclusion = businessExclusion(`${title}. ${quote}`);
  if (exclusion) {
    return { entry, action: "reject", category: "excluded-applicant", reason: `who may apply excludes a for-profit business: "${exclusion}"` };
  }
  if (!quoteOk) {
    const nonBusiness = namedApplicantsExcludeBusiness(body) ?? eligibilityExcludesBusiness(body);
    if (nonBusiness) {
      return {
        entry,
        action: "reject",
        category: "not-a-business-program",
        reason: `eligible applicants are not for-profit businesses (${nonBusiness})`,
      };
    }
    const hub = hubSignals || /incentives[-_]tools/iu.test(url);
    if (hub) {
      return {
        entry,
        action: "reject",
        category: "hub",
        reason: "page lists several separate programs and quotes no business eligibility for one grant",
      };
    }
    if (EDUCATOR_ONLY.test(title) || EDUCATOR_ONLY.test(firstChunk)) {
      return {
        entry,
        action: "reject",
        category: "not-a-business-program",
        reason: "school, student or educator program; no business eligibility is quoted",
      };
    }
    if (DISCRETIONARY.test(firstChunk) || DISCRETIONARY.test(body)) {
      return {
        entry,
        action: "reject",
        category: "discretionary",
        reason: "discretionary incentive awarded at the state's choice; no open application to draft",
      };
    }
    if (/\b(?:BEAD|Broadband Equity, Access, and Deployment)\b/iu.test(title) || /\bbroadband infrastructure projects?\b/iu.test(body)) {
      return {
        entry,
        action: "reject",
        category: "not-a-business-program",
        reason: "broadband infrastructure program run through providers and local governments, not a small business grant",
      };
    }
    if (/\btax credits?\b/iu.test(body)) {
      return { entry, action: "reject", category: "non-grant", reason: "page offers tax credits, not a grant" };
    }
    if (!FUNDING_WORD.test(body)) {
      return { entry, action: "reject", category: "non-grant", reason: "page does not describe funding or a grant" };
    }
    if (RFP_PAGE.test(body)) {
      return {
        entry,
        action: "reject",
        category: "not-a-business-program",
        reason: "request for proposals page quotes no business eligibility; the rules sit in linked documents",
      };
    }
    if (storedReject) {
      return {
        entry,
        action: "reject",
        category: "stored-reject",
        reason: `${storedReject} (live page quotes no business eligibility)`,
      };
    }
  }

  const row = buildReviewRow({ entry, text: body, now });
  const gate = gateGrantRow(row, { now });
  if (gate.admitted) {
    const lead = row.directory_only === true;
    return {
      entry,
      action: "admit",
      category: lead ? "directory-lead" : "actionable",
      reason: lead
        ? row.geographic_scope?.admission?.leadReason ?? "lead only"
        : row.is_rolling
          ? "rolling applications"
          : `closes ${row.close_date}`,
      row,
    };
  }
  if (gate.verdict === "reject") {
    return {
      entry,
      action: "reject",
      category: "gate-reject",
      reason: gate.reasons.join("; "),
    };
  }
  // A lead whose only gap is the window is already handled by buildReviewRow;
  // any other hold needs another look on the next review.
  return {
    entry,
    action: "hold",
    category: "unproven",
    reason: gate.reasons.join("; "),
  };
}

/** A compact report row for one resolved entry. */
export function reviewReportEntry(result) {
  const { entry, action, category, reason, row } = result;
  return {
    id: entry.id,
    title: entry.title,
    url: entry.url,
    state: entry.state ?? null,
    source: entry.source ?? null,
    action,
    category,
    reason,
    ...(row
      ? {
          directoryOnly: row.directory_only === true,
          isRolling: row.is_rolling === true,
          closeDate: row.close_date ?? null,
          awardCeiling: row.award_ceiling ?? 0,
          leadReason: row.geographic_scope?.admission?.leadReason ?? null,
        }
      : {}),
  };
}

