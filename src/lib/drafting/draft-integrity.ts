type Heading = {
  idx: number;
  title: string;
  maxWords?: number;
  maxCharacters?: number;
  maxPages?: number;
  targetWords?: number;
  sharePercent?: number;
  matchedCriteria?: Array<{ criterion: string; weightPercent?: number }>;
};

// Hash the exact writer inputs. Do not put founder text or evidence into a query filter.
export async function resumeKey(
  identity: string,
  applicationId: string | undefined,
  plan: Heading[],
  request: { system: string; prompt: string },
) {
  const source = JSON.stringify([
    identity,
    applicationId ?? null,
    plan.map((s) => [
      s.idx,
      s.title,
      s.maxWords,
      s.maxCharacters,
      s.maxPages,
      s.targetWords,
      s.sharePercent,
      s.matchedCriteria,
    ]),
    request.system,
    request.prompt,
  ]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(source));
  return (
    "v2-" + Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, "0")).join("")
  );
}

export function validatePlan(plan: Heading[], rows: { idx: number; heading: string }[]) {
  if (
    !plan.length ||
    plan.length !== rows.length ||
    plan.some((p, i) => p.idx !== i || rows[i]?.idx !== i || rows[i]?.heading !== p.title)
  ) {
    throw new Error(
      "The saved sections do not match this outline. Your previous work is still saved. Check the section headings before trying again.",
    );
  }
}

// The service writes one section per invocation. Stop on a live lease rather
// than issuing repeated requests while another writer is processing it.
export async function completePackageDocument<
  T extends { done: boolean; total: number; drafted: unknown[] },
>(step: () => Promise<T>) {
  let previous = -1;
  let total = 0;
  for (let i = 0; i < 40; i++) {
    const update = await step();
    const count = update.drafted.length;
    if (
      !Number.isInteger(update.total) ||
      update.total < 1 ||
      update.total > 40 ||
      (total && total !== update.total) ||
      count > update.total ||
      update.done !== (count === update.total)
    ) {
      throw new Error(
        "Draft progress does not match the outline. Reopen the application to check the saved sections.",
      );
    }
    if (update.done) return update;
    if (count <= previous || !count) break;
    previous = count;
    total = update.total;
  }
  throw new Error(
    "Drafting paused. Wait for the current section to finish, then continue from the saved sections.",
  );
}
