import { it, expect, vi, afterEach } from "vitest";
import { webcrypto } from "node:crypto";
afterEach(() => {
  vi.unstubAllGlobals();
});
import { completePackageDocument, resumeKey, validatePlan } from "@/lib/drafting/draft-integrity";
import { cleanEvidenceForDraft } from "@/lib/ai/proposal-policy";
import {
  assertSectionCharacterLimit,
  buildSectionRequest,
  parseSectionBody,
  planSections,
} from "@/lib/drafting/section-plan";
import { replaceUngroundedFigures } from "@/lib/drafting/figure-grounding";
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
  expect(
    await resumeKey("user|grant", undefined, [{ ...plan[0]!, maxCharacters: 500 }], request),
  ).not.toBe(key);
});

it.each([500, 2000])("requires and enforces a %i-character answer body", (maxCharacters) => {
  const [section] = planSections("portal_answers", [
    { title: "How will you use the award?", maxCharacters },
  ]);
  const requestWithCap = buildSectionRequest({ ...request, plan: [section!] }, section!);
  expect(requestWithCap.prompt).toContain(`at most ${maxCharacters} characters, including spaces`);
  const exact = "a".repeat(maxCharacters - 2) + "🌱";
  expect(parseSectionBody(`## ${section!.title}\n\n${exact}`, section!)).toBe(exact);
  expect(() => parseSectionBody(exact + "a", section!, { rejectOverCharacterLimit: true })).toThrow(
    `The funder allows ${maxCharacters}.`,
  );
});

it("checks the limit again when grounding expands an unsupported figure", () => {
  const section = { idx: 0, title: "Use of funds", maxCharacters: 500 };
  const atLimit = "We will spend $7. " + "a".repeat(482);
  const body = parseSectionBody(atLimit, section);
  expect(body).toHaveLength(500);
  const grounded = replaceUngroundedFigures(body, [request.prompt]);
  expect(grounded.text).toContain("[$X,XXX]");
  expect(() => assertSectionCharacterLimit(section, grounded.text)).toThrow(
    "The funder allows 500",
  );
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
