import { describe, expect, it } from "vitest";
import {
  isSbirTopicsIndexDown,
  isSbirTopicsNoResults,
  parseSbirSolicitations,
  parseSbirTopicsHtml,
  sbirToUnifiedGrant,
  shouldSearchSbirSolicitations,
} from "@/lib/grants-gov/sbir";

describe("SBIR solicitation response parsing", () => {
  it("normalizes official API records while accepting only HTTPS detail links", () => {
    expect(
      parseSbirSolicitations([
        {
          solicitation_title: "Open innovation topic",
          agency: "NSF",
          program: "SBIR",
          phase: "I",
          close_date: "2026-12-01",
          current_status: "Open",
          solicitation_topics: [{ topic_title: "Food safety" }, { topic_number: "NSF-26-01" }],
          solicitation_agency_url: "https://agency.gov/notice",
        },
      ]),
    ).toEqual([
      {
        title: "Open innovation topic",
        agency: "NSF",
        program: "SBIR",
        phase: "I",
        closeDate: "2026-12-01",
        status: "Open",
        topics: ["Food safety", "NSF-26-01"],
        agencyUrl: "https://agency.gov/notice",
      },
    ]);
  });

  it("rejects malformed result sets instead of presenting them as empty", () => {
    expect(() => parseSbirSolicitations({ message: "maintenance" })).toThrow(
      /unexpected solicitation response/,
    );
    expect(() => parseSbirSolicitations([{ solicitation_title: "" }])).toThrow(/without a title/);
    expect(
      parseSbirSolicitations([
        { solicitation_title: "Example", solicitation_agency_url: "javascript:alert(1)" },
      ])[0]?.agencyUrl,
    ).toBeNull();
  });

  it("adds relevant open SBIR topics to the unified grant feed and drops expired topics", () => {
    const solicitation = parseSbirSolicitations([
      {
        solicitation_title: "Open innovation topic",
        agency: "NSF",
        program: "SBIR",
        phase: "I",
        close_date: "2026-12-01",
        solicitation_topics: [{ topic_title: "Food safety" }],
      },
    ])[0]!;
    const grant = sbirToUnifiedGrant(solicitation, new Date("2026-11-22T00:00:00Z"));

    expect(grant).toMatchObject({
      poolTier: "federal",
      grantTier: "Federal",
      eligibleEntityTypes: ["for_profit"],
      geographicScope: { level: "national" },
      directApplyUrl: "https://www.sbir.gov/topics",
    });
    expect(grant?.awardCeiling).toBe(0);
    expect(sbirToUnifiedGrant(solicitation, new Date("2026-12-02T00:00:00Z"))).toBeNull();
    expect(sbirToUnifiedGrant({ ...solicitation, closeDate: "", status: "Closed" })).toBeNull();
  });

  it("only searches SBIR for relevant profile sectors or innovation-related queries", () => {
    expect(shouldSearchSbirSolicitations("ST", "Food service", [])).toBe(true);
    expect(shouldSearchSbirSolicitations("BC", "Catering", ["innovation grants"])).toBe(true);
    expect(shouldSearchSbirSolicitations("BC", "Catering", ["local equipment"])).toBe(false);
  });
});

