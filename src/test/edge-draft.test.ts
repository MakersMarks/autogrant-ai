import { describe, expect, it } from "vitest";
import { draftJobOnEdge } from "@/lib/drafting/edge-draft";

/** A fake Edge function that reports one section per call, then completes. */
function fakeEdge(total: number, failAt = -1) {
  let call = 0;
  return async () => {
    call += 1;
    if (call === failAt)
      return new Response(
        JSON.stringify({ error: "OPENROUTER_API_KEY is not set for this function." }),
        { status: 502 },
      );
    const done = Math.min(call, total);
    return new Response(
      JSON.stringify({
        status: done >= total ? "complete" : "waiting",
        drafted: done,
        remaining: total - done,
      }),
      { status: 200 },
    );
  };
}

const base = {
  jobId: "job-1",
  authorization: "Bearer user-token",
  supabaseUrl: "https://project.supabase.co",
  publishableKey: "sb_publishable_test",
};

describe("draftJobOnEdge", () => {
  it("keeps calling until the job is complete", async () => {
    const outcome = await draftJobOnEdge({
      ...base,
      fetchImpl: fakeEdge(3) as unknown as typeof fetch,
    });
    expect(outcome).toEqual({ status: "complete", drafted: 3, remaining: 0 });
  });

  it("stops and returns the last progress when the call budget runs out", async () => {
    const outcome = await draftJobOnEdge({
      ...base,
      fetchImpl: fakeEdge(20) as unknown as typeof fetch,
      maxCalls: 2,
    });
    expect(outcome.status).toBe("waiting");
    expect(outcome.drafted).toBe(2);
  });

  it("surfaces the function's own error instead of a bare status", async () => {
    await expect(
      draftJobOnEdge({ ...base, fetchImpl: fakeEdge(3, 1) as unknown as typeof fetch }),
    ).rejects.toThrow("OPENROUTER_API_KEY is not set");
  });
});
