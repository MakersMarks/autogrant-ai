import { describe, expect, it } from "vitest";

import {
  createDictationRecognition,
  dictationErrorMessage,
  dictationIsSupported,
  transcriptsFromEvent,
} from "@/lib/speech-dictation";

describe("Stark dictation helpers", () => {
  it("turns microphone errors into actionable sentences", () => {
    expect(dictationErrorMessage("not-allowed")).toMatch(/Allow microphone access/);
    expect(dictationErrorMessage("audio-capture")).toMatch(/No microphone was found/);
    expect(dictationErrorMessage("network")).toMatch(/lost its connection/);
    expect(dictationErrorMessage("something-else")).toMatch(/unexpectedly/);
  });

  it("separates settled words from the words still being recognised", () => {
    const event = {
      resultIndex: 0,
      results: {
        length: 2,
        0: { isFinal: true, 0: { transcript: "Find grants " } },
        1: { isFinal: false, 0: { transcript: "in Iowa" } },
      },
    };

    expect(transcriptsFromEvent(event)).toEqual({ final: "Find grants ", interim: "in Iowa" });
  });

  it("offers no microphone when the browser has no Web Speech API", () => {
    expect(dictationIsSupported()).toBe(false);
    expect(createDictationRecognition()).toBeNull();
  });
});
