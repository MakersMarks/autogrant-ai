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

function tallySchema(parts: string[]) {
  return [
    parts.map((part) => [
      part,
      [
        ["tag", "span"],
        ["color", "rgb(241, 241, 241)"],
      ],
    ]),
  ];
}

function tallyPage(blocks: unknown[]) {
  return `<html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(
    { props: { pageProps: { blocks } } },
  )}</script></body></html>`;
}

function tallyTitle(question: string | string[]) {
  return {
    type: "TITLE",
    groupType: "QUESTION",
    payload: { safeHTMLSchema: tallySchema(Array.isArray(question) ? question : [question]) },
  };
}

const tallyTextarea = { type: "TEXTAREA", groupType: "TEXTAREA", payload: { isRequired: true } };
const tallyTextField = { type: "INPUT_TEXT", groupType: "INPUT_TEXT", payload: { isRequired: true } };
const tallyChoice = {
  type: "MULTIPLE_CHOICE_OPTION",
  groupType: "MULTIPLE_CHOICE",
  payload: { isRequired: true },
};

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

  it("reads only written-answer questions from a public Tally form", () => {
    const html = tallyPage([
      { type: "FORM_TITLE", groupType: "TEXT", payload: { safeHTMLSchema: [] } },
      tallyTitle("First Name"),
      tallyTextField,
      tallyTitle("Email Address"),
      tallyTextField,
      tallyTitle("What is your age range?"),
      tallyChoice,
      tallyTitle("Which of the below describes you best?"),
      tallyChoice,
      tallyTitle([
        "Briefly describe your business idea or the business you are building.",
        "(What problem does it solve? What will you offer?) 250 words max",
      ]),
      tallyTextarea,
      { type: "PAGE_BREAK", groupType: "PAGE_BREAK", payload: {} },
      tallyTitle("Who does your business help, and how will it make their life better? 250 words max"),
      tallyTextarea,
      tallyTitle(
        "If selected, how would you use the $1,000 grant to move your business forward in the next 90 days? 250 words max",
      ),
      tallyTextarea,
      tallyTitle([
        "What is one concrete step you’ve already taken toward this business?",
        "(ex: research, creating content, etc.) 150 words max",
      ]),
      tallyTextarea,
      tallyTitle("How did you hear about the Business Freedom Grant?"),
      tallyChoice,
    ]);

    const reading = extractApplicationForm(html, "https://tally.so/embed/0QzNO6");
    expect(reading.gate).toBe("public_form");
    expect(reading.portal).toBe("Tally");
    expect(reading.questions.every((item) => item.narrative)).toBe(true);
    expect(reading.prompts).toEqual([
      "Briefly describe your business idea or the business you are building. (What problem does it solve? What will you offer?) 250 words max",
      "Who does your business help, and how will it make their life better? 250 words max",
      "If selected, how would you use the $1,000 grant to move your business forward in the next 90 days? 250 words max",
      "What is one concrete step you’ve already taken toward this business? (ex: research, creating content, etc.) 150 words max",
    ]);

    const report = extractSectionRequirements(applicationFormText(reading));
    expect(report.prompts.map((item) => item.maxWords)).toEqual([250, 250, 250, 150]);
  });

  it("leaves profile text inputs and choice questions out of HTML form prompts", () => {
    const html = `
      <form>
        <label for="year">What Year Was Your Business Established? (If Applicable)</label>
        <input id="year" type="text" />
        <label for="city">What City Do You Currently Reside In?</label>
        <input id="city" type="text" required />
        <label for="revenue">What Is Your Current Monthly Revenue?</label>
        <select id="revenue"><option>Under $5,000</option></select>
        <label for="best">Which Of The Below Describes You Best?</label>
        <select id="best"><option>Self Employed</option></select>
        <label for="hear">How Did You Hear About The Legacy Grant?</label>
        <input id="hear" type="radio" value="Referral" />
        <label for="use">What Will You Use This Grant For?</label>
        <textarea id="use"></textarea>
      </form>`;
    const reading = extractApplicationForm(html, "https://christmasgrant.com/");
    expect(reading.gate).toBe("public_form");
    expect(reading.prompts).toEqual(["What Will You Use This Grant For?"]);
  });

  it("drops profile and choice labels that appear in raw notice text", () => {
    const report = extractSectionRequirements(
      [
        "What Year Was Your Business Established? (If Applicable)",
        "What City Do You Currently Reside In?",
        "What Is Your Current Monthly Revenue?",
        "Which Of The Below Describes You Best?",
        "How Did You Hear About The Legacy Grant?",
        "What Race(S) Do You Identify As? Select All That Apply",
        "Do You Currently Have An Active Business, Or Are You In The Idea/Planning Stage?",
        "Is Your Business Legally Registered (Ex: LLC Or Corporation)?",
        "What Year Did You Begin Working On Or Operating Your Business?",
        "What Will You Use This Grant For?",
      ].join("\n"),
    );
    expect(report.prompts.map((item) => item.question)).toEqual([
      "What Will You Use This Grant For?",
    ]);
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

  it("reads an embedded Tally form once and ignores same-page fragment links", async () => {
    const tally = tallyPage([
      tallyTitle(
        "Briefly describe your business idea or the business you are building. (What problem does it solve? What will you offer?) 250 words max",
      ),
      tallyTextarea,
      tallyTitle("What is one concrete step you’ve already taken toward this business? 150 words max"),
      tallyTextarea,
      tallyTitle("How did you hear about the Business Freedom Grant?"),
      tallyChoice,
    ]);
    const requested: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        requested.push(url);
        if (url === "https://businessfreedomgrant.com/") {
          return new Response(
            `<html><body><h1>Business Freedom Grant</h1>
             <p>Apply now for the $1,000 grant.</p>
             <a href="#form">Apply now</a><a href="#">Check the steps</a>
             <iframe data-tally-src="https://tally.so/embed/0QzNO6?alignLeft=1&hideTitle=1" src="about:blank"></iframe>
             </body></html>`,
            { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
          );
        }
        if (url === "https://tally.so/embed/0QzNO6") {
          return new Response(tally, {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          });
        }
        return new Response("not found", { status: 404 });
      }),
    );
    const result = await readGrantDocumentFromUrl("https://businessfreedomgrant.com/");
    expect(requested).toEqual(["https://businessfreedomgrant.com/", "https://tally.so/embed/0QzNO6"]);
    expect(result.documents).toHaveLength(2);
    expect(result.text).toContain(
      "Form question: Briefly describe your business idea or the business you are building.",
    );
    const report = extractSectionRequirements(result.text);
    expect(report.prompts.map((item) => item.question)).toEqual([
      "Briefly describe your business idea or the business you are building. (What problem does it solve? What will you offer?) 250 words max",
      "What is one concrete step you’ve already taken toward this business? 150 words max",
    ]);
    expect(report.prompts.map((item) => item.maxWords)).toEqual([250, 150]);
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
