import { ArrowRight } from "lucide-react";
import { MarketingFooter, MarketingHeader } from "@/components/marketing/MarketingChrome";
import { JsonLd } from "@/components/marketing/JsonLd";
import { checkedLabel } from "@/lib/grants/preview-fit";
import { hubCheckedDate, type PublicHubKind, type StateHub } from "@/lib/grants/public-hubs";
import { pageGraph, SITE_DESCRIPTION } from "@/lib/seo";

/**
 * The door to every public grant hub. It links the owner-group and trade pages
 * and the state pages, so a visitor and a search engine reach each page from
 * the home page in one step.
 */

export type GrantsIndexHub = {
  slug: string;
  heading: string;
  description: string;
  count: number;
  kind: PublicHubKind;
};

const KIND_SECTIONS: { kind: PublicHubKind; heading: string }[] = [
  { kind: "owner", heading: "By owner group" },
  { kind: "industry", heading: "By industry" },
  { kind: "amount", heading: "By award size" },
];

export function GrantsIndexPage({
  today,
  hubs,
  states,
}: {
  today: string;
  hubs: GrantsIndexHub[];
  states: StateHub[];
}) {
  const title = "Small Business Grants by Owner, Trade and State | AutoGrant AI";
  const description =
    "Browse checked small business grants by owner group, by industry and by state. Amounts, deadlines and the funder's own application page on every listing.";
  return (
    <div className="min-h-screen bg-white text-slate-900">
      <JsonLd
        data={pageGraph({
          path: "/grants",
          title,
          description: SITE_DESCRIPTION,
          type: "CollectionPage",
          dateModified: hubCheckedDate,
        })}
      />
      <MarketingHeader />
      <section className="bg-[#062e2f] text-white">
        <div className="mx-auto max-w-5xl px-6 py-12 sm:py-16">
          <h1 className="font-display text-3xl font-bold tracking-tight sm:text-5xl">
            Small business grants, sorted the way you search.
          </h1>
          <p className="mt-4 max-w-2xl text-sm leading-relaxed text-teal-50/80 sm:text-base">
            Pick your owner group, your trade or your state. Every page lists checked
            programs with the funder&apos;s own amount, deadline and application link. No
            account and no paywall.
          </p>
          <p className="mt-4 text-xs text-teal-100/60">
            Directory checked {checkedLabel(today).replace("Checked ", "")}. A program
            appears only when its page states an amount and a current window.
          </p>
          <a
            href="/discover-profile"
            className="mt-6 inline-flex items-center gap-2 rounded-full bg-amber-300 px-5 py-2.5 text-sm font-bold text-slate-900 transition hover:bg-amber-200"
          >
            Take the match quiz
            <ArrowRight className="h-4 w-4" />
          </a>
        </div>
      </section>

      <div className="mx-auto max-w-5xl px-6 py-10 sm:py-14">
        {KIND_SECTIONS.map((section) => {
          const rows = hubs.filter((hub) => hub.kind === section.kind);
          if (!rows.length) return null;
          return (
            <section key={section.kind} className="mb-12">
              <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900">
                {section.heading}
              </h2>
              <ul className="mt-6 grid gap-4 sm:grid-cols-2">
                {rows.map((hub) => (
                  <li key={hub.slug} className="border-t-2 border-slate-900/80 pt-4">
                    <a href={`/grants/${hub.slug}`} className="group block">
                      <h3 className="font-display text-lg font-bold text-slate-900 group-hover:text-teal-800">
                        {hub.heading}
                      </h3>
                      <p className="mt-1 text-sm text-slate-600">{hub.description}</p>
                      <p className="mt-2 text-xs font-semibold text-teal-700">
                        {hub.count === 1 ? "1 program" : `${hub.count} programs`}
                      </p>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}

        <section className="mt-12">
          <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            By state
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            A state page lists the checked programs that name that state, then the national
            programs a business there can also use. We publish a state page only after we
            have checked a program that names it.
          </p>
          <ul className="mt-5 flex flex-wrap gap-2">
            {states.map((state) => (
              <li key={state.slug}>
                <a
                  href={`/grants/state/${state.slug}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-teal-600 hover:text-teal-800"
                >
                  {state.name}
                  <span className="text-slate-400">{state.statePrograms}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-12 rounded-2xl bg-slate-50 p-6 sm:p-8">
          <h2 className="font-display text-xl font-bold text-slate-900">
            How this list is checked
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            Federal listings come from Grants.gov. State, local, corporate and foundation
            programs come from the funder&apos;s own page. A program is listed only when its
            page states an amount and a current window, or says it is rolling. A program that
            charges an entry fee is left out, because a founder should not pay to be
            considered. Read more on the{" "}
            <a href="/trust" className="font-semibold text-teal-700 underline">
              trust page
            </a>
            .
          </p>
        </section>
      </div>
      <MarketingFooter />
    </div>
  );
}
