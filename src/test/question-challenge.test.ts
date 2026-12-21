import { describe, expect, it } from "vitest";
import { challengeAnswer, hasConcreteDetail } from "@/lib/drafting/question-challenge";

describe("interview challenge question", () => {
  it("asks for the source when the answer leans on an unnamed study", () => {
    expect(challengeAnswer("Studies show that parents need child care.")?.kind).toBe("source");
    expect(challengeAnswer("Everyone knows this town needs more slots.")?.kind).toBe("source");
    expect(challengeAnswer("A 2024 study found 41% of parents lack infant care.")?.kind).toBe(
      "source",
    );
    expect(challengeAnswer("A national survey reports a waiting list in every county.")?.kind).toBe(
      "source",
    );
  });

  it("accepts a named study or a published source as the source", () => {
    expect(
      challengeAnswer(
        "A 2024 study by the University of Iowa found 41% of parents lack infant care.",
      ),
    ).toBeNull();
  });

  it("asks for proof of a claim with no number behind it", () => {
    expect(challengeAnswer("We are the best daycare in the region.")?.kind).toBe("proof");
    expect(challengeAnswer("We are the only licensed provider in the county.")?.kind).toBe("proof");
  });

  it("still asks when a superlative has only a headcount", () => {
    expect(
      challengeAnswer("We are the only licensed provider in Scott County and serve 41 families.")
        ?.kind,
    ).toBe("proof");
  });

  it("accepts a superlative backed by a comparison or a source", () => {
    expect(
      challengeAnswer(
        "We are one of two licensed infant providers in Scott County, per the state registry.",
      ),
    ).toBeNull();
  });

  it("does not read a staffing or equipment need as a population claim", () => {
    expect(challengeAnswer("We need to hire a teacher for the new room.")).toBeNull();
    expect(challengeAnswer("We need another oven before the summer.")).toBeNull();
  });

  it("asks for a local count when a need has none", () => {
    expect(challengeAnswer("There is a big need for infant care here.")?.kind).toBe("number");
    expect(
      challengeAnswer(
        "There is a big need for infant care here; 1,900 infants live in the county.",
      ),
    ).toBeNull();
  });

  it("does not take a bare letter of support as proof", () => {
    expect(challengeAnswer("We have a letter of support from the city.")?.kind).toBe("commitment");
  });

  it("does not read a building need as a population claim", () => {
    expect(challengeAnswer("Our community needs a new roof.")).toBeNull();
  });

  it("accepts the founder's own data as the source", () => {
    expect(challengeAnswer("Our data show we serve 96 families in Scott County.")).toBeNull();
  });

  it("asks whether a partner commitment is signed", () => {
    expect(challengeAnswer("We have a partnership with the city to use the building.")?.kind).toBe(
      "commitment",
    );
    expect(
      challengeAnswer("The city signed a letter of support for the building on March 2."),
    ).toBeNull();
  });

  it("asks for a metric when the answer leans on vague adjectives or quantities", () => {
    expect(challengeAnswer("We have top-tier customer service.")?.kind).toBe("vague");
    expect(challengeAnswer("Our team is passionate and dedicated.")?.kind).toBe("vague");
    expect(challengeAnswer("We serve many happy customers every week.")?.kind).toBe("vague");
    expect(challengeAnswer("The business is very successful in our area.")?.kind).toBe("vague");
    expect(challengeAnswer("We have top-tier customer service.")?.ask).toMatch(/number/i);
    expect(challengeAnswer("We have top-tier customer service.")?.ask).toMatch(/named partner/i);
    expect(
      challengeAnswer("We have extensive experience and a strong track record of success.")?.kind,
    ).toBe("vague");
    expect(challengeAnswer("We support various families in the area.")?.kind).toBe("vague");
  });

  it("accepts a vague-sounding claim once it carries a number, date or named partner", () => {
    expect(
      challengeAnswer("We have top-tier service and 98% on-time delivery in 2026."),
    ).toBeNull();
    expect(
      challengeAnswer("We run a successful business with the University of Iowa since 2021."),
    ).toBeNull();
    expect(
      challengeAnswer("Our dedicated team has served 140 families since March 2025."),
    ).toBeNull();
  });

  it("does not read the verb may as a date and reads named entities", () => {
    expect(hasConcreteDetail("We may help families in our area.")).toBe(false);
    expect(hasConcreteDetail("We Help Families In Our Area.")).toBe(false);
    expect(hasConcreteDetail("Acme Community Clinic will host the workshops.")).toBe(true);
    expect(hasConcreteDetail("We will open a second classroom at our Blairs Ferry location.")).toBe(
      true,
    );
    expect(hasConcreteDetail("We filed a report in May.")).toBe(true);
  });

  it("stays quiet on a plain, checkable answer", () => {
    expect(
      challengeAnswer("We turn away 12 infants a week because the rooms are full."),
    ).toBeNull();
    expect(challengeAnswer("")).toBeNull();
    expect(challengeAnswer("Yes")).toBeNull();
  });
});
