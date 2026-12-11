import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";

import type { Grant } from "@/lib/grants";
import type { FunderHistoryLookup } from "@/lib/grants/funder-history";
import { lookupFunderHistory } from "@/lib/grants/funder-history.functions";

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

function funderTypeFor(grant: Grant): string {
  if (/\[(?:federal|state|local)\]/i.test(grant.tier)) return "government";
  if (/\[corporate\]/i.test(grant.tier)) return "corporate";
  if (/\[foundation\]/i.test(grant.tier)) return "private_foundation";
  return "nonprofit";
}

/**
 * Funder history, fetched on the server while the applicant stays in AutoGrant.
 * Candid runs when the owner has a key. Without a key, or after a Candid
 * failure, the free IRS 990-PF record runs. There are no links, no fields and
 * no "mark this done" action. A missing or ambiguous funder name never becomes
 * an invented grant.
 */
export function FunderHistoryPanel({ grant }: { grant: Grant }) {
  const lookup = useServerFn(lookupFunderHistory);
  const lookupRef = useRef(lookup);
  const [result, setResult] = useState<FunderHistoryLookup | null>(null);
  const [loading, setLoading] = useState(true);
  const funder = grant.funder;
  const funderType = funderTypeFor(grant);

  useEffect(() => {
    lookupRef.current = lookup;
  }, [lookup]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setResult(null);
    lookupRef
      .current({ data: { funderName: funder, funderType } })
      .then((value) => {
        if (live) setResult(value);
      })
      .catch(() => {
        if (live) {
          setResult({
            status: "unavailable",
            reason:
              "Funder history could not be checked. AutoGrant will retry when you reopen this tab.",
          });
        }
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [funder, funderType]);

  const grants = result?.status === "ok" ? result.grants : [];
  const amounts = grants
    .map((item) => item.amountUsd)
    .filter((value): value is number => value !== null);
  const minAmount = amounts.length ? Math.min(...amounts) : null;
  const maxAmount = amounts.length ? Math.max(...amounts) : null;

  return (
    <section className="space-y-4">
      <div>
        <h4 className="text-sm font-bold">Funder history</h4>
        <p className="mt-1 text-xs text-muted-foreground">
          AutoGrant uses Candid only when the owner has a key. Otherwise, or if Candid cannot
          answer, it uses free IRS 990-PF records. Private foundations file that form; companies and
          government agencies do not. You do not need to open another site, copy a record, or enter
          anything. This is a historical record, not a current deadline or a promise of funding.
        </p>
      </div>

      {loading && (
        <div className="rounded-xl border border-border bg-background p-4">
          <p role="status" className="text-xs text-muted-foreground">
            AutoGrant is checking public grant records…
          </p>
        </div>
      )}

      {!loading && result?.status === "ok" && (
        <div className="space-y-3">
          <div className="rounded-xl border border-border bg-background p-4">
            <p className="text-sm font-semibold">
              Grant history from {result.source === "candid" ? "Candid" : "IRS Form 990-PF filings"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {result.totalMatched} matching {result.source === "irs_990pf" ? "paid " : ""}grant row
              {result.totalMatched === 1 ? "" : "s"} for {result.funderName || grant.funder} in this
              lookup. Checked {result.checkedOn}.
            </p>
            <p className="mt-2 text-[11px] text-muted-foreground">
              {result.source === "candid"
                ? "Source: Candid."
                : "Source: IRS Form 990-PF, via DataDawn's open 990 database. Free public record."}
            </p>
            <dl className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Latest reported year</dt>
                <dd className="font-semibold">{grants[0]?.year || "Not stated"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Reported award range</dt>
                <dd className="font-semibold">
                  {minAmount !== null && maxAmount !== null
                    ? minAmount === maxAmount
                      ? money.format(minAmount)
                      : `${money.format(minAmount)}–${money.format(maxAmount)}`
                    : "Amounts were not stated in these rows"}
                </dd>
              </div>
            </dl>
          </div>

          <ul className="space-y-2">
            {grants.slice(0, 8).map((item, index) => (
              <li
                key={`${item.recipient}-${item.year}-${index}`}
                className="rounded-xl border border-border bg-background p-3"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-xs font-semibold">{item.recipient}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {item.year || "Year not stated"} ·{" "}
                    {item.amountUsd !== null ? money.format(item.amountUsd) : "Amount not stated"}
                  </p>
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {item.purpose || "Purpose not stated"}
                  {item.recipientLocation ? ` · ${item.recipientLocation}` : ""}
                </p>
              </li>
            ))}
          </ul>
          {grants.length > 8 && (
            <p className="text-[11px] text-muted-foreground">
              Showing the 8 most recent of {grants.length} matching rows returned.
            </p>
          )}
        </div>
      )}

      {!loading && result?.status === "not_applicable" && (
        <div className="rounded-xl border border-border bg-background p-4">
          <p className="text-sm font-semibold">No 990-PF grant list for this funder</p>
          <p className="mt-1 text-xs text-muted-foreground">{result.reason}</p>
        </div>
      )}

      {!loading && result && result.status !== "ok" && result.status !== "not_applicable" && (
        <div className="rounded-xl border border-border bg-background p-4">
          <p className="text-xs text-muted-foreground">{result.reason}</p>
        </div>
      )}
    </section>
  );
}
