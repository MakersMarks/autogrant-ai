/**
 * Minimal Web Speech API bridge for dictating a message to Stark.
 *
 * The DOM lib does not ship SpeechRecognition in every TypeScript version and
 * Chromium still exposes it as `webkitSpeechRecognition`, so the shapes below
 * are the only ones this app relies on.
 */
type RecognitionAlternative = { transcript: string };
type RecognitionResult = { isFinal: boolean; [index: number]: RecognitionAlternative };
type RecognitionResultList = { length: number; [index: number]: RecognitionResult };

export type RecognitionEvent = { resultIndex: number; results: RecognitionResultList };
export type RecognitionErrorEvent = { error: string };

export interface DictationRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type RecognitionConstructor = new () => DictationRecognition;

function recognitionConstructor(): RecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const candidate = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return candidate.SpeechRecognition ?? candidate.webkitSpeechRecognition ?? null;
}

/** True when this browser exposes the Web Speech API. */
export function dictationIsSupported(): boolean {
  return recognitionConstructor() !== null;
}

/** Null when the browser cannot take dictation, so no microphone is offered. */
export function createDictationRecognition(): DictationRecognition | null {
  const Constructor = recognitionConstructor();
  if (!Constructor) return null;
  try {
    return new Constructor();
  } catch {
    return null;
  }
}

/**
 * SpeechRecognition reports every result of the session on each event, so the
 * caller keeps what is already final and only displays the tail that is still
 * being recognised.
 */
export function transcriptsFromEvent(event: RecognitionEvent): {
  final: string;
  interim: string;
} {
  let final = "";
  let interim = "";
  for (let index = event.resultIndex; index < event.results.length; index += 1) {
    const result = event.results[index];
    if (!result) continue;
    const transcript = result[0]?.transcript ?? "";
    if (result.isFinal) final += transcript;
    else interim += transcript;
  }
  return { final, interim };
}

/** One actionable sentence for a SpeechRecognition error code. */
export function dictationErrorMessage(code: string): string {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "The browser blocked the microphone. Allow microphone access for this site, then press the mic again.";
    case "audio-capture":
      return "No microphone was found. Check that one is connected, or type your message.";
    case "network":
      return "Dictation lost its connection. Check your connection and try again, or type your message.";
    case "no-speech":
      return "I didn't hear anything. Press the mic and try again.";
    default:
      return "Dictation stopped unexpectedly. Press the mic to try again, or type your message.";
  }
}
