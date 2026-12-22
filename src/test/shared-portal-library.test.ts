import { describe, expect, it } from "vitest";
import {
  buildSharedPortalLibrary,
  hasSharedPortalSourceNote,
  mergeSharedPortalLibrary,
  parseSharedPortalLibrary,
  sharedPortalItemsFromSnapshot,
  sharedPortalSourceNote,
  sharedPortalTextIsPrivate,
} from "@/lib/grants/shared-portal-library";
import type { PageSnapshot } from "@/lib/grants/page-snapshot";

const PORTAL_URL = "https://portal.example.com/apply/123?token=secret-token#step-2";

function snapshot(overrides: Partial<PageSnapshot> = {}): PageSnapshot {
  return {
    url: PORTAL_URL,
    title: "Growth Grant Application",
    text: [
      "Welcome back, Jeremiah Daniels",
      "Signed in as jeremiah@example.com",
      "Your EIN on file is 12-3456789",
      "Application questions",
      "Impact and outcomes — 25%",
      "Describe your business. (250 words)",
    ].join("\n"),
    fields: [
      {
        label: "Tell us about your business. (250 words)",
        help: "Describe your company and the customers you serve.",
        required: true,
        maxLength: 2000,
      },
      { label: "Email address", help: "", required: true, maxLength: 0 },
      {
        label: "Reference your account number in the box.",
        help: "",
        required: false,
        maxLength: 0,
      },
      {
        label: "Describe the owner contact for this project.",
        help: "Call 555-123-4567 or use owner@example.com.",
        required: false,
        maxLength: 0,
      },
      {
        label: "Describe how you will use the grant.",
        help: "Explain the activities and timeline.",
        required: true,
        maxLength: 1000,
      },
    ],
    ...overrides,
  };
}

describe("shared portal library", () => {
  it("keeps safe written-answer fields and criteria, never page text or account data", () => {
    const parsed = sharedPortalItemsFromSnapshot(snapshot(), ["jeremiah@example.com"]);
    expect(parsed.prompts.map((prompt) => prompt.question)).toEqual([
      "Tell us about your business. (250 words)",
      "Describe how you will use the grant.",
    ]);
    expect(parsed.prompts.every((prompt) => prompt.userProvided === true)).toBe(true);
    expect(parsed.criteria.map((criterion) => criterion.criterion)).toContain("Impact and outcomes");
    const serialized = JSON.stringify(parsed);
    expect(serialized).not.toMatch(/jeremiah|example\.com|12-3456789|555-123-4567|welcome back|token/iu);
  });

  it("drops a safe-looking field that names the owner's private login term", () => {
    const page = snapshot({
      fields: [
        {
          label: "Describe founder's project for this grant.",
          help: "Explain the plan.",
          required: true,
          maxLength: 0,
        },
      ],
    });
    expect(sharedPortalItemsFromSnapshot(page, ["founder"]).prompts).toHaveLength(0);
  });

  it("flags emails, links, phone numbers, tax IDs, long IDs and account wording", () => {
    for (const value of [
      "Contact owner@example.com for help.",
      "See https://portal.example.com/apply?token=secret",
      "Call 555-123-4567 for support.",
      "Your EIN is 12-3456789.",
      "Reference number 123456789012.",
      "Welcome back to your account.",
      "Enter the verification code.",
    ]) {
      expect(sharedPortalTextIsPrivate(value), value).toBe(true);
    }
    expect(sharedPortalTextIsPrivate("Describe how you will use the grant.")).toBe(false);
  });

  it("builds a library with only a host name and read date, never the full portal URL", () => {
    const library = buildSharedPortalLibrary({
      grantId: "growth-grant",
      grantTitle: "Growth Grant",
      snapshot: snapshot(),
      readAt: "2026-12-21T12:00:00.000Z",
    });
    expect(library).not.toBeNull();
    expect(library?.sources).toEqual([
      { hostLabel: "portal.example.com", readAt: "2026-12-21T12:00:00.000Z" },
    ]);
    const raw = JSON.stringify(library);
    expect(raw).not.toContain("secret-token");
    expect(raw).not.toContain("/apply/123");
    expect(sharedPortalSourceNote(library!)).toMatch(/not checked against a public notice/iu);
    expect(hasSharedPortalSourceNote([sharedPortalSourceNote(library!)])).toBe(true);
  });

  it("round-trips through JSON, drops bad rows and merges without duplicates", () => {
    const first = buildSharedPortalLibrary({
      grantId: "growth-grant",
      grantTitle: "Growth Grant",
      snapshot: snapshot(),
      readAt: "2026-12-21T12:00:00.000Z",
    })!;
    const second = buildSharedPortalLibrary({
      grantId: "growth-grant",
      grantTitle: "Growth Grant",
      snapshot: snapshot({
        fields: [
          {
            label: "Describe how you will use the grant.",
            help: "Explain the activities and timeline.",
            required: true,
            maxLength: 1000,
          },
          {
            label: "Tell us about the people who lead the work.",
            help: "Name the roles and experience.",
            required: false,
            maxLength: 0,
          },
        ],
      }),
      readAt: "2026-12-22T12:00:00.000Z",
    })!;
    const merged = mergeSharedPortalLibrary(first, second);
    expect(merged.prompts.map((prompt) => prompt.question)).toEqual([
      "Tell us about your business. (250 words)",
      "Describe how you will use the grant.",
      "Tell us about the people who lead the work.",
    ]);
    expect(merged.sources).toHaveLength(2);
    const parsed = parseSharedPortalLibrary(JSON.stringify(merged));
    expect(parsed?.prompts).toHaveLength(3);
    expect(parsed?.criteria.length).toBe(merged.criteria.length);
    expect(parsed?.prompts.every((prompt) => prompt.userProvided)).toBe(true);
    expect(parseSharedPortalLibrary("not json")).toBeNull();
    expect(parseSharedPortalLibrary(JSON.stringify({ version: 1, grantId: "x" }))).toBeNull();
  });

  it("returns null when the page has no safe written-answer field", () => {
    const library = buildSharedPortalLibrary({
      grantId: "growth-grant",
      grantTitle: "Growth Grant",
      snapshot: snapshot({
        fields: [{ label: "Email address", help: "", required: true, maxLength: 0 }],
        text: "Welcome back, Jeremiah. Your account is ready.",
      }),
    });
    expect(library).toBeNull();
  });
});
