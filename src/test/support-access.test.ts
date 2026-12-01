import { describe, expect, it } from "vitest";
import {
  canRequestSupportStatus,
  isSupportApplicationStatus,
  normalizeSupportEmail,
  parseSupportApplicationStatus,
  parseSupportStatusRequest,
  supportGrantMatches,
  supportProfilePatch,
  SUPPORT_PROFILE_FIELDS,
} from "../lib/support-access";

describe("support access", () => {
  it("normalizes an owner's saved support email", () => {
    expect(normalizeSupportEmail("  Help@Example.com ")).toBe("help@example.com");
    expect(normalizeSupportEmail(null)).toBe("");
    expect(normalizeSupportEmail(123)).toBe("");
  });

  it("only allows the exact granted email", () => {
    expect(supportGrantMatches("Help@Example.com", "help@example.com")).toBe(true);
    expect(supportGrantMatches("help@example.com", "other@example.com")).toBe(false);
    expect(supportGrantMatches("", "")).toBe(false);
    expect(supportGrantMatches("help@example.com", null)).toBe(false);
  });

  it("recognizes the application statuses used by the tracker", () => {
    expect(isSupportApplicationStatus("submitted")).toBe(true);
    expect(isSupportApplicationStatus("awarded")).toBe(true);
    expect(isSupportApplicationStatus("deleted")).toBe(false);
  });

  it("keeps a submission confirmation intact when reading an application", () => {
    expect(parseSupportApplicationStatus("submitted::APP-12345")).toEqual({
      status: "submitted",
      confirmation: "APP-12345",
    });
    expect(parseSupportApplicationStatus("Awarded")).toEqual({
      status: "awarded",
      confirmation: "",
    });
    expect(parseSupportApplicationStatus("something-new::receipt")).toEqual({
      status: "draft",
      confirmation: "receipt",
    });
  });

  it("only permits owner-approved post-submission status requests", () => {
    expect(canRequestSupportStatus("submitted::APP-1", "under_review")).toBe(true);
    expect(canRequestSupportStatus("submitted", "awarded")).toBe(true);
    expect(canRequestSupportStatus("under_review::APP-1", "not_selected")).toBe(true);
    expect(canRequestSupportStatus("draft", "under_review")).toBe(false);
    expect(canRequestSupportStatus("submitted", "submission_ready")).toBe(false);
  });

  it("parses a pending status request defensively", () => {
    expect(
      parseSupportStatusRequest({
        applicationId: "application-1",
        applicationName: "Community Grant",
        nextStatus: "under_review",
        requestedBy: "help@example.com",
        requestedAt: "2026-12-01T00:00:00.000Z",
      }),
    ).toMatchObject({ nextStatus: "under_review" });
    expect(parseSupportStatusRequest({ nextStatus: "draft" })).toBeNull();
    expect(parseSupportStatusRequest("not-an-object")).toBeNull();
  });

  it("builds a profile patch from an allowlist and drops unapproved fields", () => {
    const patch = supportProfilePatch({
      project_name: "Bright Path",
      funding_goal: "25000",
      sector_code: "BC",
      id: "attacker-controlled-id",
      user_id: "someone-else",
      voice_sample: "private writing",
      unexpected: "nope",
    });

    expect(patch).toEqual({
      project_name: "Bright Path",
      funding_goal: "25000",
      sector_code: "BC",
    });
    expect(Object.keys(patch).every((key) => SUPPORT_PROFILE_FIELDS.includes(key as never))).toBe(
      true,
    );
  });

  it("does not turn non-string values into profile edits", () => {
    expect(supportProfilePatch({ project_name: 42, industry: null })).toEqual({});
  });
});
