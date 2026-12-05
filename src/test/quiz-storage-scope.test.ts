import { beforeEach, describe, expect, it } from "vitest";

import {
  loadQuizAnswers,
  loadQuizNotes,
  quizStorageKeys,
  saveQuizAnswers,
  saveQuizNotes,
  scopeQuizStorage,
} from "@/lib/quiz/storage";

const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";

describe("quiz storage scoping", () => {
  beforeEach(() => {
    window.localStorage.clear();
    scopeQuizStorage(null);
  });

  it("keeps one account's answers out of another account's session", () => {
    scopeQuizStorage(A);
    saveQuizAnswers({ b_industry: "software" });
    saveQuizNotes(["Runs a SaaS company in Davenport."]);

    scopeQuizStorage(B);
    expect(loadQuizAnswers()).toEqual({});
    expect(loadQuizNotes()).toEqual([]);

    scopeQuizStorage(A);
    expect(loadQuizAnswers()).toEqual({ b_industry: "software" });
    expect(loadQuizNotes()).toEqual(["Runs a SaaS company in Davenport."]);
  });

  it("writes nothing and reads nothing while signed out", () => {
    scopeQuizStorage(null);
    saveQuizAnswers({ b_industry: "software" });
    saveQuizNotes(["a note"]);

    expect(loadQuizAnswers()).toEqual({});
    expect(loadQuizNotes()).toEqual([]);
    expect(Object.keys(window.localStorage)).toHaveLength(0);
  });

  it("names the keys by account id", () => {
    expect(quizStorageKeys(A)).toEqual({
      answers: `autogrant.quizAnswers:${A}`,
      notes: `autogrant.quizNotes:${A}`,
    });
  });

  it("discards unowned legacy answers instead of adopting them", () => {
    window.localStorage.setItem("autogrant.quizAnswers", JSON.stringify({ b_industry: "food" }));
    window.localStorage.setItem("autogrant.quizNotes", JSON.stringify(["someone else's note"]));

    scopeQuizStorage(B);

    expect(window.localStorage.getItem("autogrant.quizAnswers")).toBeNull();
    expect(window.localStorage.getItem("autogrant.quizNotes")).toBeNull();
    expect(loadQuizAnswers()).toEqual({});
    expect(loadQuizNotes()).toEqual([]);
  });
});
