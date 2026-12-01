/**
 * Ten-run South Carolina reading check.
 *
 * It is the same production extractor the app uses, pointed at the programs in
 * the South Carolina / Greenville catalog. It records what the reader could
 * actually see (documents, prompts, criteria, administrative requirements) and
 * keeps going when a page is unreadable, so one blocked page cannot hide the
 * other nine results.
 *
 *   npx vitest run --config practice/practice.config.ts practice/sc-grants.practice.ts
 *
 * Output: practice/output/sc-grants.json
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { readGrantDocumentFromUrl } from "@/lib/ai/grant-source.server";
import { extractAdministrativeRequirementsReport } from "@/lib/grants/admin-requirements";
import { splitDocumentSections } from "@/lib/grants/document-text";
import { extractSectionRequirements } from "@/lib/grants/section-requirements";

const RUNS = [
  {
    slug: "acre-programs",
    title: "SC ACRE Programs",
    funder: "South Carolina Department of Agriculture (ACRE)",
    url: "https://acre-sc.com/programs",
  },
  {
    slug: "acre-advanced-application",
    title: "SC ACRE 2026 Advanced Entrepreneurship Application",
    funder: "South Carolina Department of Agriculture (ACRE)",
    url: "https://acre-sc.com/wp-content/uploads/2026/01/Advanced-Entrepreneurship-Progam-Application-2026.pdf",
  },
  {
    slug: "acre-brochure",
    title: "SC ACRE Program Brochure",
    funder: "South Carolina Department of Agriculture (ACRE)",
    url: "https://acre-sc.com/wp-content/uploads/2025/12/ACREBrochure2025_digital.pdf",
  },
  {
    slug: "greenville-local-roots",
    title: "Greenville Local Roots Grant",
    funder: "Greenville City Economic Development Corporation",
    url: "https://www.greenvillecityedc.org/local-roots-grant-program",
  },
  {
    slug: "greenville-opportunity",
    title: "OpportUnity Community Development Microenterprise Grant",
    funder: "City of Greenville Community Development",
    url: "https://www.greenvillesc.gov/2793/OpportUnity-Community-Development-Grant",
  },
  {
    slug: "amber-grant",
    title: "Amber Grant for Women",
    funder: "WomensNet",
    url: "https://ambergrantsforwomen.com/get-an-amber-grant/apply-now/",
  },
  {
    slug: "verizon-digital-ready",
    title: "Verizon Small Business Digital Ready Grant",
    funder: "Verizon / LISC",
    url: "https://digitalready.verizonwireless.com/funding/details",
  },
  {
    slug: "tory-burch-fellows",
    title: "Tory Burch Fellows",
    funder: "Tory Burch Foundation",
    url: "https://www.toryburchfoundation.org/fellows",
  },
  {
    slug: "nase-growth-grants",
    title: "NASE Growth Grants",
    funder: "National Association for the Self-Employed",
    url: "https://www.nase.org/become-a-member/member-benefits/business-resources/growth-grants",
  },
  {
    slug: "skys-the-limit",
    title: "Sky's the Limit Friends & Family Fund",
    funder: "Sky's the Limit",
    url: "https://www.skysthelimit.org/friends-family-fund",
  },
];

type RunResult = {
  slug: string;
  title: string;
  funder: string;
  url: string;
  ok: boolean;
  elapsedMs: number;
  documents?: number;
  characters?: number;
  sections?: number;
  prompts?: number;
  criteria?: number;
  draftableDocuments?: number;
  adminRequirements?: number;
  notes?: string[];
  error?: string;
};

describe("South Carolina ten-run reading check", () => {
  it("reads ten live programs with the production extractor", async () => {
    const results: RunResult[] = [];

    for (const entry of RUNS) {
      const started = Date.now();
      try {
        const pkg = await readGrantDocumentFromUrl(entry.url);
        const text = pkg.documents.map((document) => document.text).join("\n\n");
        const administrative = extractAdministrativeRequirementsReport(text, {
          sourceUrl: entry.url,
        });

        let sections = 0;
        let prompts = 0;
        let criteria = 0;
        let draftableDocuments = 0;
        for (const document of pkg.documents) {
          sections += splitDocumentSections(document.text).length;
          const report = extractSectionRequirements(
            document.text,
            document.url?.startsWith("https://") ? { sourceUrl: document.url } : {},
          );
          prompts += report.prompts.length;
          criteria += report.criteria.length;
          draftableDocuments += report.documents.length;
        }

        results.push({
          ...entry,
          ok: true,
          elapsedMs: Date.now() - started,
          documents: pkg.documents.length,
          characters: text.length,
          sections,
          prompts,
          criteria,
          draftableDocuments,
          adminRequirements: administrative.items.length,
          notes: pkg.notes,
        });
      } catch (error) {
        results.push({
          ...entry,
          ok: false,
          elapsedMs: Date.now() - started,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    mkdirSync("practice/output", { recursive: true });
    writeFileSync(
      "practice/output/sc-grants.json",
      JSON.stringify({ generatedAt: new Date().toISOString(), runs: results }, null, 2),
    );

    console.log(
      JSON.stringify(
        results.map((result) => ({
          slug: result.slug,
          ok: result.ok,
          documents: result.documents ?? 0,
          prompts: result.prompts ?? 0,
          drafts: result.draftableDocuments ?? 0,
          admin: result.adminRequirements ?? 0,
          error: result.error,
        })),
        null,
        2,
      ),
    );

    expect(results).toHaveLength(RUNS.length);
    expect(results.filter((result) => result.ok).length).toBeGreaterThan(0);
  }, 240_000);
});
