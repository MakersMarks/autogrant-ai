import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applicationFormNote,
  applicationFormText,
  extractApplicationForm,
} from "@/lib/grants/application-form";
import { extractSectionRequirements } from "@/lib/grants/section-requirements";
import { readGrantDocumentFromUrl } from "@/lib/ai/grant-source.server";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("extractApplicationForm", () => {
  it("reads exact questions from a public Google Form in order and skips section headers", () => {
    const formData = [
      null,
      [
        "Tell us about your business.",
        [
          [1, "Section 1 - Business Information", null, 8],
          [2, "Business name", null, 0],
          [3, "What is your biggest business challenge?", null, 1],
          [4, "How will you use the grant money?", null, 1],
          [5, "Which county is your business in?", null, 2],
        ],
      ],
    ];
    const html = `<html><body><script>var FB_PUBLIC_LOAD_DATA_ = ${JSON.stringify(
      formData,
    )};</script></body></html>`;
    const reading = extractApplicationForm(html, "https://docs.google.com/forms/d/e/abc/viewform");
    expect(reading.gate).toBe("public_form");
    expect(reading.questions.map((item) => item.question)).toEqual([
      "What is your biggest business challenge?",
      "How will you use the grant money?",
      "Which county is your business in?",
    ]);
    expect(reading.prompts).toEqual([
      "What is your biggest business challenge?",
      "How will you use the grant money?",
    ]);
  });

  it("reads written questions from a public HTML form and leaves option labels out", () => {
    const html = `
      <form>
        <label for="name">Applicant Name: *</label>
        <input id="name" name="name" type="text" required />
        <label for="email">Email Address *</label>
        <input id="email" name="email" type="email" />
        <label for="agree">Yes</label>
        <input id="agree" name="agree" type="radio" />
        <label for="agree2">No</label>
        <input id="agree2" name="agree" type="radio" />
        <label for="project">Please describe the proposed project: *</label>
        <textarea id="project" name="project" required></textarea>
        <label for="jobs">If yes, please estimate the number of jobs created:</label>
        <input id="jobs" name="jobs" type="text" />
      </form>`;
    const reading = extractApplicationForm(html, "https://scdoc.wufoo.com/forms/example/");
    expect(reading.gate).toBe("public_form");
    expect(reading.prompts).toEqual([
      "Please describe the proposed project:",
      "If yes, please estimate the number of jobs created:",
    ]);
    expect(
      reading.questions.find((item) => item.question === "Please describe the proposed project:"),
    ).toMatchObject({ narrative: true, required: true });
  });

  it("marks a sign-in page as login_required and never invents questions", () => {
    const reading = extractApplicationForm(
      '<html><body><p>Please log in to apply.</p><label for="pw">Password</label><input id="pw" type="password"></body></html>',
      "https://www.grantinterface.com/Home/Logon?urlkey=uwex",
    );
    expect(reading.gate).toBe("login_required");
    expect(reading.portal).toBe("GrantInterface");
    expect(reading.questions).toEqual([]);
    expect(applicationFormNote(reading)).toContain("needs an account on GrantInterface");
    expect(applicationFormNote(reading)).toContain("could not read its exact questions");
  });

  it("marks a JavaScript-only portal as js_only", () => {
    const reading = extractApplicationForm(
      "<html><body><div id='root'>Loading...</div><noscript>JavaScript is required to view this site.</noscript></body></html>",
      "https://co.accessgov.com/dehs-main/Forms/Page/example/1",
    );
    expect(reading.gate).toBe("js_only");
    expect(reading.questions).toEqual([]);
    expect(applicationFormNote(reading)).toContain("loads its form with JavaScript");
  });

  it("turns written questions into extractor-readable lines", () => {
    const reading = extractApplicationForm(
      '<form><label for="q">What is your biggest business challenge?</label><textarea id="q"></textarea></form>',
      "https://example.org/apply",
    );
    const text = applicationFormText(reading);
    expect(text).toContain("Form question: What is your biggest business challenge?");
    const report = extractSectionRequirements(text);
    expect(report.prompts.map((item) => item.question)).toEqual([
      "What is your biggest business challenge?",
    ]);
    expect(report.prompts[0]?.evidenceQuote).toBe(
      "Form question: What is your biggest business challenge?",
    );
  });
});

describe("readGrantDocumentFromUrl application forms", () => {
  it("follows an apply link and adds public form questions to the source text", async () => {
    const formData = [
      null,
      ["Application", [[1, "What is your biggest business challenge?", null, 1]]],
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "https://example.gov/grants") {
          return new Response(
            '<html><body><h1>Example grant</h1><p>Applications are open now.</p><a href="https://docs.google.com/forms/d/e/abc/viewform">Apply now</a></body></html>',
            { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
          );
        }
        if (url === "https://docs.google.com/forms/d/e/abc/viewform") {
          return new Response(
            `<html><body><script>var FB_PUBLIC_LOAD_DATA_ = ${JSON.stringify(
              formData,
            )};</script></body></html>`,
            { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
          );
        }
        return new Response("not found", { status: 404 });
      }),
    );
    const result = await readGrantDocumentFromUrl("https://example.gov/grants");
    expect(result.text).toContain("Form question: What is your biggest business challenge?");
    const report = extractSectionRequirements(result.text);
    expect(report.prompts.map((item) => item.question)).toContain(
      "What is your biggest business challenge?",
    );
  });

  it("adds a plain note when the apply link opens a login page", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "https://example.gov/grants") {
          return new Response(
            '<html><body><h1>Example grant</h1><a href="https://portal.example.org/login">Apply now</a></body></html>',
            { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
          );
        }
        if (url === "https://portal.example.org/login") {
          return new Response(
            '<html><body><p>Sign in to apply with your email address and password.</p><input type="password"></body></html>',
            { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
          );
        }
        return new Response("not found", { status: 404 });
      }),
    );
    const result = await readGrantDocumentFromUrl("https://example.gov/grants");
    expect(result.notes.join(" ")).toContain("needs an account");
    expect(result.notes.join(" ")).toContain("could not read its exact questions");
    expect(result.text).not.toContain("Form question:");
  });
});
