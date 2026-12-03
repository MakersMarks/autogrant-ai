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
 *
 * The fields are read back from the saved location, which is also what grant
 * matching and drafts use. A bare city that is exactly a state name ("Washington")
 * therefore parses as that state and leaves the City field empty; the city has to
 * be typed again after the intended state is chosen.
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
      const saved = parseLocation(current);
      // A city that belongs to a different, already-saved state must not travel
      // with the new one: "Nashville, Iowa" was never a real place. The same is
      // true of a foreign city ("Monrovia, Iowa"), while a city typed before any
      // state was chosen is the applicant's own entry and is kept.
      const stateChanged =
        Boolean(saved.stateCode) && saved.stateCode.toUpperCase() !== stateCode.toUpperCase();
      const foreignCity = Boolean(saved.countryCode) && saved.countryCode !== "US";
      return recomposeLocation(
        current,
        stateChanged || foreignCity ? { city: "", stateCode } : { stateCode },
      );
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
