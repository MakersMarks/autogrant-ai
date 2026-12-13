import { describe, expect, it } from "vitest";
import { legacyRedirectTarget } from "@/lib/legacy-redirects";

describe("legacy redirects", () => {
  it("sends the removed pricing page home, with or without a trailing slash", () => {
    expect(legacyRedirectTarget("/pricing")).toBe("/");
    expect(legacyRedirectTarget("/pricing/")).toBe("/");
    expect(legacyRedirectTarget("/Pricing")).toBe("/");
  });

  it("sends the retired landing page home, with or without a trailing slash", () => {
    expect(legacyRedirectTarget("/landing")).toBe("/");
    expect(legacyRedirectTarget("/landing/")).toBe("/");
    expect(legacyRedirectTarget("/Landing")).toBe("/");
  });

  it("leaves every current path alone", () => {
    expect(legacyRedirectTarget("/")).toBeNull();
    expect(legacyRedirectTarget("/trust")).toBeNull();
    expect(legacyRedirectTarget("/discover-profile")).toBeNull();
    expect(legacyRedirectTarget("/pricing/more")).toBeNull();
    expect(legacyRedirectTarget("/landing/more")).toBeNull();
  });
});
