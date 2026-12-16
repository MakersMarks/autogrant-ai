import { ArrowRight, CalendarDays, MapPin } from "lucide-react";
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

function GrantRow({ row, today }: { row: PreviewProgram; today: string }) {
  const restriction = restrictionLine(row);
  return (
    <article className="border-t border-slate-200 py-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-between sm:gap-6">
        <div className="min-w-0">
          <h3 className="font-display text-lg font-bold leading-snug text-slate-900">
            {row.source_url ? (
              <a
                href={row.source_url}
                target="_blank"
                rel="noreferrer noopener"
                className="underline decoration-slate-300 decoration-1 underline-offset-4 hover:decoration-teal-600"
              >
                {row.title}
              </a>
            ) : (
              row.title
            )}
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            {row.funder_name || "Funder on record"}
            <span className="mx-1.5">·</span>
            {regionLabel(row)}
          </p>
          <p className="mt-2 text-sm text-slate-700">{eligibilityLine(row)}</p>
          {restriction && (
            <p className="mt-1 text-xs font-semibold text-amber-800">{restriction}</p>
          )}
        </div>
        <div className="shrink-0 sm:w-52 sm:text-right">
          <p className="text-sm font-semibold text-teal-800">{moneyText(row)}</p>
          <p className="mt-1 text-xs text-slate-600">
            {row.review_reason
              ? "Under review. " + row.review_reason
              : row.openDate && row.openDate.slice(0, 10) > today
                ? `Opens ${row.openDate.slice(0, 10)}`
                : closeLabel(row.close_date, today, row.is_rolling === true)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">{checkedLabel(row.checked_on)}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-4 text-xs">
        {row.source_url && (
          <a
            href={row.source_url}
            target="_blank"
            rel="noreferrer noopener"
            className="font-semibold text-teal-700 underline"
          >
            Program page
          </a>
        )}
        {row.apply_url && (
          <a
            href={row.apply_url}
            target="_blank"
            rel="noreferrer noopener"
            className="font-semibold text-teal-700 underline"
          >
            Apply page
          </a>
        )}
      </div>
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
          dateModified: hubCheckedDate,
        })}
      />
      <MarketingHeader />
      <section className="bg-[#062e2f] text-white">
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
          <h1 className="mt-4 font-display text-3xl font-bold tracking-tight sm:text-5xl">
            {heading}
          </h1>
          <p className="mt-4 max-w-2xl text-sm leading-relaxed text-teal-50/80 sm:text-base">
            {intro}
          </p>
          <p className="mt-4 text-xs text-teal-100/60">
            Directory checked {checkedLabel(hubCheckedDate).replace("Checked ", "")}. The funder
            wrote each amount and deadline. Free to read. No account needed.
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-4xl px-6 py-10 sm:py-14">
        {groups.map((group) => (
          <section key={group.key} className="mb-12">
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              {group.heading}
            </h2>
            <p className="mt-2 text-sm text-slate-600">{group.note}</p>
            <div className="mt-4">
              {group.rows.map((row) => (
                <GrantRow key={row.id} row={row} today={today} />
              ))}
            </div>
            {group.truncated && (
              <p className="border-t border-slate-200 pt-4 text-sm text-slate-600">
                This list shows the closest deadlines. The full checked directory has more, and the
                match quiz reads all of it.
              </p>
            )}
          </section>
        ))}

        <section className="rounded-2xl bg-slate-50 p-6 sm:p-8">
          <h2 className="font-display text-xl font-bold text-slate-900">
            See the programs that fit your own business
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            Answer two questions about your trade and state. You get a real count of checked
            programs that fit you, and you can open any of them. No account needed.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <a
              href="/discover-profile"
              className="inline-flex items-center gap-2 rounded-full bg-[#062e2f] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-teal-800"
            >
              Take the grant match quiz
              <ArrowRight className="h-4 w-4" />
            </a>
            <a
              href="/?try=1"
              className="inline-flex items-center gap-2 rounded-full border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-800 transition hover:bg-white"
            >
              Browse the live directory
            </a>
          </div>
        </section>

        <section className="mt-10">
          <h2 className="font-display text-xl font-bold text-slate-900">More grant pages</h2>
          <ul className="mt-4 flex flex-wrap gap-2">
            {related.map((item) => (
              <li key={item.href}>
                <a
                  href={item.href}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-teal-600 hover:text-teal-800"
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-10 border-t border-slate-200 pt-6 text-xs leading-relaxed text-slate-500">
          <p className="flex items-start gap-2">
            <CalendarDays className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            We list a program only when the funder&apos;s page states an amount and a current
            window. Or it must say it takes applications on a rolling basis. Confirm every detail on
            the funder&apos;s page before you apply.
          </p>
          <p className="mt-2 flex items-start gap-2">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />A card that names a state,
            county or city is limited to that place. A card marked National accepts a small business
            anywhere in the United States.
          </p>
        </section>
      </div>
      <MarketingFooter />
    </div>
  );
}
