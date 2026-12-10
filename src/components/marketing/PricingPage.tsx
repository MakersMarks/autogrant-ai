import { Check } from "lucide-react";
import { MarketingFooter, MarketingHeader } from "@/components/marketing/MarketingChrome";
import { JsonLd } from "@/components/marketing/JsonLd";
import { pageGraph } from "@/lib/seo";
import { PRICING, PRICE_PLACEHOLDER, monthlyPriceLabel, yearlyPriceLabel } from "@/lib/pricing";

const freeNow = [
  "The grant directory: live federal opportunities from Grants.gov and the checked state, local and foundation list.",
  "Real store prices for a starter pack, each with the shop link and the date the price was read.",
  "Matching grants to your business, saving them, and drafting an application.",
  "Budgets, deadlines and the document Vault.",
];

/**
 * One page that answers "what does this cost?" in plain words. The number lives
 * in src/lib/pricing.ts and nowhere else, so the owner can publish it without
 * touching this page.
 */
export function PricingPage() {
  const yearly = yearlyPriceLabel();
  return (
    <div className="min-h-screen bg-white text-slate-900">
      <JsonLd
        data={pageGraph({
          path: "/pricing",
          title: "AutoGrant AI pricing",
          description: "AutoGrant AI is free during the open beta. The paid plan is posted before anything is charged.",
        })}
      />
      <MarketingHeader active="pricing" />
      <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-16">
        <span className="inline-flex items-center rounded-full bg-teal-50 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-teal-800">
          {PRICING.betaLabel}
        </span>
        <h1 className="mt-4 font-display text-3xl font-bold tracking-tight sm:text-4xl">
          What AutoGrant AI costs
        </h1>
        <p className="mt-4 text-base leading-relaxed text-slate-700">
          {PRICING.betaIsFree
            ? "AutoGrant AI is free during the open beta. You pay nothing today, and no card is asked for."
            : monthlyPriceLabel()}
        </p>

        <section className="mt-8 rounded-2xl border border-slate-200 p-5 shadow-sm sm:p-7">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-teal-700">
            During the open beta
          </p>
          <p className="mt-2 font-display text-5xl font-bold tracking-tight">
            {PRICING.betaIsFree ? "$0" : monthlyPriceLabel()}
          </p>
          <p className="mt-1 text-sm text-slate-600">
            {PRICING.betaIsFree ? "No card, no trial limit, no fee from a grant you win." : ""}
          </p>
          <ul className="mt-5 space-y-2.5 text-sm text-slate-700">
            {freeNow.map((line) => (
              <li key={line} className="flex gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" aria-hidden />
                <span>{line}</span>
              </li>
            ))}
          </ul>
          <a
            href="/?try=1"
            className="mt-6 flex w-full items-center justify-center rounded-full bg-[#062e2f] px-5 py-3 text-sm font-bold text-white transition hover:bg-teal-800 sm:w-auto"
          >
            Look at grants and prices now — no account
          </a>
          <p className="mt-2 text-center text-xs text-slate-500 sm:text-left">
            An account is asked for only when you want to save, draft or keep the work.
          </p>
        </section>

        <section id="after-beta" className="mt-10 scroll-mt-20 rounded-2xl border border-slate-200 bg-slate-50 p-5 sm:p-7">
          <h2 className="font-display text-xl font-bold">After the beta</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-700">
            {PRICE_PLACEHOLDER} — free during the beta. {PRICING.afterBetaNote}
          </p>
          <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
            <div className="flex items-baseline justify-between gap-3 rounded-lg bg-white px-3 py-2 sm:block">
              <dt className="text-slate-500">Monthly plan</dt>
              <dd className="font-semibold text-slate-900">{monthlyPriceLabel()}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 rounded-lg bg-white px-3 py-2 sm:block">
              <dt className="text-slate-500">Yearly plan</dt>
              <dd className="font-semibold text-slate-900">
                {yearly ?? PRICE_PLACEHOLDER}
              </dd>
            </div>
          </dl>
          <p className="mt-3 text-xs text-slate-500">
            No loans, no equity and no share of an award. Grants and prizes only.
          </p>
        </section>

        <p className="mt-8 text-sm text-slate-600">
          Start with{" "}
          <a href="/?try=1" className="font-semibold text-teal-800 underline">
            the free directory and real prices
          </a>
          , or{" "}
          <a href="/?signin=1" className="font-semibold text-teal-800 underline">
            make a free account
          </a>
          .
        </p>
      </main>
      <MarketingFooter />
    </div>
  );
}
