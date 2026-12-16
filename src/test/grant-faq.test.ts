import { describe, expect, it } from "vitest";
import {
  GRANT_FAQ_ENTRIES,
  GRANT_HELP_PROTOCOL,
  formatGrantFaqPrompt,
  grantFaqForQuery,
} from "@/lib/grants/grant-faq";
import { documentHelp } from "@/lib/grants/document-advice";
import { hardSentences } from "@/lib/plain-language";

describe("grant FAQ knowledge", () => {
  it("answers the main grant questions with a matching note", () => {
    const cases: Array<[string, string]> = [
      ["Do I need SAM.gov or a UEI to apply for a federal grant?", "sam-uei-registration"],
      ["Can I use a fiscal sponsor to apply?", "fiscal-sponsor"],
      ["What is the de minimis indirect cost rate?", "indirect-costs"],
      ["When do I need a single audit?", "single-audit"],
      ["What time is the grant deadline?", "deadline-time"],
      ["How can I spot a grant scam?", "grant-scam"],
      ["Will an AI detector flag my grant?", "ai-detector"],
      ["How do I make my grant sound human, not like AI?", "sound-human"],
      ["Does the SBA give grants to start a small business?", "sba-grants"],
      ["What financial documents do I need for a grant?", "financial-docs"],
      ["How does AutoGrant keep my grant writing human?", "how-autogrant-human"],
      ["Do I have to pay back a grant?", "grant-repay"],
      ["Can I use AI to write my grant?", "ai-allowed"],
      ["Do I need a license to braid hair or open a salon in Iowa?", "iowa-hair-license"],
      ["Does the Awesome Foundation grant fit an Iowa founder?", "awesome-foundation-iowa"],
      ["Is the Verizon Small Business Digital Ready grant open?", "verizon-digital-ready"],
    ];
    for (const [query, expectedId] of cases) {
      const matches = grantFaqForQuery(query, 6);
      expect(matches.map((item) => item.id)).toContain(expectedId);
    }
  });

  it("keeps every FAQ note at a ninth-grade reading level", () => {
    const problems = GRANT_FAQ_ENTRIES.flatMap((entry) =>
      hardSentences(`${entry.question} ${entry.answer} ${entry.followUp} ${entry.lookUp}`, {
        maxGrade: 9,
        maxWords: 22,
      }).map((item) => `${entry.id}: ${item.sentence} (grade ${item.grade}, ${item.words} words)`),
    );
    expect(problems).toEqual([]);
  });

  it("gives every note a follow-up and uses only https sources", () => {
    for (const entry of GRANT_FAQ_ENTRIES) {
      expect(entry.followUp.trim().length).toBeGreaterThan(8);
      for (const source of entry.sources) expect(source).toMatch(/^https:\/\//u);
    }
  });

  it("formats matched notes with sources and a follow-up", () => {
    const note = formatGrantFaqPrompt(grantFaqForQuery("Do I need SAM.gov or a UEI?", 2));
    expect(note).toContain("Answer:");
    expect(note).toContain("Ask next if needed:");
    expect(note).toContain("https://");
    expect(GRANT_HELP_PROTOCOL).toMatch(/search_grant_faq/u);
    expect(GRANT_HELP_PROTOCOL).toMatch(/reconfirm/iu);
    expect(GRANT_HELP_PROTOCOL).toMatch(/Never ask the same question again/iu);
    expect(GRANT_HELP_PROTOCOL).toMatch(/full URL/iu);
    expect(GRANT_HELP_PROTOCOL).toMatch(/Vault/iu);
  });

  it("gives verified Iowa hair license facts and denies the 300-hour myth", () => {
    const entry = GRANT_FAQ_ENTRIES.find((item) => item.id === "iowa-hair-license");
    expect(entry?.answer).toContain("1,550 hours");
    expect(entry?.answer).toContain("$60");
    expect(entry?.answer).toMatch(/does not have a 300-hour braiding license/iu);
    expect(entry?.answer).toMatch(/free sign-up with the state/iu);
    expect(entry?.sources.join(" ")).toContain("dial.iowa.gov/licenses/barbering-cosmetology");
  });

  it("says Awesome has no listed Iowa chapter and Verizon has no open round", () => {
    const awesome = GRANT_FAQ_ENTRIES.find((item) => item.id === "awesome-foundation-iowa");
    expect(awesome?.answer).toMatch(/No Iowa chapter was listed/iu);
    expect(awesome?.answer).toContain("December 16, 2026");
    const verizon = GRANT_FAQ_ENTRIES.find((item) => item.id === "verizon-digital-ready");
    expect(verizon?.answer).toMatch(/No open Verizon Small Business Digital Ready grant/iu);
    expect(verizon?.answer).toMatch(/December 7, 2026/iu);
  });

  it("gives official links and an alternative for missing W-9 and EIN files", () => {
    const w9 = documentHelp("w9");
    expect(w9?.links[0]?.url).toBe("https://www.irs.gov/forms-pubs/about-form-w-9");
    expect(w9?.alternative).toMatch(/W-9/iu);
    const ein = documentHelp("ein_letter");
    expect(ein?.links[0]?.url).toContain("irs.gov");
    expect(ein?.alternative).toMatch(/W-9/iu);
  });
});
