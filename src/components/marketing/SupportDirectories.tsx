import { ArrowUpRight } from "lucide-react";
import raw from "@/data/support-directories.json";

/**
 * Free help that is not money.
 *
 * MBDA business centers, SBA resource partners and district offices give advice
 * and training, not awards. They stay in their own list so a founder never reads
 * one as a grant match. Each row carries the official link and the date it was
 * read, the same rules the grant directory follows.
 */
export type SupportDirectoryEntry = {
  id: string;
  name: string;
  provider: string;
  what: string;
  who: string;
  cost: string;
  url: string;
  checkedOn: string;
};

const file = raw as { updatedAt: string; entries: SupportDirectoryEntry[] };

export const supportDirectories: SupportDirectoryEntry[] = file.entries;
export const supportDirectoriesUpdatedAt: string = file.updatedAt;

export function SupportDirectoryList() {
  return (
    <ul className="mt-8 grid gap-4 sm:grid-cols-2">
      {supportDirectories.map((entry) => (
        <li
          key={entry.id}
          className="flex flex-col rounded-xl border border-slate-200 bg-white p-5"
        >
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-teal-700">
            {entry.provider}
          </p>
          <h3 className="mt-1.5 font-display text-base font-bold text-slate-900">{entry.name}</h3>
          <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600">{entry.what}</p>
          <p className="mt-3 text-xs text-slate-500">Who it helps: {entry.who}</p>
          <p className="text-xs font-semibold text-teal-800">Cost: {entry.cost}</p>
          <a
            href={entry.url}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-teal-800 underline underline-offset-4"
          >
            Find help near you
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
          </a>
        </li>
      ))}
    </ul>
  );
}
