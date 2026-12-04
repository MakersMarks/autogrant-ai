import { describe, expect, it } from "vitest";

import { oauthReturnPath } from "@/lib/oauth-return-path";

describe("oauthReturnPath", () => {
  it("keeps a same-origin path with its query and hash", () => {
    expect(oauthReturnPath("/.lovable/oauth/consent?authorization_id=abc#step")).toBe(
      "/.lovable/oauth/consent?authorization_id=abc#step",
    );
  });

  it.each([
    "https://evil.example/mcp",
    "//evil.example/mcp",
    "http://evil.example/",
    "/\\evil.example",
    "javascript:alert(1)",
    "",
    undefined,
    null,
    42,
  ])("sends %s back to the workspace", (value) => {
    expect(oauthReturnPath(value)).toBe("/");
  });
});
