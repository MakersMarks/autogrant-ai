import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DeviceLocationError,
  censusCoordinatesUrl,
  deviceLocationFill,
  deviceLocationMessage,
  locateDevice,
  parseCensusGeographies,
} from "@/lib/location/device-location";

const davenport = {
  result: {
    geographies: {
      States: [{ NAME: "Iowa", STUSAB: "IA" }],
      Counties: [{ NAME: "Scott County" }],
      "Incorporated Places": [{ NAME: "Davenport city" }],
    },
  },
};

const ruralIowa = {
  result: {
    geographies: {
      States: [{ NAME: "Iowa", STUSAB: "IA" }],
      Counties: [{ NAME: "Jefferson County" }],
      "County Subdivisions": [{ NAME: "Center township" }],
    },
  },
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("parseCensusGeographies", () => {
  it("reads the city, county and state of a U.S. location", () => {
    expect(parseCensusGeographies(davenport)).toEqual({
      city: "Davenport",
      county: "Scott County",
      stateName: "Iowa",
      stateCode: "IA",
    });
  });

  it("keeps a rural county and state but leaves the city for the applicant", () => {
    expect(parseCensusGeographies(ruralIowa)).toEqual({
      city: "",
      county: "Jefferson County",
      stateName: "Iowa",
      stateCode: "IA",
    });
  });

  it("reads a Census Designated Place and strips its type suffix", () => {
    const payload = {
      result: {
        geographies: {
          ...davenport.result.geographies,
          "Incorporated Places": [],
          "Census Designated Places": [{ NAME: "Amana CDP" }],
        },
      },
    };
    expect(parseCensusGeographies(payload)?.city).toBe("Amana");
  });

  it("matches layers that carry a vintage prefix", () => {
    const payload = {
      result: {
        geographies: {
          "2020 Census States": [{ NAME: "Iowa", STUSAB: "IA" }],
          "2020 Census Counties": [{ NAME: "Scott County" }],
        },
      },
    };
    expect(parseCensusGeographies(payload)).toMatchObject({
      stateName: "Iowa",
      county: "Scott County",
    });
  });

  it("rejects an answer with no readable state", () => {
    expect(parseCensusGeographies({ result: { geographies: {} } })).toBeNull();
    expect(parseCensusGeographies({})).toBeNull();
    expect(parseCensusGeographies(null)).toBeNull();
  });
});

describe("censusCoordinatesUrl", () => {
  it("sends longitude as x, latitude as y and the current benchmark", () => {
    const url = new URL(censusCoordinatesUrl(41.52, -90.58));
    expect(url.origin + url.pathname).toBe(
      "https://geocoding.geo.census.gov/geocoder/geographies/coordinates",
    );
    expect(url.searchParams.get("x")).toBe("-90.580000");
    expect(url.searchParams.get("y")).toBe("41.520000");
    expect(url.searchParams.get("benchmark")).toBe("Public_AR_Current");
    expect(url.searchParams.get("vintage")).toBe("Current_Current");
    expect(url.searchParams.get("format")).toBe("json");
  });
});

describe("deviceLocationMessage", () => {
  it("names the permission, availability and timeout problems", () => {
    expect(deviceLocationMessage({ code: 1 })).toMatch(/permission is blocked/);
    expect(deviceLocationMessage({ code: 2 })).toMatch(/could not find a location/);
    expect(deviceLocationMessage({ code: 3 })).toMatch(/took too long/);
    expect(deviceLocationMessage(new Error("boom"))).toMatch(/could not get your location/);
    expect(deviceLocationMessage(undefined)).toMatch(/could not get your location/);
  });

  it("keeps a message written for the applicant", () => {
    expect(deviceLocationMessage(new DeviceLocationError("Type it instead."))).toBe(
      "Type it instead.",
    );
  });
});

describe("deviceLocationFill", () => {
  const place = {
    city: "Davenport",
    county: "Scott County",
    stateName: "Iowa",
    stateCode: "IA",
  };

  it("fills the city and says what was found", () => {
    expect(deviceLocationFill(place, { city: "Nashville", stateCode: "TN" })).toMatchObject({
      city: "Davenport",
      stateCode: "IA",
      note: expect.stringMatching(/Filled in Davenport, Iowa/),
    });
  });

  it("drops an old city when the location is in another state", () => {
    const filled = deviceLocationFill(
      { ...place, city: "" },
      { city: "Nashville", stateCode: "TN" },
    );
    expect(filled.city).toBe("");
    expect(filled.stateCode).toBe("IA");
    expect(filled.note).toMatch(/Type the city in the City field/);
  });

  it("keeps a typed city when the location is in the same state", () => {
    const filled = deviceLocationFill(
      { ...place, city: "" },
      { city: "Bettendorf", stateCode: "IA" },
    );
    expect(filled.city).toBe("Bettendorf");
    expect(filled.note).toMatch(/Kept your city, Bettendorf/);
  });

  it("names the state when no county came back", () => {
    const filled = deviceLocationFill(
      { ...place, city: "", county: "" },
      { city: "", stateCode: "IA" },
    );
    expect(filled.note).toMatch(/Found Iowa, but not a city name/);
  });
});

describe("locateDevice", () => {
  const position = async () => ({ latitude: 41.52, longitude: -90.58 });

  it("passes the device coordinates to the server lookup", async () => {
    const geocode = vi.fn(async () => ({
      city: "Davenport",
      county: "Scott County",
      stateName: "Iowa",
      stateCode: "IA",
    }));

    await expect(locateDevice(geocode, position)).resolves.toMatchObject({
      city: "Davenport",
      stateCode: "IA",
    });
    expect(geocode).toHaveBeenCalledWith({ latitude: 41.52, longitude: -90.58 });
  });

  it("surfaces the server's own message when the lookup fails", async () => {
    const geocode = async () => {
      throw new DeviceLocationError("The U.S. Census location service could not be reached.");
    };

    await expect(locateDevice(geocode, position)).rejects.toThrow(/Census location service/);
  });

  it("surfaces a denied permission from the device", async () => {
    const geocode = vi.fn();
    const denied = async () => {
      throw { code: 1 };
    };

    await expect(locateDevice(geocode, denied)).rejects.toMatchObject({ code: 1 });
    expect(geocode).not.toHaveBeenCalled();
  });

  it("explains when the browser cannot share a location at all", async () => {
    vi.stubGlobal("navigator", {});

    await expect(locateDevice(vi.fn())).rejects.toThrow(/cannot share a location/);
  });
});
