import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { SECURITY_HEADERS, withSecurityHeaders } from "@/lib/security-headers";

const originalSupabaseUrl = process.env["SUPABASE_URL"];

afterEach(() => {
  if (originalSupabaseUrl === undefined) delete process.env["SUPABASE_URL"];
  else process.env["SUPABASE_URL"] = originalSupabaseUrl;
});

describe("Worker security headers", () => {
  it("adds every hardening header and keeps the body intact", async () => {
    const wrapped = withSecurityHeaders(
      new Response("hello", { status: 200, headers: { "content-type": "text/plain" } }),
    );

    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      expect(wrapped.headers.get(name)).toBe(value);
    }
    expect(wrapped.headers.get("content-type")).toBe("text/plain");
    expect(wrapped.status).toBe(200);
    expect(await wrapped.text()).toBe("hello");
  });

  it("does not overwrite a header the handler already chose", () => {
    const wrapped = withSecurityHeaders(
      new Response("x", { status: 200, headers: { "referrer-policy": "no-referrer" } }),
    );

    expect(wrapped.headers.get("referrer-policy")).toBe("no-referrer");
    expect(wrapped.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("still stamps headers on a bodyless response", () => {
    const wrapped = withSecurityHeaders(new Response(null, { status: 304 }));

    expect(wrapped.status).toBe(304);
    expect(wrapped.headers.get("strict-transport-security")).toContain("max-age=31536000");
  });

  it("keeps public/_headers in step with the headers the Worker sets", () => {
    // Static assets never reach the Worker, so the same list is declared twice:
    // once in SECURITY_HEADERS and once in public/_headers. This fails on drift.
    const file = readFileSync(join(process.cwd(), "public", "_headers"), "utf8");
    const blocks: { pattern: string; headers: Record<string, string> }[] = [];
    let current: { pattern: string; headers: Record<string, string> } | undefined;

    for (const raw of file.split("\n")) {
      if (!raw.trim() || raw.startsWith("#")) continue;
      if (!raw.startsWith(" ")) {
        current = { pattern: raw.trim(), headers: {} };
        blocks.push(current);
        continue;
      }
      if (!current) continue;
      const separator = raw.indexOf(":");
      if (separator === -1) continue;
      current.headers[raw.slice(0, separator).trim()] = raw.slice(separator + 1).trim();
    }

    expect(blocks.find((block) => block.pattern === "/*")?.headers).toEqual(SECURITY_HEADERS);

    // A later block can override these headers for a path, so none may restate
    // one with a different value.
    for (const block of blocks) {
      if (block.pattern === "/*") continue;
      for (const name of Object.keys(SECURITY_HEADERS)) {
        expect(block.headers).not.toHaveProperty(name);
      }
    }
  });

  it("allows the configured Supabase origin, and only that, in report-only connect-src", () => {
    process.env["SUPABASE_URL"] = "https://project.supabase.co/";
    const withSupabase = withSecurityHeaders(new Response("x"));
    const policy = withSupabase.headers.get("content-security-policy-report-only") ?? "";

    expect(policy).toContain(
      "connect-src 'self' https://project.supabase.co wss://project.supabase.co",
    );
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).not.toContain("default-src *");

    delete process.env["SUPABASE_URL"];
    const withoutSupabase = new Response("x");
    const bare =
      withSecurityHeaders(withoutSupabase).headers.get("content-security-policy-report-only") ?? "";

    expect(bare).toContain("connect-src 'self'");
    expect(bare).not.toContain("supabase.co");
  });
});
