import { describe, expect, it } from "vitest";
import {
  composeLocation,
  evaluateHonestEligibility,
  isOtherCityOnly,
  parseLocation,
  recomposeLocation,
} from "@/lib/grants-gov/rules";
import { grantMatchesLocation } from "@/lib/grants/geography";
import { localRegistry } from "@/lib/grants/sources/local-registry";

describe("location parsing", () => {
  it("separates city and state from the saved location string", () => {
    expect(parseLocation("Davenport, Iowa")).toMatchObject({
      city: "Davenport",
      stateCode: "IA",
      stateName: "Iowa",
      postalCode: "",
      street: "",
      display: "Davenport, Iowa",
    });
    expect(parseLocation("Davenport, IA")).toMatchObject({
      city: "Davenport",
      stateCode: "IA",
      stateName: "Iowa",
    });
  });

  it("recovers street, city, county, state and ZIP from a full address", () => {
    expect(
      parseLocation("123 Main St, Suite 4, Davenport, Scott County, IA 52801-1234"),
    ).toMatchObject({
      street: "123 Main St, Suite 4",
      city: "Davenport",
      county: "Scott County",
      stateCode: "IA",
      postalCode: "52801-1234",
      display: "Davenport, Iowa 52801-1234",
    });
  });

  it("keeps city names that contain a state name", () => {
    expect(parseLocation("New York, NY").city).toBe("New York");
    expect(parseLocation("Kansas City, MO").city).toBe("Kansas City");
    expect(parseLocation("Washington, DC").city).toBe("Washington");
  });

  it("does not mistake a state word inside a city or street for the state", () => {
    expect(parseLocation("Kansas City, Missouri")).toMatchObject({
      city: "Kansas City",
      stateCode: "MO",
      stateName: "Missouri",
    });
    expect(parseLocation("Charleston, West Virginia")).toMatchObject({
      city: "Charleston",
      stateCode: "WV",
      stateName: "West Virginia",
    });
    expect(parseLocation("123 Indiana Ave, Chicago")).toMatchObject({
      city: "Chicago",
      stateCode: "",
      street: "123 Indiana Ave",
    });
  });

  it("finds the state when a ZIP follows it in its own segment", () => {
    expect(parseLocation("Davenport, IA, 52801")).toMatchObject({
      city: "Davenport",
      stateCode: "IA",
      postalCode: "52801",
    });
  });

  it("understands D.C. and traditional state abbreviations", () => {
    expect(parseLocation("Washington, D.C.")).toMatchObject({
      city: "Washington",
      stateCode: "DC",
      stateName: "District of Columbia",
      street: "",
      display: "Washington, District of Columbia",
    });
    expect(parseLocation("Dover, Del.")).toMatchObject({ city: "Dover", stateCode: "DE" });
    expect(parseLocation("Nashville, Tenn.")).toMatchObject({ city: "Nashville", stateCode: "TN" });
    expect(parseLocation("Washington D.C.")).toMatchObject({
      city: "Washington",
      stateCode: "DC",
    });
    expect(parseLocation("Nashville Tenn.")).toMatchObject({
      city: "Nashville",
      stateCode: "TN",
    });
  });

  it("does not match a short city name inside a longer one", () => {
    const nyc = {
      geographicScope: {
        level: "local_county" as const,
        allowedStates: ["NY"],
        allowedCities: ["New York"],
      },
    };
    const york = {
      geographicScope: {
        level: "local_county" as const,
        allowedStates: ["NY"],
        allowedCities: ["York"],
      },
    };
    expect(grantMatchesLocation(nyc, "New York, NY")).toBe(true);
    expect(grantMatchesLocation(york, "New York, NY")).toBe(false);
  });

  it("uses the trailing ZIP, not a PO box or house number", () => {
    expect(parseLocation("PO Box 12345, Davenport, IA 52801")).toMatchObject({
      street: "PO Box 12345",
      city: "Davenport",
      postalCode: "52801",
    });
    expect(parseLocation("12345 Main St, Davenport, IA 52801")).toMatchObject({
      street: "12345 Main St",
      city: "Davenport",
      postalCode: "52801",
    });
  });

  it("does not invent a city when only the state is known", () => {
    expect(parseLocation("Iowa")).toMatchObject({ city: "", stateCode: "IA", stateName: "Iowa" });
    expect(parseLocation("")).toMatchObject({ city: "", stateCode: "", display: "" });
  });

  it("composes the same saved string the settings form shows", () => {
    const location = composeLocation({
      street: "123 Main St",
      city: "Davenport",
      stateCode: "IA",
      postalCode: "52801",
    });
    expect(location).toBe("123 Main St, Davenport, Iowa 52801");
    expect(parseLocation(location)).toMatchObject({
      street: "123 Main St",
      city: "Davenport",
      stateCode: "IA",
      postalCode: "52801",
    });
  });

  it("composes a county address and parses it back", () => {
    const location = composeLocation({
      city: "Davenport",
      county: "Scott County",
      stateCode: "IA",
    });
    expect(location).toBe("Davenport, Scott County, Iowa");
    expect(parseLocation(location)).toMatchObject({
      city: "Davenport",
      county: "Scott County",
      stateCode: "IA",
    });
  });

  it("keeps a saved county and ZIP when the city or street changes, and drops it across a state line", () => {
    const saved = "123 Main St, Davenport, Scott County, IA 52801";
    expect(recomposeLocation(saved, { city: "Bettendorf" })).toBe(
      "123 Main St, Bettendorf, Scott County, Iowa 52801",
    );
    expect(recomposeLocation(saved, { postalCode: "52802" })).toBe(
      "123 Main St, Davenport, Scott County, Iowa 52802",
    );
    // A county cannot cross state lines, so a state change drops it rather than
    // inventing an address; Settings shows the county field so it can be re-entered.
    expect(recomposeLocation(saved, { stateCode: "IL" })).toBe(
      "123 Main St, Davenport, Illinois 52801",
    );
    expect(parseLocation(recomposeLocation(saved, { stateCode: "IL" })).county).toBe("");
    // An explicit county may accompany a new state; clearing it is deliberate.
    expect(recomposeLocation(saved, { stateCode: "IL", county: "Rock Island County" })).toBe(
      "123 Main St, Davenport, Rock Island County, Illinois 52801",
    );
    expect(recomposeLocation(saved, { county: "" })).toBe("123 Main St, Davenport, Iowa 52801");
    expect(parseLocation(recomposeLocation(saved, { city: "Bettendorf" }))).toMatchObject({
      city: "Bettendorf",
      county: "Scott County",
      stateCode: "IA",
      postalCode: "52801",
    });
  });
});

