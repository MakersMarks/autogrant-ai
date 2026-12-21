import { runDraftJob } from "./job-ledger";
import {
  buildSectionRepairRequest,
  buildSectionRequest,
  parseSectionBody,
  SectionCompletionError,
  type DraftManifest,
  type PlannedSection,
} from "./section-plan";
import {
  createSupabaseLedger,
  ensureDraftJob,
  markJobComplete,
  markJobFailed,
  type LedgerDatabase,
} from "./supabase-ledger";

export type DraftedSection = { title: string; body: string };

export type ResumableDraftResult = {
  sections: DraftedSection[];
  jobId: string;
  resumed: boolean;
  status: "complete" | "waiting";
  drafted: number;
};

/**
 * Draft one document section by section, committing each section as it finishes.
 * Any runtime calling this with the same manifest either continues the work or
 * reports that another writer still holds the remaining sections.
 */
export async function draftDocumentThroughLedger(input: {
  db: LedgerDatabase;
  userId: string;
  owner: string;
  manifest: DraftManifest;
  plan: PlannedSection[];
  program: Record<string, unknown>;
  modelLabel: string;
  generate: (system: string, prompt: string) => Promise<{ text: string; model: string }>;
}): Promise<ResumableDraftResult> {
  const job = await ensureDraftJob(input.db, {
    userId: input.userId,
    manifest: input.manifest,
    plan: input.plan,
    program: input.program,
  });
  const store = createSupabaseLedger(input.db);

  const result = await runDraftJob(store, {
    jobId: job.jobId,
    owner: input.owner,
    generate: async (section, alreadyWritten) => {
      const planned = input.plan.find((item) => item.idx === section.idx) ?? {
        idx: section.idx,
        title: section.heading,
      };
      const request = buildSectionRequest(input.manifest, planned, alreadyWritten);
      const tryWrite = async (prompt: { system: string; prompt: string }) => {
        const output = await input.generate(prompt.system, prompt.prompt);
        return {
          content: parseSectionBody(output.text, planned),
          model: output.model || input.modelLabel,
        };
      };
      try {
        return await tryWrite(request);
      } catch (error) {
        if (!(error instanceof SectionCompletionError)) throw error;
        return await tryWrite(buildSectionRepairRequest(request, error.message));
      }
    },
  }).catch(async (error: unknown) => {
    // The completed sections stay saved; recording the reason is what lets the
    // other runtime pick the job up instead of starting over.
    await markJobFailed(
      input.db,
      job.jobId,
      error instanceof Error ? error.message : "The draft failed.",
    );
    throw error;
  });

  if (result.status === "complete") await markJobComplete(input.db, job.jobId);

  return {
    sections: [...result.sections]
      .sort((a, b) => a.idx - b.idx)
      .map((section) => ({ title: section.heading, body: (section.content ?? "").trim() })),
    jobId: job.jobId,
    resumed: job.resumed,
    status: result.status,
    drafted: result.drafted,
  };
}
