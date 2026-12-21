import { describe, expect, it } from "vitest";
import {
  DEFAULT_LEASE_MS,
  completedBodies,
  leaseIsLive,
  nextClaimable,
  runDraftJob,
  type DraftLedgerStore,
  type LedgerSection,
} from "@/lib/drafting/job-ledger";
import {
  assembleNarrative,
  buildSectionRepairRequest,
  buildSectionRequest,
  draftJobKey,
  parseSectionBody,
  planSections,
} from "@/lib/drafting/section-plan";

function section(overrides: Partial<LedgerSection> = {}): LedgerSection {
  return {
    id: `s-${overrides.idx ?? 0}`,
    idx: 0,
    heading: "Statement of Need",
    status: "pending",
    content: null,
    leaseOwner: null,
    leaseExpiresAt: null,
    model: null,
    ...overrides,
  };
}

const NOW = Date.parse("2026-12-05T12:00:00.000Z");

describe("section plan", () => {
  it("keeps the notice's sections and limits in order", () => {
    expect(
      planSections("portal_answers", [
        { title: "Elevator Pitch", maxWords: 100 },
        { title: "Impact", maxWords: 250, maxCharacters: 1200, maxPages: 1 },
      ]),
    ).toEqual([
      { idx: 0, title: "Elevator Pitch", maxWords: 100 },
      { idx: 1, title: "Impact", maxWords: 250, maxCharacters: 1200, maxPages: 1 },
    ]);
  });

  it("falls back to the document's own sections when the notice supplies none", () => {
    const plan = planSections("letter_of_inquiry");
    expect(plan.map((item) => item.title)).toEqual([
      "Organization & Mission",
      "Need & Proposed Work",
      "Expected Results",
      "Funding Request & Next Step",
    ]);
    expect(plan.every((item, index) => item.idx === index)).toBe(true);
  });

  it("identifies a job by applicant, document and program so a retry resumes it", () => {
    const key = draftJobKey({ userId: "u1", type: "institutional", grantId: "g1", title: "X" });
    expect(key).toBe(
      draftJobKey({ userId: "u1", type: "institutional", grantId: "g1", title: "X" }),
    );
    expect(key).not.toBe(
      draftJobKey({ userId: "u1", type: "institutional", grantId: "g2", title: "X" }),
    );
    expect(
      draftJobKey({ userId: "u1", type: "institutional", grantId: "", title: "Fallback" }),
    ).toContain("Fallback");
  });
});

describe("per-section prompt", () => {
  const manifest = {
    system: "SYSTEM RULES",
    prompt: '{"grant":{"title":"Grow Iowa"}}',
    plan: planSections("letter_of_inquiry"),
  };

  it("asks for exactly one section of the frozen outline", () => {
    const request = buildSectionRequest(manifest, manifest.plan[1]!);
    expect(request.system).toBe("SYSTEM RULES");
    expect(request.prompt).toContain('Write only section 2 of 4: "Need & Proposed Work"');
    expect(request.prompt).toContain("4. Funding Request & Next Step");
    expect(request.prompt).toContain("## Need & Proposed Work");
    expect(request.prompt).not.toContain("ALREADY WRITTEN");
  });

  it("carries word limits and the sections already written for voice continuity", () => {
    const plan = planSections("portal_answers");
    const request = buildSectionRequest({ ...manifest, plan }, plan[1]!, [
      { title: "Elevator Pitch", body: "We repair commercial ovens in Des Moines." },
    ]);
    expect(request.prompt).toContain("at most 250 words");
    expect(request.prompt).toContain("ALREADY WRITTEN BY THIS APPLICANT");
    expect(request.prompt).toContain("We repair commercial ovens in Des Moines.");
    expect(request.prompt).toContain("Do not repeat or contradict it");
  });

  it("carries the playbook word target, share and matched criteria into the section request", () => {
    const planned = planSections("portal_answers", [
      {
        title: "Community Need",
        maxWords: 600,
        targetWords: 480,
        sharePercent: 30,
        matchedCriteria: [{ criterion: "Community Need", weightPercent: 40 }],
      },
    ])[0]!;
    expect(planned).toEqual({
      idx: 0,
      title: "Community Need",
      maxWords: 600,
      targetWords: 480,
      sharePercent: 30,
      matchedCriteria: [{ criterion: "Community Need", weightPercent: 40 }],
    });
    const request = buildSectionRequest({ system: "SYSTEM RULES", prompt: "{}", plan: [planned] }, planned);
    expect(request.prompt).toContain("Rubric-weighted word target: 480 words (30% of the whole word budget)");
    expect(request.prompt).toContain("Community Need (40%)");
    expect(request.prompt).toContain("square-bracket placeholder");
    expect(buildSectionRepairRequest(request, "bracketed placeholder").prompt).toContain(
      "REWRITE REQUIRED: bracketed placeholder",
    );
  });
});

