#!/usr/bin/env node
// Ask the deployed draft function which Gemini models its key can actually call.
//
// Listing models costs no tokens and no daily requests, so the default run is
// free. `--probe` adds one tiny generation per candidate, in the order that would
// change capacity (Gemma and the flash-lite models first), and stops at the first
// 429 — run it as the first request after the allowance resets, before anything
// else spends a section.
//
// Needs SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and a signed-in test account:
//   PROBE_EMAIL=... PROBE_PASSWORD=... node scripts/probe-gemini-models.mjs [--probe]
const url = (process.env.SUPABASE_URL ?? "").replace(/\/+$/u, "");
const publishable = process.env.SUPABASE_PUBLISHABLE_KEY ?? "";
const email = process.env.PROBE_EMAIL ?? "";
const password = process.env.PROBE_PASSWORD ?? "";
const probe = process.argv.includes("--probe");

if (!url || !publishable || !email || !password) {
  console.error(
    "Set SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, PROBE_EMAIL and PROBE_PASSWORD first.",
  );
  process.exitCode = 2;
} else {
  const tokenResponse = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: publishable, "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const token = await tokenResponse.json().catch(() => null);
  if (!tokenResponse.ok || !token?.access_token) {
    console.error(`Sign-in failed: ${tokenResponse.status} ${JSON.stringify(token).slice(0, 200)}`);
    process.exitCode = 1;
  } else {
    const response = await fetch(`${url}/functions/v1/draft-section`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token.access_token}`,
        apikey: publishable,
        "content-type": "application/json",
      },
      body: JSON.stringify({ action: "diagnose", probe }),
    });
    const payload = await response.json().catch(() => null);
    console.log(JSON.stringify(payload, null, 2));
    const answers = (payload?.probe ?? []).filter((entry) => entry.status === 200);
    if (probe) {
      console.log(
        answers.length
          ? `\n${answers.length} model(s) answered: ${answers.map((entry) => entry.model).join(", ")}`
          : "\nNo model answered — the allowance is spent or the key cannot write.",
      );
      if (!answers.length) process.exitCode = 1;
    }
  }
}
