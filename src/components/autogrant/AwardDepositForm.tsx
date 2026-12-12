import { useState } from "react";
import {
  AWARD_EVIDENCE_LABEL,
  checkAwardEvidence,
  parseRecordedAmount,
  type AwardEvidenceResult,
} from "@/lib/funding";

export type AwardDepositInput = {
  amount: number;
  sourceLabel: string;
  evidenceText: string;
  evidenceResult: AwardEvidenceResult;
  receipt: string;
};

/**
 * Records money a founder actually received.
 *
 * The founder types the amount and, when they have it, pastes the award email
 * or letter. AutoGrant checks one thing only: does that amount appear in the
 * text they pasted? It never contacts the funder or a bank, and the label says
 * so. A record with no text stays "self-reported".
 */
export function AwardDepositForm({ onRecord }: { onRecord: (input: AwardDepositInput) => void }) {
  const [amount, setAmount] = useState("");
  const [source, setSource] = useState("");
  const [awardText, setAwardText] = useState("");
  const [receipt, setReceipt] = useState("");

  const value = parseRecordedAmount(amount);
  const check = checkAwardEvidence(value, awardText);
  const canSave = value > 0 && source.trim().length > 0;

  return (
    <div className="rounded-lg border border-teal-800 bg-[#062e2f] p-3 space-y-2 text-xs">
      <p className="font-semibold text-teal-100">Record money you received</p>
      <p className="text-teal-100/60">
        Paste the award email or letter. AutoGrant checks that the amount appears in it. It does not
        contact the funder or your bank.
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block space-y-1">
          <span>Amount received ($)</span>
          <input
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            inputMode="decimal"
            placeholder="2500"
            className="w-full rounded border border-teal-800 bg-[#0b3d3a] px-2 py-1.5 font-mono text-teal-100"
          />
        </label>
        <label className="block space-y-1">
          <span>Funder or programme</span>
          <input
            value={source}
            onChange={(event) => setSource(event.target.value)}
            placeholder="Choose Iowa Value-Added Grant"
            className="w-full rounded border border-teal-800 bg-[#0b3d3a] px-2 py-1.5 text-teal-100"
          />
        </label>
      </div>
      <label className="block space-y-1">
        <span>Award email or letter (paste the text)</span>
        <textarea
          value={awardText}
          onChange={(event) => setAwardText(event.target.value)}
          rows={3}
          maxLength={4000}
          placeholder="Paste the message that names the amount."
          className="w-full rounded border border-teal-800 bg-[#0b3d3a] px-2 py-1.5 text-teal-100"
        />
      </label>
      <label className="block space-y-1">
        <span>Confirmation or receipt number (optional)</span>
        <input
          value={receipt}
          onChange={(event) => setReceipt(event.target.value.slice(0, 80))}
          className="w-full rounded border border-teal-800 bg-[#0b3d3a] px-2 py-1.5 text-teal-100"
        />
      </label>
      <p
        className={
          check.result === "matches"
            ? "text-teal-300"
            : check.result === "no-text"
              ? "text-teal-100/60"
              : "text-amber-300"
        }
      >
        {value > 0 ? AWARD_EVIDENCE_LABEL[check.result] : "Enter the amount you received."}
        {check.result === "differs" && check.found.length
          ? ` (found $${check.found[0]!.toLocaleString()})`
          : ""}
      </p>
      <button
        type="button"
        disabled={!canSave}
        onClick={() => {
          onRecord({
            amount: value,
            sourceLabel: source.trim(),
            evidenceText: awardText.trim().slice(0, 2000),
            evidenceResult: check.result,
            receipt: receipt.trim(),
          });
          setAmount("");
          setSource("");
          setAwardText("");
          setReceipt("");
        }}
        className="rounded bg-teal-700 px-3 py-1.5 font-semibold text-white disabled:opacity-50"
      >
        Save award
      </button>
    </div>
  );
}