describe("section parsing", () => {
  it("accepts a heading echo, a numbered heading, or the body alone", () => {
    const planned = planSections("letter_of_inquiry")[0]!;
    expect(parseSectionBody("## Organization & Mission\n\nWe are Cedar & Sage.", planned)).toBe(
      "We are Cedar & Sage.",
    );
    expect(parseSectionBody("## 1. Organization & Mission\n\nWe cater.", planned)).toBe(
      "We cater.",
    );
    expect(parseSectionBody("We cater events in Iowa.", planned)).toBe("We cater events in Iowa.");
  });

  it("rejects an empty section instead of saving a blank document part", () => {
    expect(() =>
      parseSectionBody("## Organization & Mission\n\n", planSections("letter_of_inquiry")[0]!),
    ).toThrow(/empty section/i);
  });

  it("rejects prose headed as a different section instead of mislabelling it", () => {
    const planned = planSections("letter_of_inquiry")[0]!;
    expect(() =>
      parseSectionBody("## Funding Request & Next Step\n\nWe ask for $25,000.", planned),
    ).toThrow(/different section/i);
  });

  it("enforces a section word limit", () => {
    const planned = planSections("portal_answers")[0]!;
    const body = parseSectionBody(`${"word ".repeat(200)}`, planned);
    expect(body.split(/\s+/u).length).toBeLessThanOrEqual(101);
  });

  it("enforces the playbook word target when the notice gives no section cap", () => {
    const planned = planSections("portal_answers", [{ title: "Need", targetWords: 20 }])[0]!;
    const body = parseSectionBody("word ".repeat(60), planned);
    expect(body.split(/\s+/u).length).toBeLessThanOrEqual(21);
  });

  it("rejects a bracketed placeholder or scaffold instead of saving it", () => {
    const planned = planSections("letter_of_inquiry")[0]!;
    expect(() => parseSectionBody("We serve families in [City].", planned)).toThrow(
      /bracketed placeholder/i,
    );
    expect(() =>
      parseSectionBody("Answer this section in your own words: describe the need.", planned),
    ).toThrow(/template prompt text/i);
  });
});

describe("section character limits", () => {
  it("enforces a section character limit and names it in the request", () => {
    const planned = planSections("portal_answers", [
      { title: "Use of Funds", maxCharacters: 30 },
    ])[0]!;
    const manifest = {
      system: "SYSTEM RULES",
      prompt: '{"grant":{}}',
      plan: [planned],
    };
    expect(buildSectionRequest(manifest, planned).prompt).toContain("at most 30 characters");
    const body = parseSectionBody("word ".repeat(30), planned);
    expect(body.length).toBeLessThanOrEqual(30);
  });
});

describe("assembly", () => {
  it("numbers headings from the plan, not from model output", () => {
    expect(
      assembleNarrative([
        { title: "Need", body: "A." },
        { title: "Plan", body: "B." },
      ]),
    ).toBe("## 1. Need\n\nA.\n\n## 2. Plan\n\nB.");
  });
});

describe("leases", () => {
  it("treats a future lease as held and an expired one as free", () => {
    const live = section({
      status: "pending",
      leaseOwner: "edge",
      leaseExpiresAt: new Date(NOW + 60_000).toISOString(),
    });
    const expired = section({
      idx: 1,
      status: "pending",
      leaseOwner: "deno",
      leaseExpiresAt: new Date(NOW - 1_000).toISOString(),
    });
    expect(leaseIsLive(live, NOW)).toBe(true);
    expect(leaseIsLive(expired, NOW)).toBe(false);
    expect(nextClaimable([live, expired], NOW)?.id).toBe("s-1");
  });

  it("never re-claims a finished section and returns nothing when every open row is held", () => {
    const done = section({
      idx: 0,
      status: "complete",
      content: "Written.",
      leaseOwner: null,
    });
    const held = section({
      idx: 1,
      leaseOwner: "edge",
      leaseExpiresAt: new Date(NOW + 10_000).toISOString(),
    });
    expect(nextClaimable([done, held], NOW)).toBeNull();
    expect(completedBodies([done, held])).toEqual([
      { title: "Statement of Need", body: "Written." },
    ]);
  });
});

