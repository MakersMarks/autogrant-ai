import { describe, expect, it } from "vitest";
import {
  factLine,
  factQuestionFor,
  factQuestionsFromText,
} from "@/lib/drafting/fact-questions";

describe("questions for bracketed facts", () => {
  it("asks for a city and state", () => {
    const question = factQuestionFor("[City]");
    expect(question.label).toBe("City");
    expect(question.question).toBe("Which city and state?");
  });

  it("asks for a dollar amount without echoing the placeholder shape", () => {
    const question = factQuestionFor("[$X,XXX]");
    expect(question.label).toBe("Amount");
    expect(question.question).toBe("What dollar amount?");
  });

  it("asks for a month and year", () => {
    expect(factQuestionFor("[Month Year]").question).toBe("What month and year?");
  });

  it("asks for a count when the bracket is only an X", () => {
    const question = factQuestionFor("[X]");
    expect(question.label).toBe("Number");
    expect(question.question).toBe("What number?");
  });

  it("keeps a named subject in the question", () => {
    expect(factQuestionFor("[Total project cost]").question).toMatch(/Total project cost/);
  });

  it("builds one question per distinct bracket", () => {
    const questions = factQuestionsFromText(
      "## Need\nWe serve [City] families with [X] staff in [$X,XXX] of work, mostly in [City].",
    );
    expect(questions.map((question) => question.placeholder)).toEqual([
      "[City]",
      "[X]",
      "[$X,XXX]",
    ]);
  });

  it("stops asking a fact once a saved fact starts with its label", () => {
    const questions = factQuestionsFromText("We serve [City] families.", ["City: Cedar Rapids"]);
    expect(questions).toHaveLength(0);
  });

  it("saves each answer as one readable fact line", () => {
    expect(factLine(factQuestionFor("[City]"), "  Cedar Rapids  ")).toBe("City: Cedar Rapids");
  });

  it("caps the list so one draft cannot flood the studio", () => {
    const text = Array.from({ length: 20 }, (_, index) => `[Fact ${index}]`).join(" ");
    expect(factQuestionsFromText(text)).toHaveLength(12);
  });
});
