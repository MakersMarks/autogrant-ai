import { describe, expect, it } from "vitest";
import {
  PAGE_SNAPSHOT_MARKER,
  isPageSnapshot,
  pageSnapshotQuestions,
  parsePageSnapshot,
  snapshotLooksSignedOut,
  snapshotSourceNote,
} from "@/lib/grants/page-snapshot";
import {
  READER_BOOKMARKLET_SOURCE,
  readerBookmarkletUrl,
} from "@/lib/grants/reader-bookmarklet";
import { mergePortalQuestions } from "@/lib/grants/portal-questions";
import { portalOnlyRequirements } from "@/lib/ai/rfp-parser";

function snapshotText(payload: Record<string, unknown>): string {
  return `${PAGE_SNAPSHOT_MARKER}\n${JSON.stringify(payload)}`;
}

const SIGNED_IN_PAGE = {
  url: "https://portal.example.com/apply/123",
  title: "Growth Grant Application",
  text: [
    "Growth Grant Application",
    "Mission statement",
    "Tell us about your business. (250 words)",
    "Describe how you will use the grant funds. (500 characters)",
    "What is your email address?",
  ].join("\n"),
  fields: [
    { label: "Mission statement", help: "Limit 300 characters", required: true, maxLength: 300 },
    { label: "Your full name", help: "", required: true, maxLength: 120 },
    { label: "Search", help: "", required: false, maxLength: 0 },
  ],
};

describe("signed-in page snapshot", () => {
  it("reads textarea labels and page questions, and skips profile fields", () => {
    expect(isPageSnapshot(snapshotText(SIGNED_IN_PAGE))).toBe(true);
    const snapshot = parsePageSnapshot(snapshotText(SIGNED_IN_PAGE));
    expect(snapshot).not.toBeNull();
    const parsed = pageSnapshotQuestions(snapshot!);
    expect(parsed.prompts.map((prompt) => prompt.question)).toEqual([
      "Mission statement",
      "Tell us about your business.",
      "Describe how you will use the grant funds.",
    ]);
    expect(parsed.prompts[0]?.maxCharacters).toBe(300);
    expect(parsed.prompts[1]?.maxWords).toBe(250);
    expect(parsed.prompts[2]?.maxCharacters).toBe(500);
    expect(parsed.prompts.every((prompt) => prompt.userProvided)).toBe(true);
  });

  it("keeps a merged copy partial and marks the source page", () => {
    const snapshot = parsePageSnapshot(snapshotText(SIGNED_IN_PAGE))!;
    const base = portalOnlyRequirements({
      grantId: "gated-1",
      grantTitle: "Growth Grant",
      note: "The funder portal needs a sign-in.",
    });
    const merged = mergePortalQuestions(base, pageSnapshotQuestions(snapshot));
    expect(merged.addedPrompts).toBe(3);
    expect(merged.requirements.extractionStatus).toBe("partial");
    expect(merged.requirements.extractedPrompts?.every((prompt) => prompt.userProvided)).toBe(true);
    expect(merged.requirements.dossierState).not.toBe("verified");
    expect(snapshotSourceNote(snapshot)).toContain("https://portal.example.com/apply/123");
    expect(snapshotSourceNote(snapshot)).toMatch(/not checked against a public notice/iu);
  });

  it("refuses text that is not a reader copy or has a non-web address", () => {
    expect(parsePageSnapshot("1. Describe your business.")).toBeNull();
    expect(parsePageSnapshot(`${PAGE_SNAPSHOT_MARKER}\n{`)).toBeNull();
    expect(
      parsePageSnapshot(
        snapshotText({ ...SIGNED_IN_PAGE, url: "javascript:alert(1)" }),
      ),
    ).toBeNull();
    expect(parsePageSnapshot(snapshotText({ url: "https://a.example", text: "", fields: [] }))).toBeNull();
  });

  it("spots a copy that still shows a sign-in screen and no form field", () => {
    const login = parsePageSnapshot(
      snapshotText({
        url: "https://portal.example.com/login",
        title: "Sign in",
        text: "Welcome back. Sign in to continue.",
        fields: [],
      }),
    )!;
    expect(pageSnapshotQuestions(login).prompts).toEqual([]);
    expect(snapshotLooksSignedOut(login)).toBe(true);

    const form = parsePageSnapshot(snapshotText(SIGNED_IN_PAGE))!;
    expect(snapshotLooksSignedOut(form)).toBe(false);
  });

  it("builds a bookmarklet that runs the reader and decodes to the same source", () => {
    expect(() => new Function(READER_BOOKMARKLET_SOURCE)).not.toThrow();
    const url = readerBookmarkletUrl();
    expect(url.startsWith("javascript:")).toBe(true);
    expect(decodeURIComponent(url.slice("javascript:".length))).toBe(READER_BOOKMARKLET_SOURCE);
    expect(READER_BOOKMARKLET_SOURCE).not.toMatch(/document\.cookie/u);
  });
});
