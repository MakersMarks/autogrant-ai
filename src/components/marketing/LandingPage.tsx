import { useMemo, useState } from "react";
import { trackLovableEvent } from "@/lib/lovable-error-reporting";
import { trackEvent } from "@/lib/analytics/tracker";
import { ArrowRight, Check, FileText, Search, Send } from "lucide-react";
import { EinHelpButton } from "@/components/EinHelpButton";
import { MarketingFooter, MarketingHeader } from "@/components/marketing/MarketingChrome";
import { PublicGrantsPreview } from "@/components/marketing/PublicGrantsPreview";
import { CursorRing, RollingLabel } from "@/components/marketing/interactions";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { JsonLd } from "@/components/marketing/JsonLd";
import { landingGraph } from "@/lib/seo";
import { snapshotDirectoryRows } from "@/lib/grants/public-directory-snapshot";
import { isConfirmedOpenOpportunity } from "@/lib/grants/opportunity-status";
import type { PreviewProgram } from "@/lib/grants/preview-ranking";
import {
  businessFor,
  OTHER_BUSINESS_KEY,
  sortedBusinessOptions,
  tradeFits,
} from "@/lib/grants/preview-fit";

/**
 * The five trades most new US businesses pick. They drive the live preview
 * card; every other trade stays one click away in the picker beside them.
 */
const HOME_TRADES = ["bakery", "retail", "construction", "tech", "salon"] as const;
type HomeTrade = (typeof HOME_TRADES)[number];

const HOME_TRADE_LABELS: Record<HomeTrade, string> = {
  bakery: "Bakery",
  retail: "Retail",
  construction: "Construction",
  tech: "Tech",
  salon: "Salon",
};

/**
 * One real checked directory program per quick trade. If a record is removed
 * from the directory, the card falls back to another real open program that
 * matches the trade.
 */
const PREVIEW_PROGRAM_IDS: Record<HomeTrade, string> = {
  bakery: "skys-the-limit-friends-family-fund",
  retail: "shophand-small-business-boost-grant",
  construction: "mn-job-creation-fund",
  tech: "nsf-sbir-phase-1",
  salon: "ia-main-street-open-4-business",
};

const homeTradeKeys = new Set<string>(HOME_TRADES);
const ALL_TRADE_OPTIONS = sortedBusinessOptions().filter((type) => type.key !== "any");
const OTHER_TRADE_OPTIONS = ALL_TRADE_OPTIONS.filter((type) => !homeTradeKeys.has(type.key));

const USD_FORMAT = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

type PreviewCheck = { label: string; value: string };

type HeroPreviewMatch = {
  tradeKey: HomeTrade;
  tradeLabel: string;
  shortLabel: string;
  title: string;
  funder: string;
  amountLabel: string;
  scope: string;
  checked: string | null;
  eligibility: string;
  checklist: PreviewCheck[];
};

function scopeLabel(row: PreviewProgram): string {
  const region = row.region;
  if (region?.scope === "nationwide") return "Nationwide";
  if (region?.scope === "state") return `${region.states.join(", ")} only`;
  if (region?.scope === "states") {
    const shown = region.states.slice(0, 2).join(", ");
    const extra = region.states.length > 2 ? ` +${region.states.length - 2}` : "";
    return `${shown}${extra} only`;
  }
  const states = row.states ?? [];
  return states.length > 0 ? `${states.slice(0, 2).join(", ")} only` : "Scope not stated";
}

function checkedLabel(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  return `Checked ${date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  })}`;
}

