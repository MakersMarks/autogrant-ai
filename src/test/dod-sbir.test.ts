import { describe, expect, it } from "vitest";
import {
  isOpenTopic,
  isPreReleaseTopic,
  topicToSiteGrant,
} from "../../scripts/sync-dod-sbir.mjs";

const TODAY = "2026-12-14";

const topic = {
  topicStatus: "Open",
  topicCode: "DAF27BZ02-DV017",
  topicId: "00666ee72df54731b00a556f0a34ea49_86780",
  topicTitle:
    "Low - Cost Neuromorphic Edge Intelligence for Persistent Autonomous Change Detection and Machine Situational Memory",
  topicStartDate: Date.parse("2026-12-02T05:00:00Z"),
  topicEndDate: Date.parse("2027-01-06T17:00:00Z"),
  program: "SBIR",
  component: "USAF",
  solicitationTitle: "DoW SBIR 2027 BAA",
  cycleName: "DOD_SBIR_2027_P1_CBZ",
  releaseNumber: 2,
};

describe("DoD SBIR/STTR source", () => {
  it("keeps a topic only while DSIP says Open and today is inside its window", () => {
    expect(isOpenTopic(topic, TODAY)).toBe(true);
    expect(isOpenTopic({ ...topic, topicStatus: "Pre-Release" }, TODAY)).toBe(false);
    expect(isOpenTopic({ ...topic, topicStatus: "Closed" }, TODAY)).toBe(false);
    expect(isOpenTopic(topic, "2026-12-01")).toBe(false);
    expect(isOpenTopic(topic, "2027-01-07")).toBe(false);
  });

  it("maps a topic to a dated, sourced site_grants row", () => {
    const row = topicToSiteGrant(topic, new Date("2026-12-14T00:00:00Z"))!;
    expect(row.id).toBe("dod-sbir-daf27bz02-dv017");
    expect(row.funder_name).toBe("U.S. Department of Defense (USAF)");
    expect(row.deadline).toBe("2027-01-06");
    expect(row.close_date).toBe("2027-01-06");
    expect(row.open_date).toBe("2026-12-02");
    expect(row.source_system).toBe("dod_sbir_dsip");
    expect(row.direct_apply_url).toBe(
      "https://www.dodsbirsttr.mil/topics-app/?baa=DOD_SBIR_2027_P1_CBZ&release=2",
    );
    expect(row.summary_text).toContain("Low - Cost Neuromorphic Edge Intelligence");
    expect(row.summary_text).toContain("2027-01-06");
    expect(row.summary_text).toContain("Find topic DAF27BZ02-DV017 in the release list.");
    expect(row.eligible_entity_types).toEqual(["for_profit"]);
    expect(row.award_ceiling).toBe(0);
  });

  it("writes a pre-release topic as upcoming, with its future open date", () => {
    const preRelease = {
      ...topic,
      topicStatus: "Pre-Release",
      topicStartDate: Date.parse("2027-01-06T05:00:00Z"),
      topicEndDate: Date.parse("2027-02-03T17:00:00Z"),
    };
    expect(isPreReleaseTopic(preRelease, TODAY)).toBe(true);
    expect(isPreReleaseTopic(topic, TODAY)).toBe(false);

    const row = topicToSiteGrant(preRelease, new Date("2026-12-14T00:00:00Z"))!;
    expect(row.status).toBe("upcoming");
    expect(row.open_date).toBe("2027-01-06");
    expect(row.close_date).toBe("2027-02-03");
    expect(row.summary_text).toContain("Pre-release");
    expect(row.summary_text).toContain("Find topic DAF27BZ02-DV017 in the release list.");
  });

  it("falls back to the topic search when the cycle or release is missing", () => {
    const row = topicToSiteGrant(
      { ...topic, cycleName: "", releaseNumber: 0 },
      new Date("2026-12-14T00:00:00Z"),
    )!;
    expect(row.direct_apply_url).toBe(
      "https://www.dodsbirsttr.mil/topics-app/?topic=DAF27BZ02-DV017",
    );
  });

  it("drops a record with no topic code or no title", () => {
    expect(topicToSiteGrant({ ...topic, topicCode: "" })).toBeNull();
    expect(topicToSiteGrant({ ...topic, topicTitle: "" })).toBeNull();
  });
});
