import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import ts from "typescript";
import {
  countWords,
  hardSentences,
  readingGrade,
  splitSentences,
  countSyllables,
} from "@/lib/plain-language";

/** Attributes whose text a visitor reads on the page. */
const COPY_ATTRIBUTES = new Set([
  "title",
  "label",
  "description",
  "placeholder",
  "aria-label",
  "alt",
  "heading",
  "message",
]);

const entityClean = (text: string) =>
  text
    .replace(/&apos;/gu, "'")
    .replace(/&quot;/gu, '"')
    .replace(/&amp;/gu, "&")
    .replace(/&ldquo;|&rdquo;|&#8220;|&#8221;/gu, '"')
    .replace(/&mdash;/gu, "—")
    .replace(/\s+/gu, " ")
    .trim();

/** Sentences a visitor can read in a TSX file: JSX text, copy attributes, toasts. */
function visibleSentences(file: string): string[] {
  const source = readFileSync(file, "utf8");
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out: string[] = [];
  const push = (raw: string) => {
    const clean = entityClean(raw);
    for (const sentence of splitSentences(clean)) {
      if (countWords(sentence) >= 5) out.push(sentence);
    }
  };

  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      push(node.text);
    } else if (
      ts.isJsxAttribute(node) &&
      node.initializer &&
      ts.isStringLiteral(node.initializer)
    ) {
      if (COPY_ATTRIBUTES.has(node.name.getText(sf))) push(node.initializer.text);
    } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      // Copy set in a toast, an error, or inline in a JSX child expression.
      const parent = node.parent;
      const isCallArgument =
        parent &&
        ts.isCallExpression(parent) &&
        parent.arguments[0] === node &&
        /(?:^|\.)(?:toast\.(?:success|error|warning|message)|set[A-Z]\w*(?:Error|Message|Status|Note))$/u.test(
          parent.expression.getText(sf),
        );
      const insideCopyAttribute =
        parent &&
        ((ts.isJsxAttribute(parent) && COPY_ATTRIBUTES.has(parent.name.getText(sf))) ||
          (ts.isJsxExpression(parent) &&
            parent.parent &&
            ts.isJsxAttribute(parent.parent) &&
            COPY_ATTRIBUTES.has(parent.parent.name.getText(sf))));
      const isJsxChild =
        parent &&
        ts.isJsxExpression(parent) &&
        parent.parent &&
        (ts.isJsxElement(parent.parent) ||
          ts.isJsxFragment(parent.parent) ||
          ts.isJsxElement(parent.parent.parent ?? parent.parent));
      if (!insideCopyAttribute && (isCallArgument || isJsxChild)) push(node.text);
    } else if (ts.isTemplateExpression(node)) {
      const parent = node.parent;
      if (
        parent &&
        ts.isCallExpression(parent) &&
        parent.arguments[0] === node &&
        /(?:^|\.)(?:toast\.(?:success|error|warning|message)|set[A-Z]\w*(?:Error|Message|Status|Note))$/u.test(
          parent.expression.getText(sf),
        )
      ) {
        for (const span of node.templateSpans) {
          // Only the fixed words; the expressions are numbers or names.
          for (const sentence of splitSentences(span.literal.text.replace(/\s+/gu, " "))) {
            if (countWords(sentence.replace(/[{}].*?[{}]/gu, " ")) >= 5) {
              out.push(sentence.replace(/[{}].*?[{}]/gu, " words ").trim());
            }
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** Screens a founder reads on the way from landing page to a finished draft. */
const USER_FACING_FILES = [
  "src/components/marketing/LandingPage.tsx",
  "src/components/marketing/AboutPage.tsx",
  "src/components/marketing/TrustPage.tsx",
  "src/components/marketing/GrantHubPage.tsx",
  "src/components/marketing/GrantsIndexPage.tsx",
  "src/components/marketing/StateGrantMap.tsx",
  "src/components/marketing/MarketingChrome.tsx",
  "src/components/marketing/StorageNotice.tsx",
  "src/components/marketing/PublicGrantsPreview.tsx",
  "src/routes/privacy.tsx",
  "src/routes/terms.tsx",
  "src/routes/trust.tsx",
  "src/routes/about.tsx",
  "src/components/autogrant/Onboarding.tsx",
  "src/components/autogrant/QuizStep.tsx",
  "src/components/autogrant/SmartMatchQuiz.tsx",
  "src/components/autogrant/StartHere.tsx",
  "src/components/autogrant/ApplicationPath.tsx",
  "src/components/ApplicationTracker.tsx",
  "src/components/autogrant/NotificationBell.tsx",
  "src/components/autogrant/DeadlineCalendar.tsx",
  "src/components/autogrant/NextStepMode.tsx",
  "src/components/autogrant/CopilotDrawer.tsx",
  "src/components/autogrant/IntakeStudio.tsx",
  "src/components/autogrant/DocumentIntakeDialog.tsx",
  "src/components/autogrant/SamRegistrationCheck.tsx",
  "src/components/autogrant/BusinessInterview.tsx",
  "src/components/autogrant/DocumentViewer.tsx",
  "src/components/autogrant/VaultDeleteDialog.tsx",
  "src/components/autogrant/DeleteAccountPanel.tsx",
  "src/components/autogrant/DeadlineStrip.tsx",
  "src/components/autogrant/SubmissionTasksPanel.tsx",
  "src/components/autogrant/SubmissionConfirmationDialog.tsx",
  "src/components/autogrant/BudgetBuilder.tsx",
  "src/components/autogrant/PortalAnswers.tsx",
  "src/components/autogrant/LocalNeedDataPanel.tsx",
  "src/components/autogrant/FunderHistoryPanel.tsx",
  "src/components/autogrant/LiveGrantsFeed.tsx",
  "src/components/EinHelpButton.tsx",
  "src/components/autogrant/GrantSummaryPanel.tsx",
  "src/components/autogrant/GrantNeedsPanel.tsx",
  "src/components/autogrant/EligibilityScreenPanel.tsx",
  "src/components/autogrant/GrantNoticeDialog.tsx",
  "src/components/autogrant/ProposalStudio.tsx",
  "src/components/autogrant/ApplicationRequirementsPreview.tsx",
  "src/components/autogrant/PortalQuestionsPaste.tsx",
  "src/components/autogrant/FunderRubricPanel.tsx",
  "src/components/autogrant/FinalSummaryPanel.tsx",
  "src/components/autogrant/StarkInterview.tsx",
  "src/components/autogrant/StarkStudioChat.tsx",
  "src/components/autogrant/ReadinessInterview.tsx",
  "src/routes/index.tsx",
];

describe("plain-language measure", () => {
  it("counts a simple sentence as easy reading and a dense one as hard", () => {
    expect(countSyllables("cat")).toBe(1);
    expect(countSyllables("EIN")).toBe(1);
    expect(readingGrade("You can apply today. The form is free.")).toBeLessThan(5);
    expect(
      readingGrade(
        "Applicants must demonstrate substantial compliance with the administrative requirements established by the authorizing legislation.",
      ),
    ).toBeGreaterThan(12);
  });

  it("flags long or hard sentences", () => {
    const flagged = hardSentences(
      "We help small businesses find grants. Applicants must demonstrate substantial compliance with the administrative requirements established by the authorizing legislation.",
    );
    expect(flagged).toHaveLength(1);
    expect(flagged[0]?.grade).toBeGreaterThan(9);
  });
});

/**
 * Exact sentences kept on purpose:
 * - the tracker's legal attestation, pinned by application-tracker.test.tsx;
 * - the spelled-out name of the EIN, which is the official term;
 * - the five Cs as the rubric names them;
 * - the Social Security warning, which must name the card as people know it.
 */
const ALLOWED_EXACT = new Set([
  "I submitted this application through the official portal.",
  "EIN means Employer Identification Number.",
  "Compliance, completeness, coherence, consistency, and correctness.",
  "Do not upload your Social Security number.",
]);

describe("user-facing copy stays at a ninth-grade reading level", () => {
  it("keeps every scanned sentence at grade 9 or below, and 22 words or fewer", () => {
    const failures: string[] = [];
    for (const file of USER_FACING_FILES) {
      for (const sentence of visibleSentences(file)) {
        if (ALLOWED_EXACT.has(sentence)) continue;
        const grade = readingGrade(sentence);
        const words = countWords(sentence);
        if (grade > 9 || words > 22) {
          failures.push(`${file}: grade ${grade}, ${words} words — "${sentence}"`);
        }
      }
      // A source file that cannot be read must not pass silently.
      expect(readFileSync(file, "utf8").length).toBeGreaterThan(100);
    }
    expect(failures, failures.slice(0, 40).join("\n")).toEqual([]);
  });
});
