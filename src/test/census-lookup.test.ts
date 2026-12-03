import { describe, expect, it, vi } from "vitest";

import { fetchCensusPlace } from "@/lib/location/census-lookup.server";

const davenport = {
  result: {
    geographies: {
      States: [{ NAME: "Iowa", STUSAB: "IA" }],
      Counties: [{ NAME: "Scott County" }],
      "Incorporated Places": [{ NAME: "Davenport city" }],
    },
  },
};

function fetcher(response: unknown): typeof fetch {
  return vi.fn(async () => response) as unknown as typeof fetch;
}

const coordinates = { latitude: 41.52, longitude: -90.58 };

describe("fetchCensusPlace", () => {
  it("returns the place from the Census answer", async () => {
    await expect(
      fetchCensusPlace(coordinates, fetcher({ ok: true, json: async () => davenport })),
    ).resolves.toEqual({
      city: "Davenport",
      county: "Scott County",
      stateName: "Iowa",
      stateCode: "IA",
    });
  });

  it("asks the applicant to type the place when the network fails", async () => {
    const failing = vi.fn(async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;

    await expect(fetchCensusPlace(coordinates, failing)).rejects.toThrow(
      /Census location service could not be reached/,
    );
  });

  it("treats a non-OK response as unreachable", async () => {
    await expect(
      fetchCensusPlace(coordinates, fetcher({ ok: false, json: async () => ({}) })),
    ).rejects.toThrow(/could not be reached/);
  });

  it("does not leak unreadable responses", async () => {
    const unreadable = fetcher({
      ok: true,
      json: async () => {
        throw new Error("not json");
      },
    });

    await expect(fetchCensusPlace(coordinates, unreadable)).rejects.toThrow(
      /answer we could not read/,
    );
  });

  it("rejects coordinates the Census Bureau cannot place in a state", async () => {
    const empty = { result: { geographies: {} } };

    await expect(
      fetchCensusPlace(coordinates, fetcher({ ok: true, json: async () => empty })),
    ).rejects.toThrow(/outside the United States/);
  });
});
