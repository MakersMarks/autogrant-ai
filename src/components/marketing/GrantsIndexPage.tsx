import { MarketingFooter, MarketingHeader } from "@/components/marketing/MarketingChrome";
import { JsonLd } from "@/components/marketing/JsonLd";
import { checkedLabel } from "@/lib/grants/preview-fit";
import {
  hubCheckedDate,
  OPEN_ROW_CAP,
  type PublicHubKind,
  type StateHub,
} from "@/lib/grants/public-hubs";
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

function dateText(iso: string): string {
  return checkedLabel(iso).replace("Checked ", "");
}

export function GrantsIndexPage({
  hubs,
  states,
  checkedDate = hubCheckedDate,
  total,
}: {
  hubs: GrantsIndexHub[];
  states: StateHub[];
  checkedDate?: string;
  total?: number;
}) {
  const title = "Small Business Grants by Trade and State | AutoGrant AI";
  const description =
    "Browse checked small business grants by owner group, industry and state. See the amount, deadline and the funder's own application page on every listing.";
  return (
    <div className="min-h-screen bg-white text-slate-900">
      <JsonLd
        data={pageGraph({
          path: "/grants",
          title,
          description: SITE_DESCRIPTION,
          type: "CollectionPage",
          dateModified: checkedDate,
        })}
      />
      <MarketingHeader />
      <section id="main-content" className="border-b border-[#C59B27]/40 bg-[#062e2f] text-white">
        <div className="mx-auto max-w-5xl px-6 py-12 sm:py-16">
          <h1 className="text-balance font-headline text-3xl font-bold tracking-[-0.015em] sm:text-5xl">
            Small business grants, sorted the way you search.
          </h1>
          <p className="mt-4 max-w-2xl text-sm leading-relaxed text-teal-50/80 sm:text-base">
            Pick your owner group, your trade or your state. Each page shows the amount and
            deadline. It links to the funder&apos;s own page.
          </p>
          <p className="mt-4 text-xs text-teal-100/70">
            {total !== undefined ? `${total} open programs. ` : ""}
            Directory checked {dateText(checkedDate)}. Counts move as programs open and close.
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-5xl px-6 py-10 sm:py-14">
        {KIND_SECTIONS.map((section) => {
          const rows = hubs.filter((hub) => hub.kind === section.kind);
          if (!rows.length) return null;
          return (
            <section key={section.kind} className="mb-12">
              <h2 className="font-headline text-2xl font-semibold tracking-[-0.01em] text-slate-900">
                {section.heading}
              </h2>
              <ul className="mt-6 grid gap-x-10 gap-y-6 sm:grid-cols-2">
                {rows.map((hub) => (
                  <li key={hub.slug} className="border-t-2 border-slate-900/80 pt-4">
                    <a href={`/grants/${hub.slug}`} className="group block">
                      <h3 className="font-headline text-lg font-semibold text-slate-900 group-hover:text-teal-800">
                        {hub.heading}
                      </h3>
                      <p className="mt-1.5 text-xs font-semibold text-teal-800">
                        {hub.count === 1 ? "1 program listed" : `${hub.count} programs listed`}
                      </p>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}

        <section className="mt-12 border-t border-slate-200 pt-8">
          <h2 className="font-headline text-2xl font-semibold tracking-[-0.01em] text-slate-900">
            By state
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-slate-600">
            Each state page lists the programs that name that state, plus national programs open to
            a business there.
          </p>
          <ul className="mt-5 flex flex-wrap gap-2">
            {states.map((state) => {
              const count = state.statePrograms + Math.min(state.nationalPrograms, OPEN_ROW_CAP);
              return (
                <li key={state.slug}>
                  <a
                    href={`/grants/state/${state.slug}`}
                    title={`${state.statePrograms} state programs and ${state.nationalPrograms} national programs`}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-[#C59B27] hover:text-[#0A2E23] sm:min-h-0"
                  >
                    {state.name}
                    <span className="tabular-nums text-slate-500">{count}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="mt-12 border-t border-slate-200 pt-6">
          <p className="max-w-3xl text-sm text-slate-600">
            Amounts and deadlines come from each funder&apos;s own page. Federal notices come from
            Grants.gov. We list grants and prizes only, and we leave out programs that charge an
            entry fee. Read more on the{" "}
            <a href="/trust" className="font-semibold text-teal-800 underline">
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
