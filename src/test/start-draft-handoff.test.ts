import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  PENDING_GRANT_KEY,
  clearPendingGrant,
  clearStartDraftFromUrl,
  currentReturnPath,
  grantIdFromStartDraftSearch,
  loadPendingGrant,
  returnAfterPasswordSignIn,
  safeSameOriginNextPath,
  savePendingGrant,
  startDraftStage,
  stripStartDraftParams,
} from "@/lib/start-draft-handoff";

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("pending Start Draft grant", () => {
  it("saves the full grant id and draft flag, then loads it back", () => {
    expect(savePendingGrant("  grant-alpha  ")).toBe(true);
    expect(window.localStorage.getItem(PENDING_GRANT_KEY)).toContain("grant-alpha");
    expect(loadPendingGrant()).toMatchObject({ grantId: "grant-alpha", draft: 1 });
  });

  it("clears the pending grant only when clearPendingGrant is called", () => {
    savePendingGrant("grant-alpha");
    clearPendingGrant();
    expect(loadPendingGrant()).toBeNull();
  });

  it("ignores an empty, broken, or non-draft record", () => {
    expect(loadPendingGrant()).toBeNull();
    window.localStorage.setItem(PENDING_GRANT_KEY, "{");
    expect(loadPendingGrant()).toBeNull();
    window.localStorage.setItem(
      PENDING_GRANT_KEY,
      JSON.stringify({ grantId: "grant-alpha", draft: 0 }),
    );
    expect(loadPendingGrant()).toBeNull();
    expect(savePendingGrant("   ")).toBe(false);
  });

  it("reads a Start Draft URL and ignores a plain grant URL", () => {
    expect(grantIdFromStartDraftSearch("?grant=grant-alpha&draft=1")).toBe("grant-alpha");
    expect(grantIdFromStartDraftSearch("?grant=grant-alpha&draft=1&test=1")).toBe("grant-alpha");
    expect(grantIdFromStartDraftSearch("?grant=grant-alpha")).toBeNull();
    expect(grantIdFromStartDraftSearch("?draft=1")).toBeNull();
  });

  it("keeps unrelated query flags when removing the handoff parameters", () => {
    expect(stripStartDraftParams("?grant=grant-alpha&draft=1&test=1")).toBe("?test=1");
    expect(stripStartDraftParams("?test=1&grant=grant-alpha&draft=1&try=1")).toBe("?test=1&try=1");
    expect(stripStartDraftParams("")).toBe("");
    window.history.replaceState(null, "", "/?grant=grant-alpha&draft=1&test=1#top");
    clearStartDraftFromUrl();
    expect(window.location.pathname).toBe("/");
    expect(window.location.search).toBe("?test=1");
    expect(window.location.hash).toBe("#top");
  });

  it("reads the current relative return path with its query", () => {
    window.history.replaceState(null, "", "/?grant=grant-alpha&draft=1&test=1");
    expect(currentReturnPath()).toBe("/?grant=grant-alpha&draft=1&test=1");
  });
});

describe("same-origin return path", () => {
  it("keeps a safe relative Start Draft path", () => {
    expect(safeSameOriginNextPath("/?grant=grant-alpha&draft=1&test=1", "https://app.test")).toBe(
      "/?grant=grant-alpha&draft=1&test=1",
    );
    expect(safeSameOriginNextPath("/onboarding#step-2", "https://app.test")).toBe(
      "/onboarding#step-2",
    );
  });

  it.each([
    "https://evil.test/steal",
    "//evil.test/steal",
    "/\\evil.test/steal",
    "javascript:alert(1)",
    "",
  ])("rejects a cross-origin or malformed return path: %s", (value) => {
    expect(safeSameOriginNextPath(value, "https://app.test")).toBe("/");
  });

  it("returns to the path after a password sign-in and stays put on /", () => {
    const assign = vi.fn();
    returnAfterPasswordSignIn("/?grant=grant-alpha&draft=1&test=1", assign);
    expect(assign).toHaveBeenCalledWith("/?grant=grant-alpha&draft=1&test=1");
    assign.mockClear();
    returnAfterPasswordSignIn("/", assign);
    expect(assign).not.toHaveBeenCalled();
  });
});

describe("Start Draft stage", () => {
  it("opens immediately for a complete profile", () => {
    expect(
      startDraftStage({
        hasGrant: true,
        onboardingOpen: false,
        missingProfileFields: 0,
        eligibilityBlocked: false,
      }),
    ).toBe("open");
  });

  it("waits while onboarding is open for a new account", () => {
    expect(
      startDraftStage({
        hasGrant: true,
        onboardingOpen: true,
        missingProfileFields: 3,
        eligibilityBlocked: false,
      }),
    ).toBe("onboarding");
  });

  it("sends an incomplete profile to Profile and keeps the grant pending", () => {
    expect(
      startDraftStage({
        hasGrant: true,
        onboardingOpen: false,
        missingProfileFields: 2,
        eligibilityBlocked: false,
      }),
    ).toBe("profile");
  });

  it("refuses a blocked grant", () => {
    expect(
      startDraftStage({
        hasGrant: true,
        onboardingOpen: false,
        missingProfileFields: 0,
        eligibilityBlocked: true,
      }),
    ).toBe("blocked");
  });

  it("ignores a request with no grant", () => {
    expect(
      startDraftStage({
        hasGrant: false,
        onboardingOpen: false,
        missingProfileFields: 0,
        eligibilityBlocked: false,
      }),
    ).toBe("none");
  });
});
