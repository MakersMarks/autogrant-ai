import { it, expect, vi, afterEach } from "vitest";
import { webcrypto } from "node:crypto";
afterEach(() => {
  vi.unstubAllGlobals();
});
import {
  completePackageDocument,
  evidenceResumePrompt,
  resumeKey,
  validatePlan,
} from "@/lib/drafting/draft-integrity";
import { cleanEvidenceForDraft } from "@/lib/ai/proposal-policy";
const plan = [{ idx: 0, title: "Need", maxWords: 100 }];
const request = { system: "rules", prompt: "founder evidence" };
it("resumes identical inputs only and keeps facts out of the key", async () => {
  vi.stubGlobal("crypto", webcrypto);
  const key = await resumeKey("user|grant", undefined, plan, request);
  expect(key).toMatch(/^v2-[0-9a-f]{64}$/);
  expect(await resumeKey("user|grant", undefined, plan, request)).toBe(key);
  expect(await resumeKey("user|grant", "other", plan, request)).not.toBe(key);
  expect(await resumeKey("user|grant", undefined, plan, { ...request, prompt: "edited" })).not.toBe(
    key,
  );
  expect(
    await resumeKey("user|grant", undefined, [{ idx: 0, title: "Need", maxWords: 90 }], request),
  ).not.toBe(key);
});
it("rejects a wrong heading or index even when the count matches", () => {
  expect(() => validatePlan(plan, [{ idx: 0, heading: "Need" }])).not.toThrow();
  expect(() => validatePlan(plan, [{ idx: 0, heading: "Budget" }])).toThrow();
  expect(() => validatePlan(plan, [{ idx: 1, heading: "Need" }])).toThrow();
});
it("completes all 40 allowed sections", async () => {
  let i = 0;
  const r = await completePackageDocument(async () => ({
    done: ++i === 40,
    total: 40,
    drafted: Array.from({ length: i }, () => "section"),
  }));
  expect(r.drafted).toHaveLength(40);
});
it("stops safely when progress stalls", async () => {
  let calls = 0;
  await expect(
    completePackageDocument(async () => {
      calls++;
      return { done: false, total: 3, drafted: ["Need"] };
    }),
  ).rejects.toThrow("paused");
  expect(calls).toBe(2);
});
it("does not treat AI prose as supporting evidence", () => {
  const docs = cleanEvidenceForDraft([
    { name: "prior", categoryTag: "generated", text: "We created 500 jobs." },
    { name: "records", text: "We hired three people." },
  ]);
  expect(docs.map((d) => d.name)).toEqual(["records"]);
});

it("keeps the resume identity stable for variable OCR and changes it when the file changes", () => {
  const prompt = (text: string) =>
    JSON.stringify({ vaultEvidence: [{ documentId: "proof", text }], activeIntake: "Founder" });
  const original = new Map([["proof", "fingerprint-a"]]);
  const replacement = new Map([["proof", "fingerprint-b"]]);
  expect(evidenceResumePrompt(prompt("OCR A"), original)).toBe(
    evidenceResumePrompt(prompt("OCR B"), original),
  );
  expect(evidenceResumePrompt(prompt("OCR A"), original)).not.toBe(
    evidenceResumePrompt(prompt("OCR A"), replacement),
  );
});
