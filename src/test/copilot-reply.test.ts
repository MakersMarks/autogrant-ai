import { describe, expect, it } from "vitest";
import { salvageCopilotReply } from "@/lib/ai/copilot-reply";

describe("salvageCopilotReply", () => {
  it("keeps the reply text when the model adds a stray brace", () => {
    expect(
      salvageCopilotReply(
        '{"reply": "That is okay. The W-9 is a free IRS form."}, "action": {"type": "none"}}',
      ),
    ).toBe("That is okay. The W-9 is a free IRS form.");
  });

  it("unescapes quotes inside the reply", () => {
    expect(salvageCopilotReply('{"reply": "Say \\"hello\\" first."}, "action": {}}')).toBe(
      'Say "hello" first.',
    );
  });

  it("recovers a reply that contains a raw line break", () => {
    expect(
      salvageCopilotReply('{"reply": "First line.\n\nSecond line.", "action": {"type": "none"}}'),
    ).toBe("First line.\n\nSecond line.");
  });

  it("keeps an unescaped quote inside the reply", () => {
    expect(
      salvageCopilotReply(
        '{"reply": "An email says you \\"won\\" a grant. Did you apply?", "action": {"type": "none"}}',
      ),
    ).toBe('An email says you "won" a grant. Did you apply?');
  });

  it("returns null when there is no reply field", () => {
    expect(salvageCopilotReply("That is okay. Let me help.")).toBeNull();
  });
});
