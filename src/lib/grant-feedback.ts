/** A reviewer gets 300 words to say what is actually going on, no more. */
export const REVIEW_NOTE_MAX_WORDS = 300;

export function countReviewWords(text: string) {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/** Clamp pasted text to the word limit instead of rejecting the whole review. */
export function limitReviewWords(text: string) {
  if (countReviewWords(text) <= REVIEW_NOTE_MAX_WORDS) return text;
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, REVIEW_NOTE_MAX_WORDS)
    .join(" ");
}

export function createReviewIssueUrl(input: {
  rating?: number | null;
  note?: string;
  page: string;
}) {
  const rating = input.rating ?? null;
  const note = limitReviewWords(input.note ?? "").trim();
  const query = new URLSearchParams({
    title: rating ? `Workspace review: ${rating}/5` : "Workspace review: written feedback",
    body: [
      `Ease-of-use rating: ${rating ? `${rating}/5` : "not given"}`,
      `Page: ${input.page}`,
      "",
      "What's going on (my words):",
      note || "(nothing written yet)",
      ...(note
        ? []
        : ["", "What was confusing or slow:", "", "What would have made the next step obvious:"]),
      "",
      "Sent from the in-app review prompt. Edit or delete anything before posting.",
    ].join("\n"),
  });
  return `https://github.com/MakersMarks/autogrant-ai/issues/new?${query.toString()}`;
}

export function createGrantIssueUrl(input: {
  id: string;
  title: string;
  sourceUrl?: string | null;
}) {
  const query = new URLSearchParams({
    title: `Grant listing issue: ${input.title}`,
    body: [
      "Please review this grant listing.",
      `Grant ID: ${input.id}`,
      `Listing URL: ${input.sourceUrl || "Not provided"}`,
      "",
      "Issue type: closed / incorrect eligibility / broken link / other",
      "Details:",
    ].join("\n"),
  });
  return `https://github.com/MakersMarks/autogrant-ai/issues/new?${query.toString()}`;
}
