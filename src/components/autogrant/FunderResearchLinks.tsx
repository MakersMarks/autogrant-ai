import { funderResearchLinks } from "@/lib/grants/funder-research";
import { FunderIntelPanel } from "./FunderIntelPanel";

/**
 * Public-record research shortcuts for a funder. This is the free counterpart to
 * paid 990 intelligence: the links go to the public filings and award data, and
 * every note says what the source cannot prove.
 */
export function FunderResearchLinks({
  funderName,
  funderType,
  officialUrl,
}: {
  funderName: string;
  funderType?: string | null | undefined;
  officialUrl?: string | null | undefined;
}) {
  const links = funderResearchLinks({
    funderName,
    ...(funderType ? { funderType } : {}),
    ...(officialUrl ? { officialUrl } : {}),
  });
  if (links.length === 0) return null;

  return (
    <div className="space-y-1 rounded border border-slate-800 bg-slate-900/60 p-2">
      <p className="text-[11px] font-semibold text-slate-200">
        Funder research (public records, not a funder relationship)
      </p>
      <ul className="space-y-1.5">
        {links.map((link) => (
          <li key={link.label}>
            <a
              href={link.href}
              target="_blank"
              rel="noreferrer"
              className="text-[11px] text-emerald-300 underline underline-offset-2"
            >
              {link.label}
            </a>
            <span className="block text-[10px] leading-snug text-slate-500">{link.note}</span>
          </li>
        ))}
      </ul>
      {(funderType ?? "").toLowerCase() !== "government" && (
        <FunderIntelPanel
          funderName={funderName}
          autoLoad={["nonprofit", "private_foundation"].includes((funderType ?? "").toLowerCase())}
        />
      )}
    </div>
  );
}
