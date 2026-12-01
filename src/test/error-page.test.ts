import { describe, expect, it } from "vitest";
import { describeLoadError, renderErrorPage } from "@/lib/error-page";

describe("load error copy", () => {
  it("names the missing Supabase configuration instead of a generic failure", () => {
    const copy = describeLoadError(
      new Error(
        "Missing Supabase environment variable(s): SUPABASE_URL. Connect Supabase in Lovable Cloud.",
      ),
    );

    expect(copy.title).toBe("This deployment is missing its Supabase configuration");
    expect(copy.message).toContain("VITE_SUPABASE_URL");
    expect(copy.message).toContain("VITE_SUPABASE_PUBLISHABLE_KEY");
    expect(copy.message).toContain("SUPABASE_PUBLISHABLE_KEY");
    expect(copy.message).not.toMatch(/something went wrong/i);
  });

  it("keeps the generic copy for an unrelated failure", () => {
    expect(describeLoadError(new Error("boom"))).toEqual({
      title: "This page didn't load",
      message: "Something went wrong on our end. You can try refreshing or head back home.",
    });
  });

  it("treats a missing or non-error value as the generic failure", () => {
    expect(describeLoadError(undefined).title).toBe("This page didn't load");
    expect(describeLoadError({ status: 500 }).title).toBe("This page didn't load");
    expect(describeLoadError("Missing Supabase environment variable(s): X").title).toBe(
      "This deployment is missing its Supabase configuration",
    );
  });

  it("renders the configuration page with the actionable copy", () => {
    const html = renderErrorPage(new Error("Missing Supabase environment variable(s): X."));

    expect(html).toContain("<h1>This deployment is missing its Supabase configuration</h1>");
    expect(html).toContain("VITE_SUPABASE_URL");
    expect(html).not.toContain("Something went wrong on our end");
  });

  it("does not echo an arbitrary error message into the page", () => {
    const html = renderErrorPage(new Error("<script>alert(1)</script>"));

    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("This page didn't load");
  });
});
