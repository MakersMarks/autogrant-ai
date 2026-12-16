/**
 * Ask the Supabase Edge Function to keep writing a draft job until it is done.
 *
 * The Worker cannot generate a whole document in one request — Cloudflare kills
 * it with error 1102 partway through — so the writing happens in the function,
 * which commits one section at a time. Each call here is cheap for the Worker:
 * it waits on the network instead of burning CPU.
 */
export type EdgeDraftOutcome = {
  status: "complete" | "waiting";
  drafted: number;
  remaining: number;
};

export async function draftJobOnEdge(input: {
  jobId: string;
  authorization: string;
  supabaseUrl: string;
  publishableKey: string;
  fetchImpl?: typeof fetch;
  /** Enough calls to finish a long document even when a section is retried. */
  maxCalls?: number;
}): Promise<EdgeDraftOutcome> {
  const doFetch = input.fetchImpl ?? fetch;
  if (!input.supabaseUrl || !input.publishableKey)
    throw new Error("Drafting is not configured for this deployment.");

  let last: EdgeDraftOutcome = { status: "waiting", drafted: 0, remaining: 0 };
  const maxCalls = input.maxCalls ?? 16;
  for (let call = 0; call < maxCalls; call += 1) {
    const response = await doFetch(`${input.supabaseUrl}/functions/v1/draft-section`, {
      method: "POST",
      headers: {
        authorization: input.authorization,
        apikey: input.publishableKey,
        "content-type": "application/json",
      },
      body: JSON.stringify({ jobId: input.jobId }),
    });
    const payload = (await response.json().catch(() => null)) as {
      status?: unknown;
      drafted?: unknown;
      remaining?: unknown;
      error?: unknown;
    } | null;
    if (!response.ok) {
      const message =
        typeof payload?.error === "string" && payload.error
          ? payload.error
          : `The drafting service answered ${response.status}.`;
      throw new Error(message);
    }
    last = {
      status: payload?.status === "complete" ? "complete" : "waiting",
      drafted: typeof payload?.drafted === "number" ? payload.drafted : last.drafted,
      remaining: typeof payload?.remaining === "number" ? payload.remaining : last.remaining,
    };
    if (last.status === "complete") return last;
  }
  return last;
}
