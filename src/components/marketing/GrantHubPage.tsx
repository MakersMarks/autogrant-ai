import { ArrowRight } from "lucide-react";
import { MarketingFooter, MarketingHeader } from "@/components/marketing/MarketingChrome";
import { JsonLd } from "@/components/marketing/JsonLd";
import {
  checkedLabel,
  closeLabel,
  eligibilityLine,
  regionLabel,
  restrictionLine,
} from "@/lib/grants/preview-fit";
import {
  deadlineRepeatText,
  deadlineTimeText,
  resolveDeadlineDetail,
} from "@/lib/grants/deadline-detail";
import {
  funderIdentityText,
  hasFunderIdentity,
  resolveGrantFunderIdentity,
} from "@/lib/grants/funder-identity";
import type { HubGroup } from "@/lib/grants/public-hubs";
import { snapshotCheckedDate } from "@/lib/grants/public-directory-snapshot";
import type { PreviewProgram } from "@/lib/grants/preview-ranking";
import { pageGraph } from "@/lib/seo";
import { GrantSeasonNotice } from "@/components/marketing/GrantSeasonNotice";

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
  const deadlineDetail = resolveDeadlineDetail({
    text: row.deadline_text,
    closeDate: row.close_date,
    stored: row.deadline_detail,
    today,
  });
  const deadlineTime = deadlineTimeText(deadlineDetail);
  const deadlineRepeat = deadlineRepeatText(deadlineDetail);
  const funderIdentity = resolveGrantFunderIdentity(row, { funderType: null, tier: null });
  const closingText = closeLabel(row.close_date, today, row.is_rolling === true, deadlineDetail);
  const showDeadlineTime = Boolean(
    deadlineTime && !closingText.includes(deadlineDetail.time ?? "__no_time__"),
  );
  return (
    <article className="border-t border-forest/10 py-5 first:border-t-0 first:pt-0 last:pb-0">
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-between sm:gap-6">
        <div className="min-w-0">
          <h3 className="font-headline text-lg font-semibold leading-snug text-forest">
            {row.source_url ? (
              <a
                href={row.source_url}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex min-h-11 items-center underline decoration-brass/50 decoration-1 underline-offset-4 hover:decoration-brass sm:min-h-0"
              >
                {row.title}
              </a>
            ) : (
              row.title
            )}
          </h3>
          <p className="mt-1 text-xs text-slate-600">
            {hasFunderIdentity(funderIdentity)
              ? funderIdentityText(funderIdentity)
              : row.funder_name || "Funder on record"}
          </p>
          <p className="text-xs text-slate-600">{regionLabel(row)}</p>
          <p className="mt-2 text-sm text-slate-700">{eligibilityLine(row)}</p>
          {restriction && (
            <p className="mt-1.5 text-xs font-semibold text-amber-800">{restriction}</p>
          )}
        </div>
        <div className="shrink-0 sm:w-52 sm:text-right">
          <p className="inline-flex rounded-full bg-brass-soft px-2.5 py-1 text-xs font-semibold text-brass-ink">
            {moneyText(row)}
          </p>
          <p className="mt-1.5 text-xs text-slate-600">{closingText}</p>
          {showDeadlineTime && (
            <p className="mt-1 text-xs text-slate-600">{`Deadline time: ${deadlineTime}`}</p>
          )}
          {deadlineRepeat && <p className="mt-1 text-[11px] text-slate-500">{deadlineRepeat}</p>}
          <p className="mt-1 text-[11px] text-slate-500">{checkedLabel(row.checked_on)}</p>
        </div>
      </div>
      {(row.source_url || row.apply_url) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs sm:mt-3">
          {row.source_url && (
            <a
              href={row.source_url}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex min-h-11 items-center rounded-full border border-forest/15 bg-white px-3 py-1.5 font-semibold text-forest transition hover:border-brass hover:bg-brass-soft sm:min-h-0"
            >
              Program page
            </a>
          )}
          {row.apply_url && (
            <a
              href={row.apply_url}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex min-h-11 items-center rounded-full bg-forest px-3 py-1.5 font-semibold text-white transition hover:bg-forest-hover sm:min-h-0"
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
  checkedDate = snapshotCheckedDate(),
  related,
}: GrantHubPageProps) {
  return (
    <div className="min-h-screen bg-paper text-forest">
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
      <main id="main-content">
        <section className="ag-hero-glow border-b border-brass/50 bg-forest text-white">
          <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16">
            <nav aria-label="Breadcrumb" className="text-xs text-brass-pale/85">
              <a href="/" className="transition hover:text-white">
                Home
              </a>
              <span className="mx-2 text-white/40">/</span>
              <a href="/grants" className="transition hover:text-white">
                Grants
              </a>
            </nav>
            <p className="mt-5 w-fit rounded-full border border-brass/40 bg-white/5 px-2.5 py-1 font-headline text-[10px] font-semibold uppercase tracking-[0.16em] text-brass-pale">
              Checked grants
            </p>
            <h1 className="mt-3 text-balance font-headline text-3xl font-bold tracking-[-0.015em] sm:text-5xl">
              {heading}
            </h1>
            <div className="mt-5 h-1 w-14 rounded-full bg-brass" aria-hidden />
            <p className="mt-5 max-w-2xl text-sm leading-relaxed text-white/75 sm:text-base">
              {intro}
            </p>
            <p className="mt-4 inline-flex rounded-full border border-brass/40 bg-white/5 px-3 py-1 text-xs font-medium text-brass-pale">
              Directory checked {dateText(checkedDate)}.
            </p>
          </div>
        </section>

        <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 sm:py-14">
          <GrantSeasonNotice className="mb-8" />
          {groups.map((group) => (
            <section
              key={group.key}
              className="mb-8 rounded-2xl border border-forest/10 bg-white p-5 shadow-[0_20px_45px_-34px_rgba(10,46,35,0.55)] sm:p-7"
            >
              <div className="flex items-center gap-2.5">
                <span className="h-5 w-1 rounded-full bg-brass" aria-hidden="true" />
                <h2 className="font-headline text-2xl font-semibold tracking-[-0.01em] text-forest">
                  {group.heading}
                </h2>
              </div>
              <div className="mt-4">
                {group.rows.map((row) => (
                  <GrantRow key={row.id} row={row} today={today} />
                ))}
              </div>
              {group.truncated && (
                <p className="mt-4 rounded-xl border border-brass/30 bg-brass-soft/60 p-3.5 text-sm text-slate-700">
                  More programs are open to any small business. The match quiz ranks the full list
                  for your trade and state.
                </p>
              )}
            </section>
          ))}

          <section className="ag-hero-glow mb-8 flex flex-col gap-5 rounded-2xl border border-brass/40 bg-forest p-6 text-white shadow-[0_24px_55px_-36px_rgba(10,46,35,0.8)] sm:flex-row sm:items-center sm:justify-between sm:p-8">
            <div>
              <h2 className="font-headline text-xl font-semibold text-white">
                Match this list to your business
              </h2>
              <p className="mt-1.5 max-w-xl text-sm text-white/75">
                Answer two questions about your trade and state to see the programs that fit you.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-3">
              <a
                href="/discover-profile"
                className="ag-arrow-trigger inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg bg-paper px-5 py-2.5 text-sm font-bold text-forest transition hover:bg-white"
              >
                Take the quiz
                <span className="ag-arrow" aria-hidden="true">
                  <ArrowRight />
                  <ArrowRight />
                </span>
              </a>
              <a
                href="/?try=1"
                className="inline-flex min-h-[48px] items-center justify-center rounded-lg border border-white/30 px-5 py-2.5 text-sm font-semibold text-white transition hover:border-brass-pale"
              >
                Browse the directory
              </a>
            </div>
          </section>

          <section className="rounded-2xl border border-forest/10 bg-white p-5 shadow-[0_20px_45px_-34px_rgba(10,46,35,0.55)] sm:p-6">
            <h2 className="font-headline text-xl font-semibold text-forest">More grant pages</h2>
            <ul className="mt-4 flex flex-wrap gap-2">
              {related.map((item) => (
                <li key={item.href}>
                  <a
                    href={item.href}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-forest/15 bg-paper px-3 py-1.5 text-xs font-semibold text-forest transition hover:border-brass hover:bg-brass-soft sm:min-h-0"
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </section>

          <section className="mt-6 border-l-2 border-brass pl-4 text-xs leading-relaxed text-slate-600">
            <p>
              Funder pages change. Confirm the amount, deadline and place rules on the funder&apos;s
              page before you apply. A limited program names the state, county or city it serves.
            </p>
          </section>
        </div>
      </main>
      <MarketingFooter />
    </div>
  );
}
