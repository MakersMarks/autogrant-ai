import { describe, expect, it } from "vitest";
import { authCallbackMessage, parseAuthCallback } from "@/lib/auth/callback";

describe("parseAuthCallback", () => {
  it("returns none for an ordinary page load", () => {
    expect(parseAuthCallback("", "")).toEqual({ kind: "none" });
    expect(parseAuthCallback("?signin=1", "#trust")).toEqual({ kind: "none" });
  });

  it("reads an implicit-flow session from the fragment", () => {
    expect(
      parseAuthCallback("", "#access_token=a&refresh_token=r&expires_in=3600&type=signup"),
    ).toEqual({ kind: "session", accessToken: "a", refreshToken: "r" });
  });

  it("reads a PKCE code from the query string", () => {
    expect(parseAuthCallback("?code=abc&sb=", "")).toEqual({ kind: "code", code: "abc" });
  });

  it("reads a provider error from either the query or the fragment", () => {
    expect(
      parseAuthCallback("?error=access_denied&error_description=User+denied+access", ""),
    ).toEqual({ kind: "error", code: "access_denied", description: "User denied access" });
    expect(
      parseAuthCallback("", "#error=bad_oauth_state&error_description=State+is+invalid"),
    ).toEqual({ kind: "error", code: "bad_oauth_state", description: "State is invalid" });
  });

  it("does not mistake an error for a session", () => {
    expect(parseAuthCallback("?error=bad_oauth_state", "#access_token=a&refresh_token=r")).toEqual({
      kind: "error",
      code: "bad_oauth_state",
      description: "",
    });
  });
});

describe("authCallbackMessage", () => {
  it("explains a canceled sign-in without leaking provider detail", () => {
    expect(authCallbackMessage("access_denied", "User denied access")).toContain("canceled");
  });

  it("tells the user what to do when the attempt expired", () => {
    expect(authCallbackMessage("bad_oauth_state", "")).toContain("same tab");
  });

  it("falls back to the provider description for unknown errors", () => {
    expect(authCallbackMessage("server_error", "provider is unavailable")).toBe(
      "Sign-in couldn't finish: provider is unavailable",
    );
  });
});
