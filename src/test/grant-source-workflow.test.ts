import { afterEach, describe, expect, it, vi } from "vitest";
import {
  grantsGovOpportunityIdFromUrl,
  readGrantDocumentFromUrl,
  readGrantsGovOpportunity,
} from "@/lib/ai/grant-source.server";

vi.mock("@/lib/ai/documents.server", () => ({
  extractDocumentText: async (bytes: Uint8Array) => new TextDecoder().decode(bytes),
}));

const application = `<form action="/submissions">
  <label for="project">How would the funding support your project?</label>
  <textarea id="project" maxlength="500" required></textarea>
</form>`;
const applicationUrl = "https://agency.example.gov/submissions/new";
const noticeResponse = () =>
  new Response("Official guidelines and budget requirements.", {
    headers: { "content-type": "application/pdf" },
  });
const applicationResponse = () =>
  new Response(application, {
    headers: { "content-type": "text/html" },
  });

afterEach(() => vi.unstubAllGlobals());

describe("official grant application sources", () => {
  it("reads both federal notice attachments and a separate agency application URL", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL) => {
        const address = new URL(url);
        if (address.pathname.endsWith("/fetchOpportunity")) {
          return Response.json({
            id: 123456,
            opportunityTitle: "Federal project funding",
            synopsisAttachmentFolders: [
              {
                folderType: "Full Announcement",
                synopsisAttachments: [{ id: 123, fileName: "Notice.pdf" }],
              },
            ],
            synopsisDocumentURLs: [applicationUrl, applicationUrl],
          });
        }
        return address.toString() === applicationUrl ? applicationResponse() : noticeResponse();
      }),
    );

    const result = await readGrantsGovOpportunity("123456");
    expect(result.documents.map(({ kind }) => kind)).toEqual(["html", "pdf", "html"]);
    expect(result.documents[2]?.applicationFields).toEqual([
      {
        id: "project",
        label: "How would the funding support your project?",
        required: true,
        maxCharacters: 500,
      },
    ]);
    expect(result.truncated).toBe(false);
  });

  it("follows application and Word notice links and reports unread sources", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL) => {
        const { pathname } = new URL(url);
        if (pathname === "/funding")
          return new Response(
            `
        <a href="/submissions/new">Apply</a>
        <a href="/files/rules.docx">Download</a>`,
            {
              headers: { "content-type": "text/html" },
            },
          );
        if (pathname === "/submissions/new") return applicationResponse();
        return new Response(null, { status: 401 });
      }),
    );

    const result = await readGrantDocumentFromUrl("https://agency.example.gov/funding");
    expect(result.documents[1]?.applicationFields?.[0]?.maxCharacters).toBe(500);
    expect(result.truncated).toBe(true);
    expect(result.notes.join("\n")).toContain("HTTP 401");
  });

  it("derives a Grants.gov opportunity ID from its official listing URL", () => {
    expect(
      grantsGovOpportunityIdFromUrl("https://www.grants.gov/search-results-detail/123456"),
    ).toBe("123456");
    expect(
      grantsGovOpportunityIdFromUrl("https://agency.example.gov/opportunity/123456"),
    ).toBeNull();
  });
});