function checklistFor(row: PreviewProgram): PreviewCheck[] {
  const items: PreviewCheck[] = [];
  const documents = row.documents ?? [];
  if (documents.length > 0) {
    const extra = documents.length > 1 ? ` +${documents.length - 1} more` : "";
    items.push({ label: "Uploads", value: `${documents[0]}${extra}` });
  }
  if (row.minMonthsInBusiness && row.minMonthsInBusiness > 0) {
    items.push({ label: "Time in business", value: `${row.minMonthsInBusiness}+ months` });
  }
  if (row.match_required === true) {
    items.push({ label: "Match funds", value: "Required" });
  } else if (row.match_required === false) {
    items.push({ label: "Match funds", value: "Not required" });
  }
  const ein = row.ein_status;
  items.push({
    label: "EIN",
    value:
      ein === "required"
        ? "Required"
        : ein === "not_required"
          ? "Not required"
          : "Check the notice",
  });
  if (documents.length === 0) {
    items.push({ label: "Uploads", value: "None listed" });
  }
  return items.slice(0, 3);
}

function buildPreviewMatches(): Partial<Record<HomeTrade, HeroPreviewMatch[]>> {
  // Read the prebuilt snapshot instead of running the curated directory rules
  // during server render: the old builder took about 100 ms of Worker CPU.
  const rows = snapshotDirectoryRows().filter(
    (item) => item.origin === "curated" && isConfirmedOpenOpportunity(item),
  );
  const matches: Partial<Record<HomeTrade, HeroPreviewMatch[]>> = {};
  for (const key of HOME_TRADES) {
    const business = businessFor(key);
    const eligible = rows.filter((item) => tradeFits(item, business) && (item.amount_max ?? 0) > 0);
    const preferred = rows.find(
      (item) =>
        item.id === PREVIEW_PROGRAM_IDS[key] &&
        tradeFits(item, business) &&
        (item.amount_max ?? 0) > 0,
    );
    const pool = preferred
      ? [preferred, ...eligible.filter((item) => item.id !== preferred.id)]
      : eligible;
    const seen = new Set<string>();
    const picks = pool
      .filter((item) => {
        if (seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
      })
      .slice(0, 3);
    if (picks.length === 0) continue;
    matches[key] = picks.map((row) => ({
      tradeKey: key,
      tradeLabel: business.label,
      shortLabel: HOME_TRADE_LABELS[key],
      title: row.title,
      funder: row.funder_name ?? row.funder ?? "Funder not stated",
      amountLabel: row.amount_max != null ? USD_FORMAT.format(row.amount_max) : "Not stated",
      scope: scopeLabel(row),
      checked: checkedLabel(row.checked_on),
      eligibility: row.eligibility_line ?? "Eligibility is not stated on this notice.",
      checklist: checklistFor(row),
    }));
  }
  return matches;
}

const steps = [
  {
    icon: Search,
    title: "Discover",
    body: "Search live federal grants and checked state, local, corporate and foundation programs. Results filter by your trade and your state.",
    detail: "Federal and state programs",
  },
  {
    icon: FileText,
    title: "Draft",
    body: "Draft sections from one saved profile and your Vault. Each section uses your own proof and the funder's scoring rules. You can reuse it next time.",
    detail: "Reusable answers, not rewrites",
  },
  {
    icon: Send,
    title: "Submit",
    body: "Follow each form, letter and sign-up the notice asks for. Each step gets a date. Then file on the funder's portal and save the receipt.",
    detail: "You control the submission",
  },
];

const accordionItem = "border-[#0A2E23]/12";
const accordionTrigger =
  "py-5 text-left text-base font-medium text-[#0A2E23] hover:no-underline [&>svg]:text-[#8A6A12]";
const accordionBody = "pb-5 text-sm leading-relaxed text-slate-600";

export function LandingPage({
  onExplore,
}: {
  /** Opens the public grant preview. The quiz is the guest path, not a sign-in. */
  onExplore?: (() => void) | undefined;
}) {
  // `/landing` renders this page on its own, so it needs its own copy of the
  // same preview. The root gate passes `onExplore` and already owns the modal.
  const [showPreview, setShowPreview] = useState(false);
  const [tradePickerOpen, setTradePickerOpen] = useState(false);
  const [tradeQuery, setTradeQuery] = useState("");
  const [selectedTrade, setSelectedTrade] = useState<HomeTrade>("bakery");
  const [hoppingTrade, setHoppingTrade] = useState<HomeTrade | null>(null);
  const previewMatches = useMemo(buildPreviewMatches, []);
  const activeMatches = previewMatches[selectedTrade] ?? [];
  const activeMatch = activeMatches[0];
  const moreMatches = activeMatches.slice(1);
  const explore = onExplore ?? (() => setShowPreview(true));
  const tradeOptions = [
    ...ALL_TRADE_OPTIONS,
    { key: OTHER_BUSINESS_KEY, label: "Other — type your business" },
  ];
  const query = tradeQuery.trim().toLowerCase();
  const filteredTrades = tradeOptions.filter((type) => type.label.toLowerCase().includes(query));
  const previewQuizHref = activeMatch
    ? `/discover-profile?trade=${activeMatch.tradeKey}`
    : "/discover-profile";

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F7F5EF] pb-[calc(4.75rem+env(safe-area-inset-bottom))] text-[#0A2E23] md:pb-0">
      <JsonLd data={landingGraph()} />
      <MarketingHeader />

      <main id="main-content">
        <section className="border-b border-[#0A2E23]/10 bg-[#F7F5EF]">
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-12 px-4 py-12 sm:px-6 sm:py-16 lg:grid-cols-[1.02fr_0.98fr] lg:items-center lg:py-20">
            <div className="ag-hero-rise">
              <h1 className="text-balance font-headline text-4xl font-bold leading-[1.03] tracking-[-0.025em] text-[#0A2E23] sm:text-6xl">
                Grant money for your business.
              </h1>
              <div className="mt-6 h-1 w-14 rounded-full bg-[#C59B27]" aria-hidden />
              <p className="mt-5 max-w-md text-base leading-relaxed text-slate-700 sm:text-lg">
                Microgrants up to{" "}
                <span className="font-semibold tabular-nums text-[#0A2E23]">$25,000</span> and state
                grants up to{" "}
                <span className="font-semibold tabular-nums text-[#0A2E23]">$1,000,000</span>. Find
                your fit in under 2 minutes.
              </p>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-slate-600">
                You keep full ownership of your business.
              </p>
              {/* The quiz is the one main action. Browsing the directory stays a
                quiet second path, and neither opens the sign-in dialog. */}
              <div className="mt-7 flex flex-col items-stretch gap-4 sm:flex-row sm:items-center sm:gap-6">
                <a
                  href="/discover-profile"
                  aria-label="Take the 2-min quiz"
                  onClick={() =>
                    trackEvent("get_started_click", { properties: { placement: "hero" } })
                  }
                  className="ag-roll-trigger inline-flex min-h-[48px] items-center justify-center rounded-lg bg-[#0A2E23] px-6 py-3 text-sm font-bold text-white shadow-[0_12px_28px_-16px_rgba(10,46,35,0.7)] transition hover:bg-[#124435]"
                >
                  <RollingLabel text="Take the 2-min quiz" />
                </a>
                <button
                  type="button"
                  onClick={() => {
                    trackLovableEvent("grant_directory_opened", { source: "landing" });
                    explore();
                  }}
                  className="ag-pen-link inline-flex min-h-[48px] items-center justify-center text-sm font-semibold text-[#0A2E23] underline decoration-[#C59B27]/45 decoration-2 underline-offset-4"
                >
                  <span className="relative inline-block">
                    Browse grants first
                    <svg
                      className="ag-pen-ink"
                      viewBox="0 0 120 8"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      <path d="M2 5.5 C 22 2.5, 42 7.5, 64 4.5 S 102 2.5, 118 5" pathLength={1} />
                    </svg>
                  </span>
                </button>
              </div>
              <div className="mt-7 flex items-center gap-3 border-t border-[#0A2E23]/10 pt-5">
                <img
                  src="/images/landing-team-640.webp"
                  alt="Small business owner reading a grant letter"
                  width={40}
                  height={40}
                  loading="lazy"
                  decoding="async"
                  className="h-10 w-10 shrink-0 rounded-full object-cover ring-1 ring-[#C59B27]/50"
                />
                <p className="max-w-xs text-xs leading-relaxed text-slate-600">
                  No account is needed to browse or take the quiz. Log in only to save your
                  workspace.
                </p>
              </div>
            </div>

            <div className="ag-hero-rise ag-hero-rise-delay">
              <CursorRing>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <p className="text-xs font-medium text-slate-600">Pick a trade to preview</p>
                  <label className="hidden sm:inline-flex">
                    <span className="sr-only">Pick another trade</span>
                    <select
                      aria-label="Pick another trade"
                      defaultValue=""
                      onChange={(event) => {
                        const key = event.target.value;
                        if (key) window.location.assign(`/discover-profile?trade=${key}`);
                      }}
                      className="min-h-9 rounded-full border border-[#0A2E23]/15 bg-white px-3 py-1 text-xs font-semibold text-[#0A2E23] focus:border-[#C59B27]"
                    >
                      <option value="">More trades</option>
                      {OTHER_TRADE_OPTIONS.map((type) => (
                        <option key={type.key} value={type.key}>
                          {type.label}
                        </option>
                      ))}
                      <option value={OTHER_BUSINESS_KEY}>Other — type your business</option>
                    </select>
                  </label>
                </div>
                <div className="mb-4 flex flex-wrap items-center gap-2">
                  {HOME_TRADES.map((key) => {
                    const active = selectedTrade === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setSelectedTrade(key);
                          setHoppingTrade(key);
                        }}
                        className={`inline-flex min-h-11 items-center rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                          active
                            ? "border-[#0A2E23] bg-[#0A2E23] text-white"
                            : "border-[#0A2E23]/15 bg-white text-[#0A2E23] hover:border-[#C59B27]/70"
                        }${active && hoppingTrade === key ? " ag-trade-pill" : ""}`}
                      >
                        {HOME_TRADE_LABELS[key]}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setTradePickerOpen(true)}
                    className="inline-flex min-h-11 w-full items-center justify-center rounded-full border border-[#0A2E23]/15 bg-white px-4 py-2 text-xs font-semibold text-[#0A2E23] transition hover:border-[#C59B27]/70 sm:hidden"
                  >
                    Browse all 22 trades
                  </button>
                </div>

                <div className="ag-trace ag-lift-tilt overflow-hidden rounded-2xl border border-[#0A2E23]/12 bg-white shadow-[0_28px_60px_-38px_rgba(10,46,35,0.5)]">
                  <span className="ag-trace-line ag-trace-top" aria-hidden />
                  <span className="ag-trace-line ag-trace-right" aria-hidden />
                  <span className="ag-trace-line ag-trace-bottom" aria-hidden />
                  <span className="ag-trace-line ag-trace-left" aria-hidden />
                  <div className="flex items-center justify-between gap-3 bg-[#0A2E23] px-5 py-3 text-white sm:px-6">
                    <p className="text-xs font-medium text-white/85">Grant match preview</p>
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#E8CD7C]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#C59B27]" aria-hidden />
                      {activeMatch?.shortLabel ?? "Your trade"}
                    </span>
                  </div>

                  {activeMatch ? (
                    <div className="px-5 py-5 sm:px-6 sm:py-6">
                      <p className="text-xs text-slate-600">
                        Checked directory pick for {activeMatch.tradeLabel}
                      </p>
                      <h2 className="mt-1.5 font-headline text-xl font-semibold leading-snug tracking-[-0.01em] text-[#0A2E23] sm:text-2xl">
                        {activeMatch.title}
                      </h2>
                      <p className="mt-1 text-xs text-slate-600">{activeMatch.funder}</p>
                      <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-slate-600 sm:text-sm">
                        {activeMatch.eligibility}
                      </p>

                      <div className="mt-5 flex flex-wrap items-end justify-between gap-3 border-y border-[#0A2E23]/10 py-4">
                        <div>
                          <p className="text-[11px] font-medium text-slate-600">Award up to</p>
                          <p className="mt-1 font-headline text-3xl font-semibold leading-none tracking-[-0.01em] tabular-nums text-[#0A2E23] sm:text-4xl">
                            {activeMatch.amountLabel}
                          </p>
                        </div>
                        <span className="inline-flex items-center rounded-full border border-[#C59B27]/50 bg-[#C59B27]/10 px-2.5 py-1 text-[11px] font-semibold text-[#7A5B0E]">
                          {activeMatch.scope}
                        </span>
                      </div>

                      {activeMatch.checked && (
                        <p className="mt-3 text-[11px] text-slate-600">{activeMatch.checked}</p>
                      )}

                      <div className="mt-4">
                        <p className="text-xs font-semibold text-[#0A2E23]">What you need</p>
                        <ul className="mt-2.5 space-y-2">
                          {activeMatch.checklist.map((item) => (
                            <li
                              key={item.label}
                              className="flex items-start gap-2 text-xs leading-relaxed"
                            >
                              <Check
                                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#8A6A12]"
                                aria-hidden
                              />
                              <span>
                                <span className="text-slate-600">{item.label}: </span>
                                <span className="font-medium text-[#0A2E23]">{item.value}</span>
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      {moreMatches.length > 0 && (
                        <div className="mt-4 border-t border-[#0A2E23]/10 pt-4">
                          <p className="text-xs font-semibold text-[#0A2E23]">
                            More checked picks for {activeMatch.tradeLabel}
                          </p>
                          <ul className="mt-2.5 space-y-2">
                            {moreMatches.map((match) => (
                              <li
                                key={match.title}
                                className="flex items-start justify-between gap-3 rounded-lg border border-[#0A2E23]/10 bg-[#F7F5EF]/70 px-3 py-2"
                              >
                                <span className="min-w-0">
                                  <span className="block truncate text-xs font-semibold text-[#0A2E23]">
                                    {match.title}
                                  </span>
                                  <span className="block truncate text-[11px] text-slate-600">
                                    {match.funder} · {match.scope}
                                  </span>
                                </span>
                                <span className="shrink-0 text-xs font-semibold tabular-nums text-[#0A2E23]">
                                  {match.amountLabel}
                                </span>
                              </li>
                            ))}
                          </ul>
                          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                            The quiz checks your state, stage and entity type against every pick.
                          </p>
                        </div>
                      )}

                      <a
                        href={previewQuizHref}
                        onClick={() =>
                          trackEvent("get_started_click", {
                            properties: { placement: "hero_preview", trade: activeMatch.tradeKey },
                          })
                        }
                        className="ag-arrow-trigger mt-5 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-[#0A2E23] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#124435]"
                      >
                        Take the quiz for {activeMatch.shortLabel}
                        <span className="ag-arrow" aria-hidden="true">
                          <ArrowRight />
                          <ArrowRight />
                        </span>
                      </a>
                      <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
                        Top checked picks for this trade. The quiz shows your full match list.
                      </p>
                    </div>
                  ) : (
                    <div className="px-5 py-5 sm:px-6 sm:py-6">
                      <h2 className="font-headline text-xl font-semibold leading-snug tracking-[-0.01em] text-[#0A2E23]">
                        Grant match preview
                      </h2>
                      <p className="mt-2 text-xs leading-relaxed text-slate-600">
                        No checked grant is loaded right now. Take the quiz to see real matches.
                      </p>
                      <a
                        href={previewQuizHref}
                        onClick={() =>
                          trackEvent("get_started_click", {
                            properties: { placement: "hero_preview" },
                          })
                        }
                        className="ag-arrow-trigger mt-4 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-[#0A2E23] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#124435]"
                      >
                        Take the quiz
                        <span className="ag-arrow" aria-hidden="true">
                          <ArrowRight />
                          <ArrowRight />
                        </span>
                      </a>
                    </div>
                  )}
                </div>
              </CursorRing>
            </div>
          </div>
        </section>

        <section
          id="how"
          className="scroll-mt-20 border-b border-[#0A2E23]/10 bg-white py-14 sm:py-20"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2 className="max-w-2xl text-balance font-headline text-3xl font-semibold leading-tight tracking-[-0.015em] text-[#0A2E23] sm:text-4xl">
              One workspace, from your first search to a ready package.
            </h2>
            <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-600">
              Keep your profile, drafts, budgets and deadlines in one place. Write it once, then use
              it again on your next application.
            </p>
            <div className="mt-10 grid gap-8 md:grid-cols-3 md:gap-10">
              {steps.map(({ icon: Icon, title, body, detail }, index) => (
                <div key={title} className="border-t-2 border-[#0A2E23] pt-5">
                  <div className="flex items-center justify-between">
                    <Icon className="h-5 w-5 text-[#0A2E23]" aria-hidden />
                    <span className="font-headline text-xl font-semibold tabular-nums text-[#8A6A12]">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                  </div>
                  <h3 className="mt-5 font-headline text-xl font-semibold tracking-[-0.01em] text-[#0A2E23]">
                    {title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">{body}</p>
                  <p className="mt-4 text-xs font-semibold text-[#0A2E23]">{detail}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section
          id="quiz"
          className="border-y border-[#C59B27]/50 bg-[#0A2E23] py-12 text-white sm:py-16"
        >
          <div className="mx-auto flex max-w-6xl flex-col gap-7 px-4 sm:flex-row sm:items-end sm:justify-between sm:px-6">
            <div>
              <h2 className="max-w-2xl text-balance font-headline text-3xl font-semibold leading-tight tracking-[-0.015em] sm:text-4xl">
                See which grants you qualify for.
              </h2>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-white/75">
                Answer a few questions about your business. You get a real count of checked programs
                that fit you. The same picks open in the directory.
              </p>
            </div>
            <a
              href="/discover-profile"
              className="ag-arrow-trigger inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg bg-[#F7F5EF] px-6 py-3 text-sm font-bold text-[#0A2E23] transition hover:bg-white"
            >
              Take the quiz
              <span className="ag-arrow" aria-hidden="true">
                <ArrowRight />
                <ArrowRight />
              </span>
            </a>
          </div>
        </section>

        <section id="faq" className="bg-[#F7F5EF] py-14 sm:py-20">
          <div className="mx-auto max-w-3xl px-4 sm:px-6">
            <h2 className="text-balance font-headline text-3xl font-semibold leading-tight tracking-[-0.015em] text-[#0A2E23] sm:text-4xl">
              What to know before you start.
            </h2>
            <Accordion type="single" collapsible className="mt-8 border-t border-[#0A2E23]/15">
              <AccordionItem value="repay" className={accordionItem}>
                <AccordionTrigger indicator="plus" className={accordionTrigger}>
                  Do I have to repay the money?
                </AccordionTrigger>
                <AccordionContent className={accordionBody}>
                  No, if you follow the grant rules. We list grants and prizes only. You do not
                  repay them, and you keep full ownership. We leave out loans and any deal that
                  takes part of your business or a share of your sales. Check each funder&apos;s
                  terms before you apply.
                </AccordionContent>
              </AccordionItem>
              <AccordionItem value="submit" className={accordionItem}>
                <AccordionTrigger indicator="plus" className={accordionTrigger}>
                  Does AutoGrant send my application in?
                </AccordionTrigger>
                <AccordionContent className={accordionBody}>
                  No. AutoGrant prepares the draft, budget and checklist. You submit on the
                  funder&apos;s official portal and keep the receipt.
                </AccordionContent>
              </AccordionItem>
              <AccordionItem value="facts" className={accordionItem}>
                <AccordionTrigger indicator="plus" className={accordionTrigger}>
                  Where do the grant facts come from?
                </AccordionTrigger>
                <AccordionContent className={accordionBody}>
                  Federal listings come from Grants.gov. State, local, corporate and foundation
                  programs come from the funder&apos;s own page. We show an amount, who may apply
                  and a time window only when the funder states it. Confirm every detail on the
                  funder&apos;s page.
                </AccordionContent>
              </AccordionItem>
              <AccordionItem value="account" className={accordionItem}>
                <AccordionTrigger indicator="plus" className={accordionTrigger}>
                  Do I need an account?
                </AccordionTrigger>
                <AccordionContent className={accordionBody}>
                  No, not for the directory or the match quiz. An account saves your profile, Vault
                  files, drafts and tracker.
                </AccordionContent>
              </AccordionItem>
              <AccordionItem value="vault" className={`${accordionItem} last:border-b-0`}>
                <AccordionTrigger indicator="plus" className={accordionTrigger}>
                  Who can see my Vault?
                </AccordionTrigger>
                <AccordionContent className={accordionBody}>
                  Only you. Vault files sit in private storage. AutoGrant sends a file to the AI
                  only when you attach it to a draft.
                </AccordionContent>
              </AccordionItem>
            </Accordion>

            <div className="mt-8 rounded-xl border border-[#0A2E23]/12 bg-white p-5">
              <p className="text-sm font-bold text-[#0A2E23]">
                No EIN yet? The IRS gives them out for free.
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                It is your business tax ID. You can get one free at IRS.gov.
              </p>
              <div className="mt-3">
                <EinHelpButton />
              </div>
            </div>
          </div>
        </section>
      </main>

      <MarketingFooter />

      <div
        className="fixed inset-x-0 bottom-0 z-40 border-t border-[#0A2E23]/15 bg-[#F7F5EF]/95 px-4 pt-3 backdrop-blur-md md:hidden"
        style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
      >
        <div className="mx-auto flex max-w-6xl items-center gap-3">
          <a
            href="/discover-profile"
            onClick={() =>
              trackEvent("get_started_click", { properties: { placement: "mobile_sticky" } })
            }
            className="inline-flex min-h-[48px] flex-1 items-center justify-center rounded-lg bg-[#0A2E23] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#124435]"
          >
            Take the 2-min quiz
          </a>
        </div>
      </div>

      <Dialog
        open={tradePickerOpen}
        onOpenChange={(open) => {
          setTradePickerOpen(open);
          if (!open) setTradeQuery("");
        }}
      >
        <DialogContent className="max-h-[85dvh] w-[calc(100%-2rem)] max-w-md gap-3 overflow-hidden rounded-xl border border-[#0A2E23]/15 bg-white p-4 shadow-xl">
          <DialogHeader className="pr-8 text-left">
            <DialogTitle className="font-headline text-xl font-semibold tracking-[-0.01em] text-[#0A2E23]">
              Browse all 22 trades
            </DialogTitle>
            <DialogDescription className="text-sm text-slate-600">
              Search by trade. Pick one to start the quiz.
            </DialogDescription>
          </DialogHeader>
          <label className="relative block">
            <span className="sr-only">Search trades</span>
            <input
              type="search"
              value={tradeQuery}
              onChange={(event) => setTradeQuery(event.target.value)}
              placeholder="Search trades"
              className="min-h-12 w-full rounded-lg border border-[#0A2E23]/15 bg-white px-3 pr-9 text-sm text-[#0A2E23] placeholder:text-slate-500 focus:border-[#C59B27]"
            />
            <Search
              className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
              aria-hidden
            />
          </label>
          <div className="max-h-[55dvh] space-y-1 overflow-y-auto pr-1">
            {filteredTrades.map((type) => (
              <button
                key={type.key}
                type="button"
                onClick={() => window.location.assign(`/discover-profile?trade=${type.key}`)}
                className="flex min-h-12 w-full items-center rounded-lg px-3 py-3 text-left text-sm font-medium text-[#0A2E23] transition hover:bg-[#F7F5EF]"
              >
                {type.label}
              </button>
            ))}
            {filteredTrades.length === 0 && (
              <p className="px-3 py-4 text-sm text-slate-600">No trades match your search.</p>
            )}
          </div>
        </DialogContent>
      </Dialog>
      {!onExplore && showPreview && (
        <PublicGrantsPreview
          onClose={() => setShowPreview(false)}
          onSignIn={() => {
            window.location.assign("/?signin=1");
          }}
        />
      )}
    </div>
  );
}
