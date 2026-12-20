import { MarketingFooter, MarketingHeader } from "@/components/marketing/MarketingChrome";
import { JsonLd } from "@/components/marketing/JsonLd";
import {
  checkedLabel,
  closeLabel,
  eligibilityLine,
  regionLabel,
  restrictionLine,
} from "@/lib/grants/preview-fit";
import { hubCheckedDate, type HubGroup } from "@/lib/grants/public-hubs";
import type { PreviewProgram } from "@/lib/grants/preview-ranking";
import { pageGraph } from "@/lib/seo";

/**
 * One public grant hub: a heading, an honest lead, and the checked programs the
 * hub is about. Every page is rendered on the server so a search engine reads
 * the same list a visitor does.
 */

function moneyText(row: PreviewProgram): string {
  const max = row.amount_max ?? 0;
  return max > 0 ? `Up to $${max.toLocaleString("en-US")}` : "Amount not listed";
}

function dateText(iso: string): string {
  return checkedLabel(iso).replace("Checked ", "");
}

function GrantRow({ row, today }: { row: PreviewProgram; today: string }) {
  const restriction = restrictionLine(row);
  return (
    <article className="border-t border-slate-200 py-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-between sm:gap-6">
        <div className="min-w-0">
          <h3 className="font-headline text-lg font-semibold leading-snug text-slate-900">
            {row.source_url ? (
              <a
                href={row.source_url}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex min-h-11 items-center underline decoration-slate-300 decoration-1 underline-offset-4 hover:decoration-teal-600 sm:min-h-0"
              >
                {row.title}
              </a>
            ) : (
              row.title
            )}
          </h3>
          <p className="mt-1 text-xs text-slate-600">{row.funder_name || "Funder on record"}</p>
          <p className="text-xs text-slate-600">{regionLabel(row)}</p>
          <p className="mt-2 text-sm text-slate-700">{eligibilityLine(row)}</p>
          {restriction && (
            <p className="mt-1 text-xs font-semibold text-amber-800">{restriction}</p>
          )}
        </div>
        <div className="shrink-0 sm:w-52 sm:text-right">
          <p className="text-sm font-semibold text-teal-800">{moneyText(row)}</p>
          <p className="mt-1 text-xs text-slate-600">
            {row.openDate && row.openDate.slice(0, 10) > today
              ? `Opens ${dateText(row.openDate)}`
              : closeLabel(row.close_date, today, row.is_rolling === true)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">{checkedLabel(row.checked_on)}</p>
        </div>
      </div>
      {(row.source_url || row.apply_url) && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 text-xs sm:mt-3">
          {row.source_url && (
            <a
              href={row.source_url}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex min-h-11 items-center font-semibold text-teal-800 underline sm:min-h-0"
            >
              Program page
            </a>
          )}
          {row.apply_url && (
            <a
              href={row.apply_url}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex min-h-11 items-center font-semibold text-teal-800 underline sm:min-h-0"
            >
              Apply page
            </a>
          )}
        </div>
      )}
    </article>
  );
}

export type GrantHubPageProps = {
  path: string;
  heading: string;
  description: string;
  intro: string;
  groups: HubGroup[];
  today: string;
  checkedDate?: string;
  /** Internal links to the other hubs and states. */
  related: Array<{ href: string; label: string }>;
};

export function GrantHubPage({
  path,
  heading,
  description,
  intro,
  groups,
  today,
  checkedDate = hubCheckedDate,
  related,
}: GrantHubPageProps) {
  return (
    <div className="min-h-screen bg-white text-slate-900">
      <JsonLd
        data={pageGraph({
          path,
          title: heading,
          description,
          type: "CollectionPage",
          dateModified: checkedDate,
        })}
      />
      <MarketingHeader />
      <section id="main-content" className="border-b border-[#C59B27]/40 bg-[#062e2f] text-white">
        <div className="mx-auto max-w-4xl px-6 py-12 sm:py-16">
          <nav aria-label="Breadcrumb" className="text-xs text-teal-100/70">
            <a href="/" className="hover:text-white">
              Home
            </a>
            <span className="mx-2">/</span>
            <a href="/grants" className="hover:text-white">
              Grants
            </a>
          </nav>
          <h1 className="mt-4 text-balance font-headline text-3xl font-bold tracking-[-0.015em] sm:text-5xl">
            {heading}
          </h1>
          <p className="mt-4 max-w-2xl text-sm leading-relaxed text-teal-50/80 sm:text-base">
            {intro}
          </p>
          <p className="mt-4 text-xs text-teal-100/70">
            Directory checked {dateText(checkedDate)}.
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-4xl px-6 py-10 sm:py-14">
        {groups.map((group) => (
          <section key={group.key} className="mb-12">
            <h2 className="font-headline text-2xl font-semibold tracking-[-0.01em] text-slate-900">
              {group.heading}
            </h2>
            <div className="mt-4">
              {group.rows.map((row) => (
                <GrantRow key={row.id} row={row} today={today} />
              ))}
            </div>
            {group.truncated && (
              <p className="border-t border-slate-200 pt-4 text-sm text-slate-600">
                More programs are open to any small business. The match quiz ranks the full list for
                your trade and state.
              </p>
            )}
          </section>
        ))}

        <section className="border-y border-slate-200 py-8">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-headline text-xl font-semibold text-slate-900">
                Match this list to your business
              </h2>
              <p className="mt-1.5 max-w-xl text-sm text-slate-600">
                Answer two questions about your trade and state to see the programs that fit you.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-3">
              <a
                href="/discover-profile"
                className="inline-flex min-h-[48px] items-center justify-center rounded-lg bg-[#0A2E23] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#124435]"
              >
                Take the quiz
              </a>
              <a
                href="/?try=1"
                className="inline-flex min-h-[48px] items-center justify-center rounded-lg border border-[#0A2E23]/20 px-5 py-2.5 text-sm font-semibold text-[#0A2E23] transition hover:border-[#C59B27]"
              >
                Browse the directory
              </a>
            </div>
          </div>
        </section>

        <section className="mt-10">
          <h2 className="font-headline text-xl font-semibold text-slate-900">More grant pages</h2>
          <ul className="mt-4 flex flex-wrap gap-2">
            {related.map((item) => (
              <li key={item.href}>
                <a
                  href={item.href}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-[#C59B27] hover:text-[#0A2E23] sm:min-h-0"
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-10 border-t border-slate-200 pt-6 text-xs leading-relaxed text-slate-600">
          <p>
            Funder pages change. Confirm the amount, deadline and place rules on the funder&apos;s
            page before you apply. A limited program names the state, county or city it serves.
          </p>
        </section>
      </div>
      <MarketingFooter />
    </div>
  );
}
