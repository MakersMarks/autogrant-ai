import { useEffect, useState } from "react";

import type { AnalyticsEvent } from "@/lib/analytics/events";
import { loadLearning, setLearningRule } from "@/lib/analytics/learning.functions";
import { learningReport, LEARNING_MIN_DRAFTS, type LearningItem } from "@/lib/analytics/learning";

const card =
  "rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5";

type Loader = () => Promise<{
  ok: boolean;
  approvedIds: string[];
  approvedAt?: Record<string, string>;
  reason: string;
}>;
type Decider = (input: {
  data: { ruleId: string; approved: boolean };
}) => Promise<{ ok: boolean; approvedIds: string[]; reason: string }>;

const load: Loader = loadLearning as unknown as Loader;
const decide: Decider = setLearningRule as unknown as Decider;

/**
 * Owner-approved writing rules. Each rule is fixed and reviewed. The owner
 * reads the evidence, the proposed change, and the reason, then says yes or no.
 * A yes is saved on the owner account and reaches the next draft. Nothing here
 * changes a rule by itself. A founder cannot approve a rule.
 */
export function LearningPanel({ events }: { events: readonly AnalyticsEvent[] }) {
  const [approvedIds, setApprovedIds] = useState<string[]>([]);
  const [approvedAt, setApprovedAt] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void load()
      .then((result) => {
        if (!active) return;
        if (!result.ok) setError(result.reason);
        setApprovedIds(result.approvedIds);
        setApprovedAt(result.approvedAt ?? {});
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setError("The saved decisions could not be read.");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const items: LearningItem[] = learningReport(events, approvedIds, approvedAt);

  const answer = async (item: LearningItem, approved: boolean) => {
    setBusy(item.id);
    setError("");
    try {
      const result = await decide({ data: { ruleId: item.id, approved } });
      if (!result.ok) setError(result.reason);
      setApprovedIds(result.approvedIds);
    } catch {
      setError("The decision could not be saved.");
    } finally {
      setBusy("");
    }
  };

  return (
    <section className={card} aria-label="Owner-approved writing rules">
      <h2 className="text-sm font-bold text-slate-900">Owner-approved writing rules</h2>
      <p className="mt-0.5 text-[11px] text-slate-500">
        Counts from your drafts, saved edits and regenerations, and the one fixed change each finding
        suggests. Nothing changes until you say yes. A founder cannot approve a rule.
      </p>
      {error ? (
        <p role="alert" className="mt-2 text-xs text-red-700">
          {error}
        </p>
      ) : null}
      {loading ? (
        <p className="mt-2 text-xs text-slate-500">Reading your saved decisions…</p>
      ) : items.length === 0 ? (
        <p className="mt-2 text-xs text-slate-500">
          Nothing to report yet. Draft or edit a package, and the findings will appear here.
        </p>
      ) : (
        <ul className="mt-3 space-y-3">
          {items.map((item) => (
            <li key={item.id} className="rounded-xl border border-slate-200 p-3">
              <p className="text-xs font-semibold text-slate-900">{item.learned}</p>
              <p className="mt-1 text-xs text-slate-700">
                <span className="font-semibold">Wants to change:</span> {item.change}.
              </p>
              <p className="mt-1 text-xs text-slate-600">
                <span className="font-semibold">Why:</span> {item.why}
              </p>
              {item.status === "approved" ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                    Approved. The next draft uses it.
                  </span>
                  {item.proof ? (
                    <p className="w-full text-[11px] text-slate-600">
                      <span className="font-semibold">Result check:</span> {item.proof.summary}
                    </p>
                  ) : null}
                  <button
                    type="button"
                    disabled={busy === item.id}
                    onClick={() => void answer(item, false)}
                    className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700 disabled:opacity-50"
                  >
                    Turn this rule off
                  </button>
                </div>
              ) : item.status === "waiting" ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                    Waiting for your yes
                  </span>
                  <button
                    type="button"
                    disabled={busy === item.id}
                    onClick={() => void answer(item, true)}
                    className="rounded-lg bg-slate-900 px-3 py-1 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    Yes, apply this rule
                  </button>
                  <button
                    type="button"
                    disabled={busy === item.id}
                    onClick={() => void answer(item, false)}
                    className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700 disabled:opacity-50"
                  >
                    No
                  </button>
                </div>
              ) : (
                <p className="mt-2 text-[11px] text-slate-500">
                  Still collecting. It needs {LEARNING_MIN_DRAFTS} drafts with this finding before
                  it asks you.
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