describe("city and county grant matching", () => {
  it("matches a municipal program only when the applicant's city is in its area", () => {
    const davenport = localRegistry.find((grant) => grant.id === "ia-ddp-entrepreneur-grant")!;
    expect(grantMatchesLocation(davenport, "Davenport, IA")).toBe(true);
    expect(grantMatchesLocation(davenport, "Des Moines, IA")).toBe(false);
    expect(grantMatchesLocation(davenport, "Nashville, TN")).toBe(false);
  });

  it("keeps a county program for a matching county and hides it for another city", () => {
    const greene = localRegistry.find(
      (grant) => grant.id === "ia-greene-county-small-business-grant",
    )!;
    expect(grantMatchesLocation(greene, "Jefferson, IA")).toBe(true);
    // A known outside city does not prove the applicant is in Greene County.
    expect(grantMatchesLocation(greene, "Davenport, IA")).toBe(false);
    expect(grantMatchesLocation(greene, "Cedar Rapids, IA")).toBe(false);
    expect(grantMatchesLocation(greene, "Iowa")).toBe(false);
    expect(grantMatchesLocation(greene, "Davenport, Scott County, IA")).toBe(false);
    expect(grantMatchesLocation(greene, "Jefferson, Greene County, IA")).toBe(true);
  });

  it("does not match a longer city to a shorter allowed name", () => {
    const kansas = {
      geographicScope: {
        level: "local_county" as const,
        allowedStates: ["MO"],
        allowedCities: ["Kansas"],
      },
    };
    expect(grantMatchesLocation(kansas, "Kansas City, MO")).toBe(false);
    expect(grantMatchesLocation(kansas, "Kansas, MO")).toBe(true);
    const nyc = {
      geographicScope: {
        level: "local_county" as const,
        allowedStates: ["NY"],
        allowedCities: ["New York"],
      },
    };
    expect(grantMatchesLocation(nyc, "New York City, NY")).toBe(true);
  });

  it("fails closed for a county-only program until the county is known", () => {
    const countyOnly = {
      geographicScope: {
        level: "local_county" as const,
        allowedStates: ["IA"],
        allowedCounties: ["Greene County"],
      },
    };
    expect(grantMatchesLocation(countyOnly, "Iowa")).toBe(false);
    expect(grantMatchesLocation(countyOnly, "Jefferson, IA")).toBe(false);
    expect(grantMatchesLocation(countyOnly, "Jefferson, Greene County, IA")).toBe(true);
  });

  it("does not hide a grant when the applicant has not entered a city yet", () => {
    const davenport = localRegistry.find((grant) => grant.id === "ia-ddp-entrepreneur-grant")!;
    expect(grantMatchesLocation(davenport, "Iowa")).toBe(true);
  });

  it("detects a titled city program that serves a different city", () => {
    expect(isOtherCityOnly("City of Des Moines Small Business Grant", "Davenport, IA")).toBe(true);
    expect(isOtherCityOnly("City of Davenport Small Business Relief", "Davenport, IA")).toBe(false);
    expect(isOtherCityOnly("Town of Normal Microgrant", "Bloomington, IL")).toBe(true);
    expect(isOtherCityOnly("Village of Oak Park Program", "Oak Park, IL")).toBe(false);
    expect(isOtherCityOnly("Statewide Small Business Grant", "Davenport, IA")).toBe(false);
    expect(isOtherCityOnly("City of St. Louis Microgrant", "Saint Louis, MO")).toBe(false);
    expect(isOtherCityOnly("City of New York Small Business Grant", "York, PA")).toBe(true);
  });

  it("rejects a known outside city when the county is unknown", () => {
    const result = evaluateHonestEligibility(
      {
        status: "open",
        cities: ["Jefferson"],
        counties: ["Greene County"],
        states: ["IA"],
      },
      { state: "Iowa", city: "Cedar Rapids" },
    );
    expect(result.eligible).toBe(false);
    expect(result.disqualifierReasons.join(" ")).toContain("Restricted to businesses in");
  });

  it("lets a matching county satisfy a city-or-county program", () => {
    const greene = localRegistry.find(
      (grant) => grant.id === "ia-greene-county-small-business-grant",
    )!;
    const location = "Grand Junction, Greene County, IA";
    expect(grantMatchesLocation(greene, location)).toBe(true);
    const result = evaluateHonestEligibility(
      {
        status: "open",
        cities: ["Jefferson"],
        counties: ["Greene County"],
        states: ["IA"],
      },
      { state: "Iowa", city: "Grand Junction", county: "Greene County" },
    );
    expect(result.eligible).toBe(true);
  });
});

describe("honest eligibility city checks", () => {
  it("explains a city restriction instead of silently rejecting the applicant", () => {
    const result = evaluateHonestEligibility(
      {
        status: "open",
        cities: ["Nashville"],
        states: ["TN"],
      },
      { state: "Tennessee", city: "Memphis" },
    );
    expect(result.eligible).toBe(false);
    expect(result.disqualifierReasons.join(" ")).toContain(
      "Restricted to businesses in: Nashville",
    );
    expect(result.disqualifierReasons.join(" ")).toContain("profile city is Memphis");
  });

  it("asks for a city when the program is city-restricted and the profile has none", () => {
    const result = evaluateHonestEligibility(
      { status: "open", cities: ["Nashville"], states: ["TN"] },
      { state: "Tennessee", city: "" },
    );
    expect(result.eligible).toBe(false);
    expect(result.disqualifierReasons.join(" ")).toContain("Add your city");
  });
});
