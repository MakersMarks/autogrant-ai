import { describe, expect, it } from "vitest";
import { httpsRedirectUrl } from "@/lib/https-redirect";

describe("HTTPS redirect", () => {
  it("sends a public HTTP address to the same HTTPS page with its query", () => {
    expect(httpsRedirectUrl("http://autogrant.example/grants?q=auto")).toBe(
      "https://autogrant.example/grants?q=auto",
    );
  });

  it("leaves HTTPS and local dev addresses alone", () => {
    expect(httpsRedirectUrl("https://autogrant.example/")).toBeNull();
    expect(httpsRedirectUrl("http://localhost:3000/")).toBeNull();
    expect(httpsRedirectUrl("http://127.0.0.1:3000/")).toBeNull();
    expect(httpsRedirectUrl("not a url")).toBeNull();
  });
});
