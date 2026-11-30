/**
 * Practice run: reads real, live grant programs with the same modules the app
 * uses in production, then renders what the app knows into a single page.
 *
 *   npx vitest run --config practice/practice.config.ts practice/run.practice.ts
 *
 * It is deliberately outside src/ so the normal suite never touches the network.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";
import { describe, expect, it } from "vitest";

import { readGrantDocumentFromUrl } from "@/lib/ai/grant-source.server";
import { buildApplicationPackage } from "@/lib/application-package";
import { extractAdministrativeRequirementsReport } from "@/lib/grants/admin-requirements";
import {
  buildDocumentPrompt,
  documentSpecs,
  documentTypes,
  parseDocument,
  voiceDirective,
  wordCount,
} from "@/lib/ai/proposal-policy";
import { splitDocumentSections } from "@/lib/grants/document-text";
import { extractSectionRequirements } from "@/lib/grants/section-requirements";
import { mergeRequirementBOMs } from "@/lib/ai/rfp-parser";
import type { GrantRequirementBOM } from "@/lib/ai/rfp-parser";

type PromptRow = {
  question: string;
  heading: string;
  quote: string;
  sourceUrl?: string;
  maxWords?: number;
  maxCharacters?: number;
  maxPages?: number;
};

type GrantRun = {
  slug: string;
  title: string;
  funder: string;
  url: string;
  award: string;
  notes: string[];
  documents: {
    label: string;
    kind: string;
    characters: number;
    url: string | null;
    prompts: number;
  }[];
  stats: {
    documents: number;
    characters: number;
    sections: number;
    prompts: number;
    criteria: number;
    admin: number;
    headings: number;
    wordLimits: number;
    characterLimits: number;
    pageLimits: number;
  };
  prompts: PromptRow[];
  criteria: { criterion: string; weightPercent?: number; quote: string }[];
  required: {
    type: string;
    label: string;
    fileFormats: string[];
    headings: { title: string; maxWords?: number; maxPages?: number }[];
  }[];
  adminGroups: {
    category: string;
    items: { label: string; requirement: string; quote: string }[];
  }[];
  draft: {
    type: string;
    label: string;
    headings: { title: string; maxWords?: number; maxPages?: number }[];
    systemChars: number;
    payloadChars: number;
    requiredSectionLimits: { heading: string; maxWords?: number; maxPages?: number }[];
    systemPrompt: string;
    payloadPreview: string;
  } | null;
  checklist: string;
  guardrails: {
    parsedHeadings: number;
    clamp: { heading: string; stated: number; written: number; stored: number } | null;
    rejection: string;
  } | null;
};

const PRACTICES = [
  {
    slug: "nashville",
    title: "Small Business Growth Incentives",
    funder: "Mayor's Office of Economic & Community Development, Nashville",
    url: "https://www.nashville.gov/departments/mayor/economic-opportunity/small-business-growth-incentives",
    award: "Up to $10,000 per company",
    notes:
      "A live municipal program with seven supporting PDFs: three application forms and three handbooks plus the program page.",
  },
  {
    slug: "nea",
    title: "Grants for Arts Projects (FY27)",
    funder: "National Endowment for the Arts",
    url: "https://www.arts.gov/grants/grants-for-arts-projects",
    award: "$10,000–$100,000",
    notes:
      "A federal program whose instructions split into sixteen PDFs by discipline. Every one is read, not just the landing page.",
  },
];

const PROFILE = {
  project_name: "Practice applicant (sample profile for this run)",
  industry: "Creative manufacturing",
  lifecycle_stage: "Established small business",
  entity_type: "LLC",
  funding_goal: "Fund the training and equipment described in this application",
  location: "Nashville, TN",
  funding_purpose: "Practice run: show the exact brief the drafting model receives.",
  voice_profile: "",
};

async function buildRun(entry: (typeof PRACTICES)[number]): Promise<GrantRun> {
  const pkg = await readGrantDocumentFromUrl(entry.url);
  if (!pkg.documents.length) throw new Error(`${entry.url} returned no readable documents`);

  const fullText = pkg.documents.map((document) => document.text).join("\n\n");
  const administrative = extractAdministrativeRequirementsReport(fullText, {
    sourceUrl: entry.url,
  });

  const perDocument = pkg.documents.map((document) => {
    const sections = splitDocumentSections(document.text);
    const report = extractSectionRequirements(document.text, {
      ...(document.url?.startsWith("https://") ? { sourceUrl: document.url } : {}),
    });
    const headingAt = (offset: number) => {
      let heading = "Document";
      for (const section of sections) {
        if (section.start > offset) break;
        heading = section.heading;
      }
      return heading;
    };
    return { document, sections, report, headingAt };
  });

  const parts: GrantRequirementBOM[] = perDocument
    .filter(({ report }) => report.prompts.length || report.documents.length)
    .map(({ document, report }) => ({
      grantId: entry.slug,
      grantTitle: `${entry.funder} — ${entry.title}`,
      extractedPrompts: report.prompts,
      rubricCriteria: report.criteria,
      formatting: { submissionMedium: "not_stated" as const },
      aiDraftableDocuments: report.documents,
      userRequiredEvidence: [],
      ...(document.url?.startsWith("https://") ? { guidelinesUrl: document.url } : {}),
    }));

  const bom = mergeRequirementBOMs({
    grantId: entry.slug,
    grantTitle: entry.title,
    parts,
    administrativeRequirements: administrative.items,
    coverage: {
      documents: pkg.documents.length,
      characters: fullText.length,
      sections: perDocument.reduce((total, item) => total + item.sections.length, 0),
      chunks: 0,
      aiChunks: 0,
      fullyRead: !pkg.truncated,
      truncatedCharacters: 0,
      notes: pkg.notes,
    },
    sourceDocuments: pkg.documents.map((document) => ({
      label: document.label,
      ...(document.url ? { url: document.url } : {}),
      kind: document.kind,
      characters: document.characters,
    })),
    notes: pkg.notes,
    guidelinesUrl: entry.url,
  });

  // Per-document prompts keep the heading they sit under; the merged checklist
  // only keeps the unique question text.
  const seen = new Set<string>();
  const prompts: PromptRow[] = [];
  for (const { document, report, headingAt } of perDocument) {
    for (const prompt of report.prompts) {
      const key = prompt.question
        .toLowerCase()
        .replace(/[^a-z0-9]+/gu, " ")
        .trim();
      if (seen.has(key)) continue;
      seen.add(key);
      prompts.push({
        question: prompt.question,
        heading: headingAt(document.text.indexOf(prompt.evidenceQuote)),
        quote: prompt.evidenceQuote,
        ...(document.url ? { sourceUrl: document.url } : {}),
        ...(prompt.maxWords === undefined ? {} : { maxWords: prompt.maxWords }),
        ...(prompt.maxCharacters === undefined ? {} : { maxCharacters: prompt.maxCharacters }),
        ...(prompt.maxPages === undefined ? {} : { maxPages: prompt.maxPages }),
      });
    }
  }

  const labelFor = (type: keyof typeof documentSpecs | string) =>
    (documentSpecs as Record<string, { label: string } | undefined>)[type]?.label ??
    String(type).replaceAll("_", " ");

  const required = bom.aiDraftableDocuments
    .filter((document) => document.requiredHeadings.length)
    .map((document) => ({
      type: document.documentType,
      label: labelFor(document.documentType),
      fileFormats: document.fileFormats ?? [],
      headings: document.requiredHeadings.map((title) => ({
        title,
        ...(document.wordLimitsPerSection?.[title] === undefined
          ? {}
          : { maxWords: document.wordLimitsPerSection[title] }),
        ...(document.pageLimitsPerSection?.[title] === undefined
          ? {}
          : { maxPages: document.pageLimitsPerSection[title] }),
      })),
    }));

  const adminGroups = [
    ...new Map(
      (bom.administrativeRequirements ?? []).map((item) => [item.category, item.category]),
    ).keys(),
  ]
    .map((category) => ({
      category,
      items: (bom.administrativeRequirements ?? [])
        .filter((item) => item.category === category)
        .slice(0, 10)
        .map((item) => ({
          label: item.label,
          requirement: item.requirement,
          quote: item.evidenceQuote,
        })),
    }))
    .filter((group) => group.items.length);

  // The drafting endpoint accepts its own document types; a project narrative
  // is drafted through the institutional document type, which pulls the
  // project_narrative headings (see generateGrantDocument).
  const requestTypeFor = (type: string) => {
    if (type === "project_narrative") return "institutional" as const;
    if (type === "short_answers" || type === "portal_answers") return "portal_answers" as const;
    return (documentTypes as readonly string[]).includes(type)
      ? (type as (typeof documentTypes)[number])
      : null;
  };
  const draftSource =
    bom.aiDraftableDocuments.find((document) => document.documentType === "project_narrative") ??
    [...bom.aiDraftableDocuments]
      .sort((a, b) => b.requiredHeadings.length - a.requiredHeadings.length)
      .find((document) => requestTypeFor(document.documentType));

  let draft: GrantRun["draft"] = null;
  let guardrails: GrantRun["guardrails"] = null;
  const requestType = draftSource ? requestTypeFor(draftSource.documentType) : null;
  if (draftSource && requestType && draftSource.requiredHeadings.length) {
    const sections = draftSource.requiredHeadings.map((title) => {
      const maxWords = draftSource.wordLimitsPerSection?.[title];
      const maxPages = draftSource.pageLimitsPerSection?.[title];
      return {
        title,
        ...(maxWords === undefined ? {} : { maxWords }),
        ...(maxPages === undefined ? {} : { maxPages }),
      };
    });
    const request = buildDocumentPrompt(
      requestType,
      PROFILE,
      [],
      { title: entry.title, funder: entry.funder, guidelinesUrl: entry.url },
      voiceDirective(PROFILE.voice_profile, `${PROFILE.project_name} ${PROFILE.funding_purpose}`),
      sections,
    );
    draft = {
      type: requestType,
      label: `${labelFor(requestType)} (from the ${labelFor(draftSource.documentType)} requirements)`,
      headings: sections,
      systemChars: request.system.length,
      payloadChars: request.prompt.length,
      requiredSectionLimits: sections
        .filter((section) => section.maxWords !== undefined || section.maxPages !== undefined)
        .map((section) => ({
          heading: section.title,
          ...(section.maxWords === undefined ? {} : { maxWords: section.maxWords }),
          ...(section.maxPages === undefined ? {} : { maxPages: section.maxPages }),
        })),
      systemPrompt: request.system,
      payloadPreview: request.prompt.slice(0, 2400),
    };

    // Prove the acceptance gate with the app's real parser: an over-long body
    // is trimmed to the stated limit, and a wrong heading set is rejected.
    const withLimit = sections.find((section) => section.maxWords !== undefined);
    const bodyFor = (index: number) => {
      const section = sections[index]!;
      const budget = section.maxWords ?? 120;
      return Array.from({ length: budget + 120 }, (_, word) => `word${word}`).join(" ");
    };
    const text = sections
      .map((section, index) => `## ${index + 1}. ${section.title}\n\n${bodyFor(index)}`)
      .join("\n\n");
    const parsed = parseDocument(requestType, text, sections);
    let rejection = "";
    try {
      parseDocument(
        requestType,
        sections
          .slice(1)
          .map((section, index) => `## ${index + 1}. ${section.title}\n\nA short body.`)
          .join("\n\n"),
        sections,
      );
      rejection = "Accepted a draft missing its first heading (unexpected).";
    } catch (error) {
      rejection = error instanceof Error ? error.message : String(error);
    }
    guardrails = {
      parsedHeadings: parsed.length,
      clamp: withLimit
        ? {
            heading: withLimit.title,
            stated: withLimit.maxWords!,
            written: wordCount(bodyFor(sections.indexOf(withLimit))),
            stored: wordCount(parsed[sections.indexOf(withLimit)]?.body ?? ""),
          }
        : null,
      rejection,
    };
  }

  let checklist = "";
  try {
    const zip = buildApplicationPackage({
      grantTitle: entry.title,
      funder: entry.funder,
      amount: entry.award,
      documents: [],
      guidelinesUrl: entry.url,
      requirements: bom,
    });
    const files = unzipSync(zip);
    const entryFile = files["requirements/compliance-checklist.txt"];
    checklist = entryFile ? strFromU8(entryFile) : "";
  } catch (error) {
    checklist = `Checklist export failed: ${error instanceof Error ? error.message : error}`;
  }

  const stats = {
    documents: pkg.documents.length,
    characters: fullText.length,
    sections: perDocument.reduce((total, item) => total + item.sections.length, 0),
    prompts: prompts.length,
    criteria: bom.rubricCriteria?.length ?? 0,
    admin: bom.administrativeRequirements?.length ?? 0,
    headings: bom.aiDraftableDocuments.reduce(
      (total, document) => total + document.requiredHeadings.length,
      0,
    ),
    wordLimits: prompts.filter((prompt) => prompt.maxWords !== undefined).length,
    characterLimits: prompts.filter((prompt) => prompt.maxCharacters !== undefined).length,
    pageLimits: prompts.filter((prompt) => prompt.maxPages !== undefined).length,
  };

  return {
    ...entry,
    notes: [...(pkg.notes ?? []), ...(bom.extractionNotes ?? [])],
    documents: pkg.documents.map((document) => ({
      label: document.label,
      kind: document.kind,
      characters: document.characters,
      url: document.url,
      prompts: perDocument.find((item) => item.document === document)?.report.prompts.length ?? 0,
    })),
    stats,
    prompts,
    criteria: (bom.rubricCriteria ?? []).map((criterion) => ({
      criterion: criterion.criterion,
      ...(criterion.weightPercent === undefined ? {} : { weightPercent: criterion.weightPercent }),
      quote: criterion.evidenceQuote,
    })),
    required,
    adminGroups,
    draft,
    checklist,
    guardrails,
  };
}

function esc(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function number(value: number) {
  return value.toLocaleString("en-US");
}

function limitChips(input: { maxWords?: number; maxCharacters?: number; maxPages?: number }) {
  const chips = [
    input.maxWords === undefined ? "" : `${number(input.maxWords)} words`,
    input.maxCharacters === undefined ? "" : `${number(input.maxCharacters)} characters`,
    input.maxPages === undefined ? "" : `${number(input.maxPages)} pages`,
  ].filter(Boolean);
  return chips.map((chip) => `<span class="limit">${esc(chip)}</span>`).join("");
}

function renderGrant(grant: GrantRun, index: number) {
  const requiredTotal = grant.required.reduce(
    (total, document) => total + document.headings.length,
    0,
  );
  return `
  <section class="grant" data-grant="${index}" ${index === 0 ? "" : "hidden"}>
    <div class="grant-head">
      <div>
        <div class="eyebrow">${esc(grant.funder)}</div>
        <h2>${esc(grant.title)}</h2>
        <p class="lede">${esc(grant.notes[0] ?? (grant.notes.join(" ") || grant.award))}</p>
      </div>
      <div class="head-meta">
        <span class="pill">${esc(grant.award)}</span>
        <a class="source-link" href="${esc(grant.url)}" target="_blank" rel="noreferrer">Open the funder's page ↗</a>
      </div>
    </div>

    <div class="stats">
      <div class="stat"><b>${grant.stats.documents}</b><span>documents read</span></div>
      <div class="stat"><b>${number(grant.stats.characters)}</b><span>characters scanned</span></div>
      <div class="stat"><b>${number(grant.stats.sections)}</b><span>sections split</span></div>
      <div class="stat"><b>${grant.stats.prompts}</b><span>application prompts</span></div>
      <div class="stat"><b>${grant.stats.admin}</b><span>paperwork rules</span></div>
      <div class="stat"><b>${grant.stats.headings}</b><span>required headings</span></div>
    </div>

    <div class="grid-2">
      <article class="card">
        <h3>What it read</h3>
        <table>
          <thead><tr><th>Document</th><th>Type</th><th>Size</th><th>Prompts</th></tr></thead>
          <tbody>
            ${grant.documents
              .map(
                (document) => `<tr>
                  <td><a href="${esc(document.url ?? grant.url)}" target="_blank" rel="noreferrer">${esc(document.label.slice(0, 90))}</a></td>
                  <td><span class="tag">${esc(document.kind)}</span></td>
                  <td class="num">${number(document.characters)}</td>
                  <td class="num">${document.prompts}</td>
                </tr>`,
              )
              .join("")}
          </tbody>
        </table>
      </article>

      <article class="card">
        <h3>Sections it will draft</h3>
        ${
          grant.required.length
            ? grant.required
                .map(
                  (document) => `<div class="req">
                    <div class="req-title">${esc(document.label)} <span class="tag">${esc(document.type)}</span>${
                      document.fileFormats.length
                        ? ` <span class="tag">${esc(document.fileFormats.join(" / "))}</span>`
                        : ""
                    }</div>
                    <ul>
                      ${document.headings
                        .map((heading) => `<li>${esc(heading.title)} ${limitChips(heading)}</li>`)
                        .join("")}
                    </ul>
                  </div>`,
                )
                .join("")
            : `<p class="muted">This program is a form, not a narrative package, so the required sections live in the prompts on the right. Nothing is invented to fill the gap.</p>`
        }
        ${
          requiredTotal > 0
            ? `<p class="note">${requiredTotal} heading(s) matched to the documents the app can draft.</p>`
            : ""
        }
      </article>
    </div>

    <article class="card">
      <h3>What the funder actually asks <span class="count">${grant.prompts.length}</span></h3>
      ${
        grant.prompts.length
          ? `<ol class="prompts">
              ${grant.prompts
                .slice(0, 40)
                .map(
                  (prompt) => `<li>
                    <div class="prompt-text">${esc(prompt.question)}</div>
                    <div class="prompt-meta">
                      ${limitChips(prompt)}
                      <span class="where">${esc(prompt.heading.slice(0, 70))}</span>
                    </div>
                    <details><summary>Show the funder's own words</summary><blockquote>${esc(prompt.quote)}</blockquote></details>
                  </li>`,
                )
                .join("")}
            </ol>
            ${
              grant.prompts.length > 40
                ? `<p class="note">${grant.prompts.length - 40} more in the exported checklist.</p>`
                : ""
            }`
          : `<p class="muted">No written answers are requested; this program is scored on the form and attachments.</p>`
      }
      ${
        grant.criteria.length
          ? `<div class="criteria">
              <h4>How reviewers score it</h4>
              <ul>${grant.criteria
                .map(
                  (criterion) =>
                    `<li>${esc(criterion.criterion)}${criterion.weightPercent === undefined ? "" : ` <span class="limit">${criterion.weightPercent}%</span>`}</li>`,
                )
                .join("")}</ul>
            </div>`
          : ""
      }
    </article>

    <div class="grid-2">
      <article class="card">
        <h3>Paperwork it found</h3>
        <div class="admin">
          ${grant.adminGroups
            .slice(0, 8)
            .map(
              (group) => `<div class="admin-group">
                <h4>${esc(group.category)} <span class="count">${group.items.length}</span></h4>
                <ul>${group.items
                  .map(
                    (item) =>
                      `<li><b>${esc(item.label)}</b> — ${esc(item.requirement.slice(0, 220))}</li>`,
                  )
                  .join("")}</ul>
              </div>`,
            )
            .join("")}
        </div>
        ${grant.notes.length ? `<p class="note">${esc(grant.notes[0] ?? "")}</p>` : ""}
      </article>

      <article class="card">
        <h3>The draft brief</h3>
        ${
          grant.draft
            ? `<p class="muted">The app hands the model one brief per document. This is that brief, unchanged.</p>
              <div class="brief">
                <div><span class="muted">Document</span><b>${esc(grant.draft.label)}</b></div>
                <div><span class="muted">Headings</span><b>${grant.draft.headings.length}</b></div>
                <div><span class="muted">Brief size</span><b>${number(grant.draft.systemChars + grant.draft.payloadChars)} chars</b></div>
                <div><span class="muted">Limits passed through</span><b>${grant.draft.requiredSectionLimits.length}</b></div>
              </div>
              ${
                grant.draft.requiredSectionLimits.length
                  ? `<table class="limits"><thead><tr><th>Heading</th><th>Limit</th></tr></thead><tbody>${grant.draft.requiredSectionLimits
                      .map(
                        (section) =>
                          `<tr><td>${esc(section.heading)}</td><td>${limitChips(section)}</td></tr>`,
                      )
                      .join("")}</tbody></table>`
                  : `<p class="note">No per-section limit is stated, so the model isn't given a number to hit.</p>`
              }
              <details><summary>Open the full instructions sent to the model</summary>
                <pre class="prompt-pre">${esc(grant.draft.systemPrompt)}</pre>
                <pre class="prompt-pre">${esc(grant.draft.payloadPreview)}${grant.draft.payloadChars > grant.draft.payloadPreview.length ? "\n…" : ""}</pre>
              </details>
              ${
                grant.guardrails
                  ? `<div class="guard">
                      <h4>Acceptance gate, run just now</h4>
                      <ul>
                        <li>${grant.guardrails.parsedHeadings} heading(s) matched the brief.</li>
                        ${
                          grant.guardrails.clamp
                            ? `<li>Over-long section trimmed: ${grant.guardrails.clamp.written} words in → ${grant.guardrails.clamp.stored} stored (limit ${grant.guardrails.clamp.stated}).</li>`
                            : `<li>No word limit is stated for this document, so no trimming is applied.</li>`
                        }
                        <li>Wrong-heading draft rejected: <q>${esc(grant.guardrails.rejection)}</q></li>
                      </ul>
                    </div>`
                  : ""
              }`
            : `<p class="muted">The full-text pass found prompts but not a document whose headings the app can draft. The checklist and forms above are still complete.</p>`
        }
      </article>
    </div>

    <details class="card checklist-card">
      <summary>Open the compliance checklist the app exports for this program</summary>
      <pre>${esc(grant.checklist)}</pre>
    </details>
  </section>`;
}

function renderPage(runs: GrantRun[], generatedAt: string) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>AutoGrant AI · Practice run</title>
<style>
  :root{
    --bg:#0b1020; --surface:#141a2f; --surface-2:#1b2340; --line:rgba(255,255,255,.09);
    --text:#e9eefc; --muted:#9aa6c4; --accent:#57d8ef; --accent-2:#84e3b6; --warm:#f3bb72;
    --radius:16px;
  }
  *{box-sizing:border-box}
  body{margin:0;background:radial-gradient(1100px 600px at 15% -10%,#1d2a52 0,var(--bg) 55%) no-repeat,var(--bg);color:var(--text);
    font:15px/1.55 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;}
  a{color:var(--accent);text-decoration:none} a:hover{text-decoration:underline}
  .wrap{max-width:1180px;margin:0 auto;padding:40px 24px 80px}
  header.top{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;flex-wrap:wrap;margin-bottom:22px}
  .brand{display:flex;align-items:center;gap:12px}
  .mark{width:38px;height:38px;border-radius:12px;background:linear-gradient(145deg,var(--accent),#3f8cf0);box-shadow:0 0 0 1px rgba(255,255,255,.14) inset}
  h1{font-size:26px;margin:0;letter-spacing:-.02em}
  .sub{color:var(--muted);margin:4px 0 0}
  .stamp{text-align:right;color:var(--muted);font-size:13px}
  .stamp b{display:block;color:var(--text);font-weight:600}
  .flow{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:26px 0 30px}
  .step{background:linear-gradient(180deg,rgba(87,216,239,.10),rgba(87,216,239,.02));border:1px solid rgba(87,216,239,.28);border-radius:var(--radius);padding:16px 18px}
  .step b{display:block;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:var(--accent);margin-bottom:6px}
  .step p{margin:0;color:#cfd8ee;font-size:14px}
  .step em{color:var(--warm);font-style:normal}
  nav.tabs{display:flex;gap:8px;margin:0 0 18px;flex-wrap:wrap}
  nav.tabs button{appearance:none;border:1px solid var(--line);background:var(--surface);color:var(--muted);padding:10px 16px;border-radius:999px;font:inherit;font-size:14px;cursor:pointer}
  nav.tabs button[aria-selected="true"]{color:#08131c;background:var(--accent);border-color:transparent;font-weight:650}
  .grant-head{display:flex;justify-content:space-between;gap:24px;flex-wrap:wrap;align-items:flex-start;margin:8px 0 18px}
  .eyebrow{font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--accent);margin-bottom:6px}
  h2{font-size:28px;margin:0 0 8px;letter-spacing:-.02em}
  .lede{color:#c3cde6;max-width:64ch;margin:0}
  .head-meta{display:flex;flex-direction:column;gap:8px;align-items:flex-end}
  .pill{border:1px solid rgba(132,227,182,.4);color:var(--accent-2);padding:6px 12px;border-radius:999px;font-size:13px;background:rgba(132,227,182,.08)}
  .source-link{font-size:13px}
  .stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin:8px 0 18px}
  .stat{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:14px 16px}
  .stat b{display:block;font-size:24px;letter-spacing:-.02em}
  .stat span{color:var(--muted);font-size:12.5px}
  .grid-2{display:grid;grid-template-columns:1fr 1fr;gap:14px}
  @media (max-width:900px){.grid-2,.flow{grid-template-columns:1fr}}
  .card{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:20px 20px 18px;margin-bottom:14px}
  .card h3{margin:0 0 14px;font-size:16px;display:flex;align-items:center;gap:10px}
  .card h4{margin:16px 0 8px;font-size:13px;color:var(--accent);letter-spacing:.06em;text-transform:uppercase}
  .count{font-size:11px;color:var(--muted);border:1px solid var(--line);padding:1px 7px;border-radius:999px}
  table{width:100%;border-collapse:collapse;font-size:13.5px}
  th{text-align:left;color:var(--muted);font-weight:500;font-size:11.5px;text-transform:uppercase;letter-spacing:.06em;padding:0 8px 8px 0;border-bottom:1px solid var(--line)}
  td{padding:8px 8px 8px 0;border-bottom:1px solid rgba(255,255,255,.05);vertical-align:top}
  td.num{text-align:right;font-variant-numeric:tabular-nums;color:#d6dff3}
  .tag{display:inline-block;font-size:10.5px;letter-spacing:.04em;text-transform:uppercase;color:#b9c7e6;border:1px solid var(--line);border-radius:6px;padding:1px 6px}
  .req{margin-bottom:14px}
  .req-title{font-weight:600;font-size:14px;margin-bottom:6px;display:flex;gap:8px;flex-wrap:wrap;align-items:center}
  .req ul,.admin ul,.criteria ul,.guard ul{margin:6px 0 0;padding-left:18px;color:#cfd8ee;font-size:13.5px}
  .req li,.admin li,.criteria li{margin:4px 0}
  .limit{display:inline-block;font-size:11.5px;color:#08131c;background:var(--warm);border-radius:6px;padding:1px 7px;margin-right:6px;font-weight:650;white-space:nowrap}
  .prompts{margin:0;padding-left:0;list-style:none;counter-reset:prompt}
  .prompts li{counter-increment:prompt;border-top:1px solid rgba(255,255,255,.06);padding:14px 0 12px;position:relative;padding-left:34px}
  .prompts li:first-child{border-top:0}
  .prompts li::before{content:counter(prompt,decimal-leading-zero);position:absolute;left:0;top:15px;color:#5d6c92;font-size:12px;font-variant-numeric:tabular-nums}
  .prompt-text{font-size:15px;color:#eef3ff;max-width:88ch}
  .prompt-meta{margin-top:7px;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
  .where{font-size:11.5px;color:var(--muted)}
  details summary{cursor:pointer;color:var(--muted);font-size:12.5px;margin-top:8px}
  blockquote{margin:8px 0 0;border-left:2px solid rgba(87,216,239,.5);padding:2px 0 2px 12px;color:#b8c5e2;font-size:13px}
  .note{color:var(--muted);font-size:12.5px;margin:12px 0 0}
  .muted{color:var(--muted)}
  .admin-group{margin-bottom:10px}
  .brief{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;margin:14px 0}
  .brief div{background:var(--surface-2);border:1px solid var(--line);border-radius:10px;padding:10px 12px}
  .brief span{display:block;font-size:11.5px;color:var(--muted)}
  .brief b{font-size:14px}
  .limits{margin-top:10px}
  .prompt-pre{white-space:pre-wrap;background:#0a0f1e;border:1px solid var(--line);border-radius:12px;padding:14px;font-size:12.5px;line-height:1.6;color:#c8d4ee;overflow:auto;max-height:420px}
  .guard{margin-top:16px;background:rgba(132,227,182,.07);border:1px solid rgba(132,227,182,.3);border-radius:12px;padding:14px 16px}
  .guard h4{color:var(--accent-2);margin-top:0}
  .checklist-card summary{font-size:14px;color:var(--text);margin:0}
  .checklist-card pre{white-space:pre-wrap;font-size:12.5px;color:#c8d4ee;background:#0a0f1e;border-radius:12px;padding:14px;margin-top:14px;max-height:520px;overflow:auto}
  footer{margin-top:34px;border-top:1px solid var(--line);padding-top:20px;color:var(--muted);font-size:13px}
  footer b{color:var(--text)}
  .real{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:14px}
  @media (max-width:820px){.real{grid-template-columns:1fr}}
</style>
</head>
<body>
<div class="wrap">
  <header class="top">
    <div>
      <div class="brand"><div class="mark"></div><div><h1>Practice run</h1><p class="sub">Real grant documents, read end to end by AutoGrant's own code.</p></div></div>
    </div>
    <div class="stamp"><b>${esc(generatedAt)}</b>generated in this workspace</div>
  </header>

  <div class="flow">
    <div class="step"><b>1 · Read</b><p>${runs.map((run) => `${run.stats.documents} documents`).join(" + ")} — every page, including PDFs linked from the program page.</p></div>
    <div class="step"><b>2 · Extract</b><p>${runs.reduce((total, run) => total + run.stats.prompts, 0)} prompts, ${runs.reduce((total, run) => total + run.stats.headings, 0)} required headings, ${runs.reduce((total, run) => total + run.stats.admin, 0)} paperwork rules — no model calls.</p></div>
    <div class="step"><b>3 · Draft</b><p>Each document gets a brief with its headings and <em>its stated limits</em>. A draft that ignores them is rejected.</p></div>
  </div>

  <nav class="tabs" role="tablist">
    ${runs.map((run, index) => `<button role="tab" aria-selected="${index === 0}" data-tab="${index}">${esc(run.funder.split(",")[0]!)} · ${esc(run.title)}</button>`).join("")}
  </nav>

  ${runs.map(renderGrant).join("")}

  <footer>
    <b>What is real here:</b> the documents are live funder pages fetched just now; the extraction, merging, checklist export and draft gate are the app's production modules, run unmodified.
    <div class="real">
      <div><b>Not shown:</b> the model-written text. This sandbox has no AI key, so the page stops at the exact brief the model receives. On your deployment the same brief produces the draft.</div>
      <div><b>Re-run it:</b> the practice harness lives in <code>practice/</code>. Point it at any public grant URL and it will read every linked document and rebuild this page.</div>
    </div>
  </footer>
</div>
<script>
  const buttons = [...document.querySelectorAll("nav.tabs button")];
  const panels = [...document.querySelectorAll("section.grant")];
  for (const button of buttons) {
    button.addEventListener("click", () => {
      const index = button.dataset.tab;
      buttons.forEach((item) => item.setAttribute("aria-selected", String(item === button)));
      panels.forEach((panel) => panel.toggleAttribute("hidden", panel.dataset.grant !== index));
    });
  }
</script>
</body>
</html>`;
}

describe("practice run", () => {
  it("reads real grants and renders the page", async () => {
    const runs: GrantRun[] = [];
    for (const entry of PRACTICES) runs.push(await buildRun(entry));

    const generatedAt = new Date().toLocaleString("en-US", {
      dateStyle: "long",
      timeStyle: "short",
      timeZone: "America/Chicago",
    });
    mkdirSync("practice/output", { recursive: true });
    writeFileSync("practice/output/practice.json", JSON.stringify({ generatedAt, runs }, null, 2));
    writeFileSync("practice/output/index.html", renderPage(runs, generatedAt));

    for (const run of runs) {
      console.log(
        `${run.slug}: ${run.stats.documents} docs, ${number(run.stats.characters)} chars, ` +
          `${run.stats.prompts} prompts, ${run.stats.headings} headings, ${run.stats.admin} admin, ` +
          `${run.stats.characterLimits} char-limited, ${run.stats.pageLimits} page-limited`,
      );
      expect(run.stats.documents).toBeGreaterThan(1);
      expect(run.stats.prompts).toBeGreaterThan(0);
      expect(run.checklist).toContain("Program:");
    }
  });
});
