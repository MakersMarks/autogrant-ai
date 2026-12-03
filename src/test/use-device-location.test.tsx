import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (serverFn: unknown) => serverFn,
}));

vi.mock("@/lib/location/location.functions", () => ({
  reverseGeocodeDevice: vi.fn(),
}));

import { useDeviceLocation } from "@/lib/location/use-device-location";
import { reverseGeocodeDevice } from "@/lib/location/location.functions";

const davenport = {
  city: "Davenport",
  county: "Scott County",
  stateName: "Iowa",
  stateCode: "IA",
};

type Props = {
  city: string;
  stateCode: string;
  hasLocation: boolean;
  onPlace: (place: typeof davenport & { note: string }) => void;
};

function stubGeo() {
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: {
      getCurrentPosition: (
        success: (position: { coords: { latitude: number; longitude: number } }) => void,
      ) => success({ coords: { latitude: 41.52, longitude: -90.58 } }),
    },
  });
}

beforeEach(() => {
  window.sessionStorage.clear();
  stubGeo();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.mocked(reverseGeocodeDevice).mockReset();
  window.sessionStorage.clear();
});

describe("useDeviceLocation", () => {
  it("does not fill an empty location the applicant cleared after mount", async () => {
    vi.mocked(reverseGeocodeDevice).mockResolvedValue(davenport);
    const onPlace = vi.fn();
    const initial: Props = { city: "Ames", stateCode: "IA", hasLocation: true, onPlace };

    const { rerender } = renderHook((props: Props) => useDeviceLocation(props), {
      initialProps: initial,
    });
    await act(async () => {});

    // The applicant deliberately empties the saved location.
    rerender({ city: "", stateCode: "", hasLocation: false, onPlace });
    await act(async () => {});

    expect(reverseGeocodeDevice).not.toHaveBeenCalled();
    expect(onPlace).not.toHaveBeenCalled();
  });

  it("keeps a location typed while the lookup is still running", async () => {
    let finish!: (place: typeof davenport) => void;
    vi.mocked(reverseGeocodeDevice).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const onPlace = vi.fn();
    const initial: Props = { city: "", stateCode: "", hasLocation: false, onPlace };

    const { rerender, result } = renderHook((props: Props) => useDeviceLocation(props), {
      initialProps: initial,
    });
    await act(async () => {});

    rerender({ city: "Bettendorf", stateCode: "IA", hasLocation: true, onPlace });
    await act(async () => {
      finish(davenport);
    });

    expect(onPlace).not.toHaveBeenCalled();
    expect(result.current.note).toBe("Kept the location you entered while we were looking.");
  });

  it("applies the place and clears the note when the fields are edited afterwards", async () => {
    vi.mocked(reverseGeocodeDevice).mockResolvedValue(davenport);
    const onPlace = vi.fn();
    const initial: Props = { city: "", stateCode: "", hasLocation: false, onPlace };

    const { rerender, result } = renderHook((props: Props) => useDeviceLocation(props), {
      initialProps: initial,
    });
    await act(async () => {});

    expect(onPlace).toHaveBeenCalledWith(expect.objectContaining({ city: "Davenport" }));
    expect(result.current.note).toMatch(/Filled in Davenport, Iowa/);

    rerender({ city: "Davenport", stateCode: "IA", hasLocation: true, onPlace });
    expect(result.current.note).toMatch(/Filled in/);

    rerender({ city: "Bettendorf", stateCode: "IA", hasLocation: true, onPlace });
    expect(result.current.note).toBe("");
  });
});
