import { parseLocation, recomposeLocation } from "@/lib/grants-gov/rules";
import { useDeviceLocation } from "./use-device-location";

/**
 * City/state editing for the two intake forms, on top of the saved location
 * string. One hook owns the rules both forms must follow:
 *
 * - edits recompose the whole saved location, so street, ZIP and county survive;
 * - changing to a different state clears the city, because "Nashville, Iowa"
 *   was never a real place;
 * - the automatic lookup runs only for an empty location, and a failed one
 *   leaves the fields editable.
 */
export function useLocationFields(
  location: string,
  updateLocation: (updater: (current: string) => string) => void,
) {
  const place = parseLocation(location);

  const setCity = (city: string) =>
    updateLocation((current) => recomposeLocation(current, { city }));

  const setState = (stateCode: string) =>
    updateLocation((current) => {
      // A city that belongs to a different, already-saved state must not travel
      // with the new one. A city typed before any state was chosen is the
      // applicant's own entry for this state, so it is kept.
      const savedState = parseLocation(current).stateCode;
      const stateChanged =
        Boolean(savedState) && savedState.toUpperCase() !== stateCode.toUpperCase();
      return recomposeLocation(current, stateChanged ? { city: "", stateCode } : { stateCode });
    });

  const {
    locating,
    note: locationNote,
    locate: fillLocationFromDevice,
  } = useDeviceLocation({
    city: place.city,
    stateCode: place.stateCode,
    // The automatic lookup is skipped when either field is already saved.
    hasLocation: Boolean(place.city || place.stateCode),
    onPlace: (filled) =>
      updateLocation((current) =>
        recomposeLocation(current, {
          city: filled.city,
          stateCode: filled.stateCode,
          // A county the Census could not name must not erase a saved one.
          ...(filled.county ? { county: filled.county } : {}),
        }),
      ),
  });

  return { place, locating, locationNote, fillLocationFromDevice, setCity, setState };
}
