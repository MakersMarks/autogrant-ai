import { useMemo, useState } from "react";
import { trackLovableEvent } from "@/lib/lovable-error-reporting";
import { trackEvent } from "@/lib/analytics/tracker";
import { ArrowRight, FileText, Search, Send } from "lucide-react";
import { EinHelpButton } from "@/components/EinHelpButton";
import { MarketingFooter, MarketingHeader } from "@/components/marketing/MarketingChrome";
import { PublicGrantsPreview } from "@/components/marketing/PublicGrantsPreview";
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
import { directoryPreviewPrograms } from "@/lib/grants/directory";
import type { PreviewProgram } from "@/lib/grants/preview-ranking";
import {
  businessFor,
  OTHER_BUSINESS_KEY,
  sortedBusinessOptions,
  tradeFits,
} from "@/lib/grants/preview-fit";

const FOREST = "#0A2E23";
const GOLD = "#C59B27";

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
  retail: "shophand-small-business-boost",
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
    value: ein === "required" ? "Required" : ein === "not_required" ? "Not required" : "Check the notice",
  });
  if (documents.length === 0) {
    items.push({ label: "Uploads", value: "None listed" });
  }
  return items.slice(0, 3);
}

function buildPreviewMatches(): Partial<Record<HomeTrade, HeroPreviewMatch>> {
  const rows = directoryPreviewPrograms();
  const matches: Partial<Record<HomeTrade, HeroPreviewMatch>> = {};
  for (const key of HOME_TRADES) {
    const business = businessFor(key);
    const row =
      rows.find(
        (item) => item.id === PREVIEW_PROGRAM_IDS[key] && tradeFits(item, business),
      ) ?? rows.find((item) => tradeFits(item, business) && (item.amount_max ?? 0) > 0);
    if (!row) continue;
    matches[key] = {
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
    };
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
  const previewMatches = useMemo(buildPreviewMatches, []);
  const activeMatch = previewMatches[selectedTrade];
  const explore = onExplore ?? (() => setShowPreview(true));
  const tradeOptions = [...ALL_TRADE_OPTIONS, { key: OTHER_BUSINESS_KEY, label: "Other — type your business" }];
  const query = tradeQuery.trim().toLowerCase();
  const filteredTrades = tradeOptions.filter((type) => type.label.toLowerCase().includes(query));
  const previewQuizHref = activeMatch
    ? `/discover-profile?trade=${activeMatch.tradeKey}`
    : "/discover-profile";

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F8FAF9] pb-[calc(4.75rem+env(safe-area-inset-bottom))] text-[#0A2E23] md:pb-0">
      <JsonLd data={landingGraph()} />
      <MarketingHeader />

      <section className="relative overflow-hidden border-b border-[#0A2E23]/10 bg-white">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-80"
          style={{
            backgroundImage: "radial-gradient(rgba(10,46,35,0.11) 1px, transparent 1px)",
            backgroundSize: "22px 22px",
          }}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -right-24 top-0 h-80 w-80 rounded-full bg-[#C59B27]/10 blur-3xl"
        />
        <div className="relative mx-auto grid max-w-6xl gap-10 px-4 py-10 sm:px-6 sm:py-16 lg:grid-cols-[1.04fr_0.96fr] lg:items-center lg:gap-12 lg:py-20">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex max-w-full items-center gap-2 rounded-full border border-[#C59B27]/50 bg-white/80 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0A2E23] backdrop-blur">
                <span className="h-1.5 w-1.5 rounded-full bg-[#C59B27]" aria-hidden />
                No loan. You keep full ownership.
              </span>
              <span className="inline-flex max-w-full items-center gap-2 rounded-full border border-[#0A2E23]/10 bg-[#F8FAF9] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0A2E23]/80">
                Free to use. No credit card.
              </span>
            </div>
            <h1 className="mt-5 font-display text-3xl font-bold leading-tight tracking-tight text-[#0A2E23] sm:mt-7 sm:text-5xl">
              GRANT MONEY
              <br />
              FOR YOUR BUSINESS.
            </h1>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-slate-600 sm:mt-6 sm:text-base">
              Microgrants up to{" "}
              <span className="font-semibold tabular-nums text-[#0A2E23]">$25,000</span> and state
              grants up to{" "}
              <span className="font-semibold tabular-nums text-[#0A2E23]">$1,000,000</span>. Find
              your fit in under 2 minutes.
            </p>
            <p className="mt-2 max-w-md text-xs leading-relaxed text-slate-500 sm:text-sm">
              No fee from AutoGrant. You keep full ownership of your business.
            </p>
            {/* Look around, or take the quiz and see real matches. Both paths
                stay open to a visitor with no account; neither opens the
                sign-in dialog. */}
            <div className="mt-6 flex flex-col gap-3 sm:mt-9 sm:flex-row sm:flex-wrap sm:items-center">
              <a
                href="/discover-profile"
                onClick={() =>
                  trackEvent("get_started_click", { properties: { placement: "hero" } })
                }
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-[#0A2E23] px-6 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#124435] sm:w-auto"
              >
                Take the 2-min quiz
                <ArrowRight className="h-4 w-4 text-[#E8CD7C]" aria-hidden />
              </a>
              <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-center">
                <button
                  type="button"
                  onClick={() => {
                    trackLovableEvent("grant_directory_opened", { source: "landing" });
                    explore();
                  }}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg border border-[#C59B27]/55 bg-white px-4 py-3 text-sm font-bold text-[#0A2E23] transition hover:bg-[#F8FAF9] sm:w-auto sm:px-6"
                >
                  Explore grants
                </button>
                <a
                  href="/trust"
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg border border-[#0A2E23]/15 bg-white px-4 py-3 text-sm font-semibold text-[#0A2E23] transition hover:border-[#0A2E23]/35 sm:w-auto sm:px-5"
                >
                  Learn more
                </a>
              </div>
            </div>
            <div className="mt-5 flex items-center gap-3 sm:mt-7">
              <img
                src="/images/landing-team-640.webp"
                alt="Small business owner reading a grant letter"
                width={40}
                height={40}
                loading="lazy"
                decoding="async"
                className="h-10 w-10 shrink-0 rounded-full object-cover ring-1 ring-[#C59B27]/50"
              />
              <p className="max-w-md text-xs leading-relaxed text-slate-500">
                No account is needed to browse or take the quiz. Log in only to save your
                workspace.
              </p>
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold text-slate-500">Pick a trade to preview:</p>
            <div className="mb-4 flex flex-wrap items-center gap-2">
              {HOME_TRADES.map((key) => {
                const active = selectedTrade === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedTrade(key)}
                    className={`relative inline-flex min-h-10 items-center rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                      active
                        ? "border-[#C59B27]/70 bg-[#0A2E23] text-white"
                        : "border-[#0A2E23]/15 bg-white text-[#0A2E23] hover:border-[#C59B27]/60"
                    }`}
                  >
                    {HOME_TRADE_LABELS[key]}
                    {active && (
                      <span
                        aria-hidden
                        className="absolute inset-x-3 -bottom-px h-0.5 rounded-full bg-[#C59B27]"
                      />
                    )}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setTradePickerOpen(true)}
                className="inline-flex min-h-10 w-full items-center justify-center rounded-full border border-[#C59B27]/50 bg-white px-4 py-2 text-xs font-semibold text-[#0A2E23] transition hover:bg-[#F8FAF9] sm:hidden"
              >
                Browse all 22 trades
              </button>
              <label className="hidden items-center gap-1.5 sm:inline-flex">
                <span className="sr-only">Pick another trade</span>
                <select
                  aria-label="Pick another trade"
                  defaultValue=""
                  onChange={(event) => {
                    const key = event.target.value;
                    if (key) window.location.assign(`/discover-profile?trade=${key}`);
                  }}
                  className="min-h-9 rounded-full border border-[#0A2E23]/15 bg-white px-3 py-1.5 text-xs font-semibold text-[#0A2E23] outline-none focus:border-[#C59B27]"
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

            <div className="relative">
              <div
                aria-hidden
                className="pointer-events-none absolute -inset-2 rounded-[1.5rem] bg-[#C59B27]/10 blur-xl"
              />
              <div className="relative overflow-hidden rounded-2xl border border-[#C59B27]/50 bg-[#0A2E23]/95 p-5 text-white shadow-[0_28px_60px_-30px_rgba(10,46,35,0.55)] backdrop-blur-xl sm:p-6">
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0"
                  style={{
                    backgroundImage:
                      "radial-gradient(circle at 95% 0%, rgba(197,155,39,0.22), transparent 46%), linear-gradient(135deg, rgba(255,255,255,0.07), transparent 42%)",
                  }}
                />
                <div className="relative">
                  <p className="inline-flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#E8CD7C]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#C59B27]" aria-hidden />
                    Grant Match Preview
                  </p>

                  {activeMatch ? (
                    <>
                      <p className="mt-3 text-xs text-white/60">
                        Checked directory pick for {activeMatch.tradeLabel}
                      </p>
                      <h2 className="mt-1 font-display text-lg font-bold leading-snug tracking-tight text-white sm:text-xl">
                        {activeMatch.title}
                      </h2>
                      <p className="mt-1 text-xs text-white/60">{activeMatch.funder}</p>
                      <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-white/70">
                        {activeMatch.eligibility}
                      </p>

                      <div className="mt-4 flex flex-wrap items-end justify-between gap-3 rounded-xl border border-[#C59B27]/35 bg-white/[0.04] px-4 py-3">
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/50">
                            Award up to
                          </p>
                          <p className="mt-1 font-display text-3xl font-bold leading-none tracking-tight tabular-nums text-white">
                            {activeMatch.amountLabel}
                          </p>
                        </div>
                        <span className="inline-flex items-center rounded-full border border-[#C59B27]/45 bg-[#C59B27]/10 px-2.5 py-1 text-[11px] font-semibold text-[#E8CD7C]">
                          {activeMatch.scope}
                        </span>
                      </div>

                      {activeMatch.checked && (
                        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-white/60">
                          <span>{activeMatch.checked}</span>
                        </div>
                      )}

                      <div className="mt-4 border-t border-white/10 pt-4">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E8CD7C]">
                          Readiness checklist
                        </p>
                        <ul className="mt-2.5 space-y-2">
                          {activeMatch.checklist.map((item) => (
                            <li key={item.label} className="flex items-start gap-2 text-xs">
                              <span
                                className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#C59B27]"
                                aria-hidden
                              />
                              <span className="leading-relaxed">
                                <span className="text-white/60">{item.label}: </span>
                                <span className="text-white/90">{item.value}</span>
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <a
                        href={previewQuizHref}
                        onClick={() =>
                          trackEvent("get_started_click", {
                            properties: { placement: "hero_preview", trade: activeMatch.tradeKey },
                          })
                        }
                        className="mt-4 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-white px-4 py-3 text-sm font-bold text-[#0A2E23] transition hover:bg-[#F8FAF9]"
                      >
                        Take the quiz for {activeMatch.shortLabel}
                        <ArrowRight className="h-4 w-4 text-[#8A6A12]" aria-hidden />
                      </a>
                      <p className="mt-3 text-[10px] leading-relaxed text-white/60">
                        One checked grant for this trade. Take the quiz to see your matches.
                      </p>
                    </>
                  ) : (
                    <>
                      <h2 className="mt-3 font-display text-lg font-bold leading-snug tracking-tight text-white">
                        Grant match preview
                      </h2>
                      <p className="mt-2 text-xs leading-relaxed text-white/70">
                        No checked grant is loaded right now. Take the quiz to see real matches.
                      </p>
                      <a
                        href={previewQuizHref}
                        onClick={() =>
                          trackEvent("get_started_click", { properties: { placement: "hero_preview" } })
                        }
                        className="mt-4 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-white px-4 py-3 text-sm font-bold text-[#0A2E23] transition hover:bg-[#F8FAF9]"
                      >
                        Take the quiz
                        <ArrowRight className="h-4 w-4 text-[#8A6A12]" aria-hidden />
                      </a>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section
        id="how"
        className="scroll-mt-20 border-b border-[#0A2E23]/10 bg-[#F8FAF9] py-12 sm:py-20"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#8A6A12]">
            <span className="h-px w-5 bg-[#C59B27]" aria-hidden />
            How it works
          </p>
          <h2 className="mt-4 max-w-2xl font-display text-3xl font-bold tracking-tight text-[#0A2E23] sm:text-4xl">
            One workspace, from your first search to a ready package.
          </h2>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-600">
            Keep your profile, drafts, budgets and deadlines in one place. Write it once, then use
            it again on your next application.
          </p>
          <div className="-mx-4 mt-8 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:mx-0 md:mt-10 md:grid md:grid-cols-3 md:gap-6 md:overflow-visible md:px-0 md:pb-0">
            {steps.map(({ icon: Icon, title, body, detail }, index) => (
              <div
                key={title}
                className="flex w-[82%] min-w-0 shrink-0 snap-start flex-col rounded-2xl border border-[#0A2E23]/12 bg-white p-5 transition hover:border-[#C59B27]/60 sm:w-[46%] md:w-auto"
              >
                <div className="flex items-center justify-between">
                  <span
                    className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[#0A2E23] text-[#E8CD7C]"
                    aria-hidden
                  >
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="font-display text-xs font-bold tabular-nums tracking-[0.18em] text-[#8A6A12]">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                </div>
                <h3 className="mt-5 font-display text-xl font-bold tracking-tight text-[#0A2E23]">
                  {title}
                </h3>
                <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600">{body}</p>
                <p className="mt-5 border-t border-[#C59B27]/30 pt-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0A2E23]/75">
                  {detail}
                </p>
              </div>
            ))}
          </div>
          <p className="mt-1 text-xs text-slate-500 md:hidden">Swipe to see all three steps.</p>
        </div>
      </section>

      <section
        id="quiz"
        className="relative overflow-hidden border-b border-[#C59B27]/30 bg-[#0A2E23] py-12 text-white sm:py-16"
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-40"
          style={{
            backgroundImage: "radial-gradient(rgba(232,205,124,0.16) 1px, transparent 1px)",
            backgroundSize: "24px 24px",
          }}
        />
        <div className="relative mx-auto grid max-w-6xl gap-6 px-4 sm:grid-cols-[1.1fr_auto] sm:items-center sm:px-6">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#E8CD7C]">
              Grant match quiz
            </p>
            <h2 className="mt-3 font-display text-3xl font-bold tracking-tight sm:text-4xl">
              See which grants you qualify for.
            </h2>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-white/70">
              Answer a few questions about your business. You get a real count of checked programs
              that fit you. The same picks open in the directory. No account needed.
            </p>
          </div>
          <a
            href="/discover-profile"
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-white px-6 py-3 text-sm font-bold text-[#0A2E23] transition hover:bg-[#F8FAF9] sm:w-auto"
          >
            Take the quiz
            <ArrowRight className="h-4 w-4 text-[#8A6A12]" aria-hidden />
          </a>
        </div>
      </section>

      <section id="faq" className="bg-white py-12 sm:py-20">
        <div className="mx-auto max-w-3xl px-4 sm:px-6">
          <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#8A6A12]">
            <span className="h-px w-5 bg-[#C59B27]" aria-hidden />
            Common questions
          </p>
          <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-[#0A2E23] sm:text-4xl">
            What to know before you start.
          </h2>
          <Accordion
            type="single"
            collapsible
            className="mt-8 rounded-xl border border-[#0A2E23]/15 bg-white px-4 sm:px-5"
          >
            <AccordionItem value="repay" className="border-[#0A2E23]/10">
              <AccordionTrigger className="py-4 text-left text-[#0A2E23] hover:no-underline [&>svg]:text-[#8A6A12]">
                Do I have to repay the money?
              </AccordionTrigger>
              <AccordionContent className="text-slate-600">
                No, if you follow the grant rules. We list grants and prizes only. You do not repay
                them, and you keep full ownership. We leave out loans and any deal that takes part
                of your business or a share of your sales. Check each funder&apos;s terms before you
                apply.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="submit" className="border-[#0A2E23]/10">
              <AccordionTrigger className="py-4 text-left text-[#0A2E23] hover:no-underline [&>svg]:text-[#8A6A12]">
                Does AutoGrant send my application in?
              </AccordionTrigger>
              <AccordionContent className="text-slate-600">
                No. AutoGrant prepares the draft, budget and checklist. You submit on the
                funder&apos;s official portal and keep the receipt.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="facts" className="border-[#0A2E23]/10">
              <AccordionTrigger className="py-4 text-left text-[#0A2E23] hover:no-underline [&>svg]:text-[#8A6A12]">
                Where do the grant facts come from?
              </AccordionTrigger>
              <AccordionContent className="text-slate-600">
                Federal listings come from Grants.gov. State, local, corporate and foundation
                programs come from the funder&apos;s own page. We show an amount, who may apply and
                a time window only when the funder states it. Confirm every detail on the
                funder&apos;s page.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="account" className="border-[#0A2E23]/10">
              <AccordionTrigger className="py-4 text-left text-[#0A2E23] hover:no-underline [&>svg]:text-[#8A6A12]">
                Do I need an account?
              </AccordionTrigger>
              <AccordionContent className="text-slate-600">
                No, not for the directory or the match quiz. An account saves your profile, Vault
                files, drafts and tracker.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="vault" className="border-[#0A2E23]/10 last:border-b-0">
              <AccordionTrigger className="py-4 text-left text-[#0A2E23] hover:no-underline [&>svg]:text-[#8A6A12]">
                Who can see my Vault?
              </AccordionTrigger>
              <AccordionContent className="text-slate-600">
                Only you. Vault files sit in private storage. AutoGrant sends a file to the AI only
                when you attach it to a draft.
              </AccordionContent>
            </AccordionItem>
          </Accordion>

          <div className="mt-6 rounded-xl border border-[#C59B27]/40 bg-[#F8FAF9] p-5">
            <p className="text-sm font-bold text-[#0A2E23]">
              No EIN yet? The IRS gives them out for free.
            </p>
            <p className="mt-1 text-xs text-slate-600">
              It is your business tax ID. You can get one free at IRS.gov.
            </p>
            <div className="mt-3">
              <EinHelpButton />
            </div>
          </div>
        </div>
      </section>

      <MarketingFooter />

      <div
        className="fixed inset-x-0 bottom-0 z-40 border-t border-[#C59B27]/40 bg-white/95 px-4 pt-3 backdrop-blur-md md:hidden"
        style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
      >
        <div className="mx-auto flex max-w-6xl items-center gap-3">
          <div className="hidden min-[390px]:block text-[11px] leading-snug text-slate-600">
            <span className="font-semibold text-[#0A2E23]">Free to use.</span>
            <br />
            No credit card.
          </div>
          <a
            href="/discover-profile"
            onClick={() =>
              trackEvent("get_started_click", { properties: { placement: "mobile_sticky" } })
            }
            className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#0A2E23] px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#124435]"
          >
            Take the 2-min quiz
            <ArrowRight className="h-4 w-4 text-[#E8CD7C]" aria-hidden />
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
            <DialogTitle className="tracking-tight text-[#0A2E23]">Browse all 22 trades</DialogTitle>
            <DialogDescription className="text-slate-600">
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
              className="min-h-12 w-full rounded-lg border border-[#0A2E23]/15 bg-white px-3 pr-9 text-sm text-[#0A2E23] outline-none placeholder:text-slate-400 focus:border-[#C59B27] focus:ring-2 focus:ring-[#C59B27]/25"
            />
            <Search
              className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden
            />
          </label>
          <div className="max-h-[55dvh] space-y-1 overflow-y-auto pr-1">
            {filteredTrades.map((type) => (
              <button
                key={type.key}
                type="button"
                onClick={() => window.location.assign(`/discover-profile?trade=${type.key}`)}
                className="flex min-h-12 w-full items-center rounded-lg px-3 py-3 text-left text-sm font-medium text-[#0A2E23] transition hover:bg-[#F8FAF9]"
              >
                {type.label}
              </button>
            ))}
            {filteredTrades.length === 0 && (
              <p className="px-3 py-4 text-sm text-slate-500">No trades match your search.</p>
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