describe("job runner", () => {
  function fakeStore(rows: LedgerSection[]) {
    const state = rows.map((row) => ({ ...row }));
    const events: string[] = [];
    const store: DraftLedgerStore = {
      async list() {
        return state.map((row) => ({ ...row }));
      },
      async tryClaim(sectionId, owner) {
        const row = state.find((item) => item.id === sectionId);
        if (!row) return false;
        const live =
          row.leaseOwner !== null &&
          row.leaseExpiresAt !== null &&
          Date.parse(row.leaseExpiresAt) > Date.now();
        if (row.status === "complete" || live) return false;
        row.leaseOwner = owner;
        row.leaseExpiresAt = new Date(Date.now() + DEFAULT_LEASE_MS).toISOString();
        events.push(`claim:${row.idx}`);
        return true;
      },
      async save(sectionId, content, model, owner) {
        const row = state.find((item) => item.id === sectionId);
        if (!row) throw new Error("missing row");
        // Mirrors the conditional UPDATE: only the current lease holder may finish.
        if (row.status !== "pending" || row.leaseOwner !== owner) {
          events.push(`lost:${row.idx}`);
          return false;
        }
        row.content = content;
        row.status = "complete";
        row.leaseOwner = null;
        row.leaseExpiresAt = null;
        row.model = model;
        events.push(`save:${row.idx}`);
        return true;
      },
      async release(sectionId, owner) {
        const row = state.find((item) => item.id === sectionId);
        if (row && row.leaseOwner === owner) {
          row.leaseOwner = null;
          row.leaseExpiresAt = null;
        }
        events.push(`release:${sectionId}`);
      },
    };
    return { store, state, events };
  }

  const plan = planSections("letter_of_inquiry");

  it("drafts every pending section once, in order, and reports completion", async () => {
    const { store, events } = fakeStore(plan.map((item) => section(item)));
    const seen: number[] = [];
    const result = await runDraftJob(store, {
      jobId: "job-1",
      owner: "edge",
      generate: async (current) => {
        seen.push(current.idx);
        return { content: `Body ${current.idx}`, model: "free-model" };
      },
    });
    expect(seen).toEqual([0, 1, 2, 3]);
    expect(result.status).toBe("complete");
    expect(result.drafted).toBe(4);
    expect(events).toEqual([
      "claim:0",
      "save:0",
      "claim:1",
      "save:1",
      "claim:2",
      "save:2",
      "claim:3",
      "save:3",
    ]);
  });

  it("continues after a handoff: finished sections are not regenerated", async () => {
    const rows = plan.map((item, index) =>
      index < 2
        ? section({ ...item, status: "complete", content: `Written ${index}` })
        : section(item),
    );
    const { store } = fakeStore(rows);
    const seen: number[] = [];
    const result = await runDraftJob(store, {
      jobId: "job-1",
      owner: "deno",
      generate: async (current, alreadyWritten) => {
        seen.push(current.idx);
        // The second writer inherits the first writer's prose for voice matching.
        if (current.idx === 2) expect(alreadyWritten).toHaveLength(2);
        return { content: `Body ${current.idx}`, model: "other-free-model" };
      },
    });
    expect(seen).toEqual([2, 3]);
    expect(result.status).toBe("complete");
    expect(result.sections.map((item) => item.content)).toEqual([
      "Written 0",
      "Written 1",
      "Body 2",
      "Body 3",
    ]);
  });

  it("waits instead of duplicating work another runtime is holding", async () => {
    const rows = plan.map((item, index) =>
      index === 0
        ? section({
            ...item,
            leaseOwner: "edge",
            leaseExpiresAt: new Date(Date.now() + 60_000).toISOString(),
          })
        : section(item),
    );
    const { store } = fakeStore(rows);
    const seen: number[] = [];
    const result = await runDraftJob(store, {
      jobId: "job-1",
      owner: "deno",
      generate: async (current) => {
        seen.push(current.idx);
        return { content: `Body ${current.idx}`, model: "free-model" };
      },
    });
    // Sections 1–3 are still free, so the second runtime does useful work and
    // only reports waiting once nothing is claimable. It never takes the row
    // the first runtime is holding.
    expect(seen).toEqual([1, 2, 3]);
    expect(result.drafted).toBe(3);
    expect(result.status).toBe("waiting");
  });

  it("only the writer holding the lease can finish a section", async () => {
    // The first writer's lease lapsed, so its late answer must be thrown away
    // rather than written over the runtime that took the section from it.
    const { store, events } = fakeStore([section({ idx: 0 })]);
    await store.tryClaim("s-0", "edge", DEFAULT_LEASE_MS);
    await expect(store.save("s-0", "Stale paragraph", "free-model", "stale-writer")).resolves.toBe(
      false,
    );
    await expect(store.save("s-0", "Winner paragraph", "free-model", "edge")).resolves.toBe(true);
    expect(events).toContain("lost:0");
  });

  it("does not count a section another runtime completed first", async () => {
    const store: DraftLedgerStore = {
      list: async () => [section({ idx: 0 })],
      tryClaim: async () => true,
      save: async () => false,
      release: async () => undefined,
    };
    const result = await runDraftJob(store, {
      jobId: "job-1",
      owner: "edge",
      maxSections: 3,
      generate: async () => ({ content: "Losing paragraph", model: "free-model" }),
    });
    expect(result.drafted).toBe(0);
    expect(result.status).toBe("waiting");
  });

  it("releases a section and surfaces the failure so the other runtime can retry it", async () => {
    const { store, events } = fakeStore([section({ idx: 0 })]);
    await expect(
      runDraftJob(store, {
        jobId: "job-1",
        owner: "edge",
        generate: async () => {
          throw new Error("AI is busy right now.");
        },
      }),
    ).rejects.toThrow("AI is busy right now.");
    expect(events).toContain("release:s-0");
  });
});