describe("SBIR Topics page parsing", () => {
  // Shape of one result on https://www.sbir.gov/topics?status=Open: the title
  // link, a status/date paragraph, then the agency seal, description and tags.
  const result = (id: string, title: string, extra = "") =>
    `<h3 class="margin-top-2 line-height-sans-5"><a href="/topics/${id}">${title}</a></h3>` +
    `<p class="margin-bottom-205"><span class="margin-right-1 padding-x-105 bg-green radius-sm text-white text-no-uppercase margin-top-1 font-sans-sm">Open</span> ` +
    `<b>Release Date:</b> November 4, 2026&nbsp;&nbsp;<span class="border-left-05 border-primary-lighter">&nbsp;&nbsp;<b>Open Date:</b> December 2, 2026</span>` +
    `&nbsp;&nbsp;<span class="border-left-05 border-primary-lighter">&nbsp;&nbsp;<b>Close Date:</b> January 6, 2027</span></p>` +
    `<div class="grid-row padding-bottom-4 margin-bottom-4"><div class="grid-col-12">` +
    `<img src="sites/all/themes/sbir/dist/img/govt-seals/dod-seal-small.png" alt="Seal of the Agency: DOD"></div>` +
    `<div class="grid-col-12"><p class="measure-6">${extra || "Official topic description."}</p>` +
    `<p class="margin-right-1 padding-x-105 bg-base-dark radius-sm text-white text-no-uppercase margin-top-1">SBIR</p>` +
    `<p class="margin-right-1 padding-x-105 bg-base-dark radius-sm text-white text-no-uppercase margin-top-1">BOTH</p>` +
    `</div></div>`;

  it("reads live topic rows, dates, agency, tags, and stable topic links", () => {
    const html =
      result("13073", "Cloud analytics &amp; security", "The Navy&#8217;s data systems.") +
      result("13110", "Tunneling Magnetoresistive Magnetometers") +
      `<h3 class="margin-top-2 line-height-sans-5"><a href="/not-a-topic">Broken row</a></h3>`;

    const parsed = parseSbirTopicsHtml(html);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      topicId: "13073",
      title: "Cloud analytics & security",
      agency: "DOD",
      program: "SBIR",
      phase: "",
      closeDate: "2027-01-06",
      status: "Open",
      agencyUrl: "https://www.sbir.gov/topics/13073",
    });
    expect(parsed[0]?.topics[0]).toContain("Navy’s data systems");

    const grant = sbirToUnifiedGrant(parsed[0]!, new Date("2026-12-02T00:00:00Z"));
    expect(grant).toMatchObject({
      id: "sbir-topic-13073",
      title: "Cloud analytics & security",
      deadline: "2027-01-06",
      closeDate: "2027-01-06",
      directApplyUrl: "https://www.sbir.gov/topics/13073",
      funderName: "DOD (SBIR)",
    });
  });

  it("returns no rows for a genuine empty result page instead of inventing topics", () => {
    expect(parseSbirTopicsHtml("<html><body><p>No results</p></body></html>")).toEqual([]);
  });

  it("recognizes SBIR.gov's index-regeneration page as a source outage", () => {
    const shell =
      '<html><body><div id="edit-header"><span>Index not found, pardon our dust while we regenerate this data.</span></div></body></html>';
    expect(isSbirTopicsIndexDown(shell)).toBe(true);
    expect(isSbirTopicsIndexDown(result("13073", "Cloud analytics"))).toBe(false);
    expect(isSbirTopicsIndexDown("<html><body><p>No results</p></body></html>")).toBe(false);
  });

  it("accepts explicit no-results markup, including the existing empty-page fixture", () => {
    expect(isSbirTopicsNoResults("<p>No results</p>")).toBe(true);
    expect(isSbirTopicsNoResults("<strong>No</strong>&nbsp;results found.")).toBe(true);
    expect(isSbirTopicsNoResults("<p>There are no matching topics.</p>")).toBe(true);
    expect(isSbirTopicsNoResults(result("13073", "Cloud analytics"))).toBe(false);
    expect(isSbirTopicsNoResults("Index not found, pardon our dust")).toBe(false);
    expect(isSbirTopicsNoResults('<h3 class="margin-top-2 line-height-sans-5">Broken</h3>')).toBe(
      false,
    );
    expect(isSbirTopicsNoResults('<script>const empty = "No results";</script><p>Topics</p>')).toBe(
      false,
    );
  });

  it("does not present a closed topic as open", () => {
    const closed = result("999", "Closed topic").replace(">Open</span>", ">Closed</span>");
    const parsed = parseSbirTopicsHtml(closed);
    expect(parsed[0]?.status).toBe("Closed");
    expect(sbirToUnifiedGrant(parsed[0]!, new Date("2026-12-02T00:00:00Z"))).toBeNull();
  });
});
