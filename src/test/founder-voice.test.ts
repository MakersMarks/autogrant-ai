import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useFounderVoice } from "@/components/autogrant/use-founder-voice";

describe("useFounderVoice", () => {
  it("mirrors founder diction without AI filler terms", () => {
    const { result } = renderHook(() => useFounderVoice());
    result.current.recordGenerated("statement_of_need", [
      { body: "We serve families in Cedar Rapids." },
    ]);
    result.current.recordEdit(
      "statement_of_need",
      0,
      "We serve families in Cedar Rapids. Furthermore, we gotta utilize the back room for intake. Our folks call the shop the dough room.",
    );
    const sample = result.current.toneSample("statement_of_need");
    expect(sample).toContain("gotta use the back room for intake");
    expect(sample).toContain("Our folks call the shop the dough room.");
    expect(sample).not.toMatch(/furthermore|utilize/iu);
    expect(sample).not.toContain("We serve families in Cedar Rapids.");
  });
});
