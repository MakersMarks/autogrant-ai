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

const KIND_STYLES: Record<
  PublicHubKind,
  { accent: string; chip: string; swatch: string }
> = {
  owner: {
    accent: "border-t-brass",
    chip: "bg-brass-soft text-brass-ink",
    swatch: "bg-brass",
  },
  industry: {
    accent: "border-t-sage",
    chip: "bg-sage-soft text-sage",
    swatch: "bg-sage",
  },
  amount: {
    accent: "border-t-clay",
    chip: "bg-clay-soft text-clay",
    swatch: "bg-clay",
  },
};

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
    <div className="min-h-screen bg-paper text-forest">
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
      <section
        id="main-content"
        className="ag-hero-glow border-b border-brass/50 bg-forest text-white"
      >
        <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 sm:py-16">
          <p className="font-headline text-[11px] font-semibold uppercase tracking-[0.2em] text-brass-pale">
            Grant directory
          </p>
          <h1 className="mt-3 text-balance font-headline text-3xl font-bold tracking-[-0.015em] sm:text-5xl">
            Small business grants, sorted the way you search.
          </h1>
          <div className="mt-5 h-1 w-14 rounded-full bg-brass" aria-hidden />
          <p className="mt-5 max-w-2xl text-sm leading-relaxed text-white/75 sm:text-base">
            Pick your owner group, your trade or your state. Each page shows the amount and
            deadline. It links to the funder&apos;s own page.
          </p>
          <p className="mt-5 inline-flex rounded-full border border-brass/40 bg-white/5 px-3 py-1.5 text-xs font-medium text-brass-pale">
            {total !== undefined ? `${total} open programs. ` : ""}
            Directory checked {dateText(checkedDate)}. Counts move as programs open and close.
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14">
        {KIND_SECTIONS.map((section) => {
          const rows = hubs.filter((hub) => hub.kind === section.kind);
          if (!rows.length) return null;
          const styles = KIND_STYLES[section.kind];
          return (
            <section key={section.kind} className="mb-12">
              <div className="flex items-center gap-2.5">
                <span
                  className={`h-2.5 w-2.5 rounded-sm ${styles.swatch}`}
                  aria-hidden="true"
                />
                <h2 className="font-headline text-2xl font-semibold tracking-[-0.01em] text-forest">
                  {section.heading}
                </h2>
              </div>
              <ul className="mt-6 grid gap-4 sm:grid-cols-2">
                {rows.map((hub) => (
                  <li
                    key={hub.slug}
                    className={`ag-lift-tilt rounded-2xl border border-forest/10 border-t-4 bg-white shadow-[0_20px_45px_-34px_rgba(10,46,35,0.55)] ${styles.accent}`}
                  >
                    <a href={`/grants/${hub.slug}`} className="group block p-5">
                      <h3 className="font-headline text-lg font-semibold leading-snug text-forest group-hover:text-brass-ink">
                        {hub.heading}
                      </h3>
                      <span
                        className={`mt-3 inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${styles.chip}`}
                      >
                        {hub.count === 1 ? "1 program listed" : `${hub.count} programs listed`}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}

        <section className="rounded-2xl border border-forest/10 bg-white p-5 shadow-[0_20px_45px_-34px_rgba(10,46,35,0.55)] sm:p-7">
          <h2 className="font-headline text-2xl font-semibold tracking-[-0.01em] text-forest">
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
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-forest/15 bg-paper px-3 py-1.5 text-xs font-semibold text-forest transition hover:border-brass hover:bg-brass-soft sm:min-h-0"
                  >
                    {state.name}
                    <span className="tabular-nums text-brass-ink">{count}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="mt-8 rounded-2xl border border-brass/30 bg-brass-soft/60 p-4 sm:p-5">
          <p className="max-w-3xl text-sm leading-relaxed text-slate-700">
            Amounts and deadlines come from each funder&apos;s own page. Federal notices come from
            Grants.gov. We list grants and prizes only, and we leave out programs that charge an
            entry fee. Read more on the{" "}
            <a
              href="/trust"
              className="font-semibold text-forest underline decoration-brass decoration-2 underline-offset-4 transition hover:text-brass-ink"
            >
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
