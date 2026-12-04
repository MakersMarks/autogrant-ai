export function createReviewIssueUrl(input: { rating: number; page: string }) {
  const query = new URLSearchParams({
    title: `Workspace review: ${input.rating}/5`,
    body: [
      `Ease-of-use rating: ${input.rating}/5`,
      `Page: ${input.page}`,
      "",
      "What was confusing or slow:",
      "",
      "What would have made the next step obvious:",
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
