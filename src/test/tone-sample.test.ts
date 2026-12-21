import { describe, expect, it } from "vitest";
import { toneSampleFromFounder } from "@/lib/drafting/tone-sample";

describe("tone sample from founder-edited text", () => {
  it("drops a sentence that carries a number, whole, and keeps the clean one", () => {
    const sample = toneSampleFromFounder(
      "We open the door at six and the first parent is already waiting under the awning. We will open 24 slots in [$X,XXX] by March 2027.",
    );
    expect(sample).toBe(
      "We open the door at six and the first parent is already waiting under the awning.",
    );
    expect(sample).not.toMatch(/\d/u);
  });

  it("drops a need sentence with a number instead of blanking the number in place", () => {
    const sample = toneSampleFromFounder(
      "In 2024, 41% of families in Scott County could not find infant care. Families call our office every week because every room is full.",
    );
    expect(sample).toBe("Families call our office every week because every room is full.");
    expect(sample).not.toContain("In of families");
  });

  it("drops headings and formatting marks", () => {
    expect(toneSampleFromFounder("## Need\n\n**We** serve _families_ well.")).toBe(
      "We serve families well.",
    );
  });

  it("caps the sample and keeps whole sentences", () => {
    const sample = toneSampleFromFounder("We serve families well. ".repeat(60), 80);
    expect(sample.length).toBeLessThanOrEqual(80);
    expect(sample.endsWith(".")).toBe(true);
  });

  it("returns an empty string for a blank or number-only draft", () => {
    expect(toneSampleFromFounder("   ")).toBe("");
    expect(toneSampleFromFounder("2024, 24, 6,800.")).toBe("");
  });

  it("strips AI filler terms while keeping the founder's own diction", () => {
    const sample = toneSampleFromFounder(
      "Furthermore, we gotta utilize the back room for intake. Our folks call the shop the dough room.",
    );
    expect(sample).toContain("gotta use the back room for intake");
    expect(sample).toContain("Our folks call the shop the dough room.");
    expect(sample).not.toMatch(/furthermore|utilize/iu);
  });
});
