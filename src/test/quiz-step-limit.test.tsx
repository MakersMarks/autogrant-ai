import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { QuizStep } from "@/components/autogrant/QuizStep";
import { MAX_QUESTIONS, MORE_QUESTIONS, nextQuestion } from "@/lib/quiz/engine";
import type { QuizAnswers, QuizQuestion } from "@/lib/quiz/types";

/** These questions show a saved value instead of asking for it again. */
const ECHO_IDS = new Set(["b_business_name", "b_city", "b_state"]);

function Harness() {
  const [answers, setAnswers] = useState<QuizAnswers>({});
  return <QuizStep answers={answers} onChange={setAnswers} />;
}

/** Answer the question the component is showing, the way a founder would. */
function answerCurrent(question: QuizQuestion) {
  const firstOption = question.options?.[0]?.label;
  if (ECHO_IDS.has(question.id)) {
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    return;
  }
  if (question.kind === "single" && firstOption) {
    fireEvent.click(screen.getByRole("button", { name: firstOption }));
    return;
  }
  if (question.kind === "boolean") {
    fireEvent.click(screen.getByRole("button", { name: "No" }));
    return;
  }
  if (question.kind === "multi" && firstOption) {
    fireEvent.click(screen.getByRole("button", { name: firstOption }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    return;
  }
  fireEvent.change(screen.getByLabelText(question.prompt), {
    target: { value: question.kind === "number" ? "12" : "Cedar Rapids" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
}

describe("intake quiz limit", () => {
  it("stops at 15 answers and offers 10 more on request", () => {
    render(<Harness />);

    const asked: string[] = [];
    // The answers the test gives, kept beside the component's own copy.
    const answers: QuizAnswers = {};
    for (let step = 0; step < MAX_QUESTIONS; step += 1) {
      const question = nextQuestion(answers, asked);
      expect(question).not.toBeNull();
      if (!question) return;
      answerCurrent(question);
      asked.push(question.id);
      if (ECHO_IDS.has(question.id)) continue;
      if (question.kind === "boolean") answers[question.id] = false;
      else if (question.kind === "number") answers[question.id] = 12;
      else if (question.kind === "text") answers[question.id] = "Cedar Rapids";
      else if (question.kind === "multi")
        answers[question.id] = [question.options?.[0]?.value ?? ""];
      else answers[question.id] = question.options?.[0]?.value ?? "";
    }

    expect(screen.getByText("Intake complete")).toBeTruthy();
    const more = screen.getByRole("button", { name: `Answer ${MORE_QUESTIONS} more questions` });
    fireEvent.click(more);

    const next = nextQuestion(answers, asked);
    expect(next).not.toBeNull();
    if (next) expect(screen.getByText(next.prompt)).toBeTruthy();
  });

  it("skips a question already answered on an earlier wizard step", () => {
    render(
      <QuizStep
        answers={{
          b_entity: "llc",
          b_stage: "established",
          b_industry: "Cafe",
          b_city: "Cedar Rapids",
          b_state: "IA",
          c_goal: 25000,
          c_use: ["equipment"],
        }}
        onChange={() => {}}
        skipQuestionIds={new Set(["b_sector"])}
      />,
    );

    expect(screen.queryByText(/Which of these is closest to what the business does/)).toBeNull();
    expect(screen.getByText(/Which group owns 51%/)).toBeTruthy();
  });
});
