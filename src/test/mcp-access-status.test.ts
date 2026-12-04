import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { probeAgentConnectionStatus } from "@/lib/mcp/access-status.server";

const originalUrl = process.env["SUPABASE_URL"];

beforeEach(() => {
  process.env["SUPABASE_URL"] = "https://project.supabase.co/";
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (originalUrl === undefined) delete process.env["SUPABASE_URL"];
  else process.env["SUPABASE_URL"] = originalUrl;
});

describe("agent connection status", () => {
  it("reports connections as ready when the OAuth server metadata answers", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(probeAgentConnectionStatus()).resolves.toEqual({
      available: true,
      detail: "Agent connections are ready to authorize.",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://project.supabase.co/auth/v1/.well-known/oauth-authorization-server",
      expect.objectContaining({ headers: { accept: "application/json" } }),
    );
  });

  it("names a disabled OAuth server as the reason connections cannot finish", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ code: 404, msg: "OAuth server is disabled" }), {
            status: 404,
            headers: { "content-type": "application/json" },
          }),
      ),
    );

    const status = await probeAgentConnectionStatus();

    expect(status.available).toBe(false);
    expect(status.detail).toMatch(/OAuth server is disabled/);
  });

  it("does not claim availability when the OAuth service errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html>bad gateway</html>", { status: 502 })),
    );

    const status = await probeAgentConnectionStatus();

    expect(status.available).toBe(false);
    expect(status.detail).toMatch(/did not answer/);
  });

  it("explains an unreachable OAuth service", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );

    const status = await probeAgentConnectionStatus();

    expect(status.available).toBe(false);
    expect(status.detail).toMatch(/could not be reached/);
  });

  it("refuses to guess when the project is not configured", async () => {
    delete process.env["SUPABASE_URL"];

    await expect(probeAgentConnectionStatus()).resolves.toEqual({
      available: false,
      detail: "The account connection is not configured yet.",
    });
  });
});
