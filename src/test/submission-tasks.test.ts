import { describe, expect, it } from "vitest";
import {
  buildFilingGuide,
  buildNoticeTasks,
  openRequiredTasks,
  parseTaskProgress,
  type NoticeTask,
} from "@/lib/drafting/submission-tasks";

const notice = `Applicants must hold an active SAM.gov registration and UEI. Complete SF-424 and SF-424A.
Attach two letters of support. A 1:1 match is required. W-9 required.`;

const tasks = (input: Parameters<typeof buildNoticeTasks>[0] = {}) =>
  buildNoticeTasks({ deadline: "2027-03-31", today: "2026-12-12", ...input }, { includeSam: true });

describe("notice submission tasks", () => {
  it("hides the SAM.gov task from the default task list", () => {
    const list = buildNoticeTasks({
      deadline: "2027-03-31",
      today: "2026-12-12",
      noticeText: notice,
    });
    expect(list.map((task) => task.key)).not.toContain("registration:sam");
    const sf424 = list.find((task) => task.key === "form:sf424");
    expect(sf424?.hint).not.toMatch(/UEI/u);
    expect(list.map((task) => task.key)).toContain("form:sf424");
  });

  it("turns the forms, letters and registrations the notice names into tasks", () => {
    const labels = tasks({ noticeText: notice }).map((task) => task.label);
    expect(labels).toContain("Activate SAM.gov registration and keep the UEI handy");
    expect(labels).toContain("Complete the application form (SF-424)");
    expect(labels).toContain("Complete the budget form (SF-424A)");
    expect(labels).toContain("Collect the signed letters of support");
    expect(labels).toContain("Show where the match or cost share comes from");
    expect(labels).toContain("Sign and attach the W-9");
  });

  it("dates each task back from the funder's close date", () => {
    const byKey = new Map(tasks({ noticeText: notice }).map((task) => [task.key, task]));
    expect(byKey.get("registration:sam")?.dueDate).toBe("2027-03-10");
    expect(byKey.get("letter:support")?.dueDate).toBe("2027-03-21");
    expect(byKey.get("form:sf424")?.dueDate).toBe("2027-03-24");
    expect(byKey.get("submit:portal")?.dueDate).toBe("2027-03-31");
  });

  it("marks immediate uploads and long-lead third-party attachments apart", () => {
    const list = tasks({
      noticeText: notice,
      evidence: [
        { name: "Vendor quote for ovens", mandatory: true, leadTime: "long_lead" },
        { name: "W-9", mandatory: true, leadTime: "immediate" },
      ],
    });
    const quote = list.find((task) => /Vendor quote for ovens/u.test(task.label));
    const w9 = list.find((task) => /Attach W-9/u.test(task.label));
    const support = list.find((task) => task.key === "letter:support");
    expect(quote?.leadTime).toBe("long_lead");
    expect(w9?.leadTime).toBe("immediate");
    expect(support?.leadTime).toBe("long_lead");
  });

  it("gives no date when the notice posts none", () => {
    for (const task of buildNoticeTasks({ noticeText: notice })) {
      expect(task.dueDate).toBeUndefined();
    }
  });

  it("does not show a date that has already passed", () => {
    const byKey = new Map(
      tasks({ noticeText: notice, today: "2027-03-25" }).map((task) => [task.key, task]),
    );
    expect(byKey.get("registration:sam")?.dueDate).toBeUndefined();
    expect(byKey.get("submit:portal")?.dueDate).toBe("2027-03-31");
  });

  it("lists the documents, the budget and the limits the notice sets", () => {
    const list = tasks({
      documents: [{ label: "Project narrative" }],
      budgetRequired: true,
      wordLimits: { "Project narrative": 1500 },
      pageLimits: { Approach: 3 },
    });
    const keys = list.map((task) => task.key);
    expect(keys).toContain("document:project narrative");
    expect(keys).toContain("budget:main");
    const limit = list.find((task) => task.key === "limit:words:project narrative");
    expect(limit?.required).toBe(false);
    expect(limit?.label).toContain("1,500 words");
  });

  it("blocks only required tasks that are still open", () => {
    const list = tasks({ noticeText: notice, wordLimits: { Need: 500 } });
    const progress = { "registration:sam": true };
    const open = openRequiredTasks(list, parseTaskProgress(progress));
    expect(open.some((task: NoticeTask) => task.key === "registration:sam")).toBe(false);
    expect(open.some((task: NoticeTask) => task.key === "limit:words:need")).toBe(false);
    expect(open.some((task: NoticeTask) => task.key === "submit:portal")).toBe(true);
  });

  it("names the portal only when the notice names it", () => {
    const federal = buildFilingGuide({
      noticeText: "Submit the application in Grants.gov. A Workspace is required.",
      deadline: "2027-03-31",
    });
    expect(federal.portal).toBe("Grants.gov");
    expect(federal.namedInNotice).toBe(true);
    expect(federal.closeDate).toBe("2027-03-31");
    expect(federal.steps[1]?.title).toBe("Create or open a Workspace");

    const plain = buildFilingGuide({ noticeText: "Email the form to the funder." });
    expect(plain.portal).toBe("the funder's portal");
    expect(plain.namedInNotice).toBe(false);
    expect(plain.closeDate).toBeUndefined();
    expect(plain.steps.map((step) => step.title)).toContain("Start the application");
  });

  it("links the funder's own page when the record carries one", () => {
    const guide = buildFilingGuide({
      noticeText: "Submit in Grants.gov.",
      portalUrl: "https://example.gov/apply",
    });
    expect(guide.portalUrl).toBe("https://example.gov/apply");
    expect(buildFilingGuide({}).portalUrl).toBeUndefined();
    expect(buildFilingGuide({ portalUrl: "javascript:alert(1)" }).portalUrl).toBeUndefined();
  });

  it("ignores junk in saved progress", () => {
    expect(parseTaskProgress({ good: true, bad: "yes", other: false })).toEqual({ good: true });
    expect(parseTaskProgress(null)).toEqual({});
  });
});
