import { stateCodeFromLocation } from "@/lib/grants-gov/rules";
import { nativePlatform } from "@/lib/native/platform";

/**
 * City, county and state read from the device's coordinates. City can be empty:
 * the Census Bureau has no "place" for unincorporated communities, so the form
 * fills the county and state and asks the applicant to type the city.
 *
 * The Census Bureau's public geocoder is used instead of a commercial reverse
 * geocoder because it is the official U.S. source, needs no key or quota, and
 * keeps county and state authoritative. The tradeoffs are deliberate: it sends
 * no CORS headers (hence the authenticated server call) and has no city for
 * unincorporated addresses (hence the editable City field). Nothing is
 * requested until the applicant clicks the location button.
 */
export type DeviceLocation = {
  city: string;
  county: string;
  stateName: string;
  stateCode: string;
};

export type Coordinates = { latitude: number; longitude: number };

/** A message written for the applicant, not for a log. */
export class DeviceLocationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeviceLocationError";
  }
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

type CensusLayerRow = { NAME?: unknown; STUSAB?: unknown };

/**
 * Census layer names are stable but can carry a vintage prefix ("2020 Census
 * States"), so a layer is matched on its exact name or its trailing words.
 */
function layerRows(geographies: Record<string, unknown>, name: string): CensusLayerRow[] {
  const wanted = name.toLowerCase();
  const key = Object.keys(geographies).find((candidate) => {
    const normalized = candidate.toLowerCase();
    return normalized === wanted || normalized.endsWith(` ${wanted}`);
  });
  const rows = key ? geographies[key] : undefined;
  return Array.isArray(rows)
    ? rows.filter((row): row is CensusLayerRow => Boolean(row) && typeof row === "object")
    : [];
}

/** Census place names end in a type word: "Davenport city", "Amana CDP", "San Juan zona urbana". */
function placeName(value: unknown): string {
  return text(value)
    .replace(/\s*\(balance\)$/iu, "")
    .replace(
      /\s+(?:city|town|village|borough|municipality|urban county|zona urbana|comunidad|CDP)$/iu,
      "",
    )
    .trim();
}

/**
 * Read the state, county and city from a Census geocoder `coordinates` answer.
 * Returns null only when no U.S. state can be read; a missing city is normal
 * for rural addresses and is reported to the applicant instead of guessed.
 */
export function parseCensusGeographies(payload: unknown): DeviceLocation | null {
  if (!payload || typeof payload !== "object") return null;
  const geographies = (payload as { result?: { geographies?: unknown } }).result?.geographies;
  if (!geographies || typeof geographies !== "object") return null;
  const rows = geographies as Record<string, unknown>;

  const state = layerRows(rows, "States")[0];
  const stateName = text(state?.NAME);
  const stateCode = (text(state?.STUSAB) || stateCodeFromLocation(stateName)).toUpperCase();
  if (!stateName || !stateCode) return null;

  const county = text(layerRows(rows, "Counties")[0]?.NAME);
  const place =
    layerRows(rows, "Incorporated Places")[0] ?? layerRows(rows, "Census Designated Places")[0];
  return { city: placeName(place?.NAME), county, stateName, stateCode };
}

/**
 * What to put in the form after a lookup, plus the sentence to show. A city is
 * kept only when the state did not change, so an old "Nashville, TN" cannot be
 * combined with a new Iowa state into "Nashville, Iowa".
 */
export function deviceLocationFill(
  place: DeviceLocation,
  current: { city: string; stateCode: string },
): DeviceLocation & { note: string } {
  const sameState = current.stateCode.trim().toUpperCase() === place.stateCode.toUpperCase();
  const keptCity = sameState ? current.city.trim() : "";
  const city = place.city || keptCity;
  const where = place.county ? `${place.county}, ${place.stateName}` : place.stateName;
  if (place.city) {
    return {
      ...place,
      city,
      note: `Filled in ${place.city}, ${place.stateName}. Check it and edit anything that is off.`,
    };
  }
  return {
    ...place,
    city,
    note: keptCity
      ? `Found ${where}. Kept your city, ${keptCity} — check it and edit if needed.`
      : `Found ${where}, but not a city name. Type the city in the City field.`,
  };
}

/**
 * The Census geocoder needs the current benchmark and vintage names; "Current"
 * always resolves to the newest dataset, so this does not need upkeep.
 */
export function censusCoordinatesUrl(latitude: number, longitude: number): string {
  const params = new URLSearchParams({
    x: longitude.toFixed(6),
    y: latitude.toFixed(6),
    benchmark: "Public_AR_Current",
    vintage: "Current_Current",
    format: "json",
    layers: "all",
  });
  return `https://geocoding.geo.census.gov/geocoder/geographies/coordinates?${params.toString()}`;
}

/** Turn a geolocation or geocoder failure into one helpful sentence. */
const applicantFacingMessage =
  /^(?:The U\.S\. Census location service|That location is outside the United States|This browser cannot share a location|Location permission is blocked|Your device could not find a location|Finding your location took too long|We could not get your location)/u;

export function deviceLocationMessage(error: unknown): string {
  if (error instanceof DeviceLocationError) return error.message;
  if (error instanceof Error && applicantFacingMessage.test(error.message)) return error.message;
  const code =
    typeof error === "object" && error && "code" in error
      ? Number((error as { code: unknown }).code)
      : 0;
  if (code === 1) {
    return "Location permission is blocked. Allow it in your browser settings, or type your city and state below.";
  }
  if (code === 2) {
    return "Your device could not find a location right now. Type your city and state below.";
  }
  if (code === 3) {
    return "Finding your location took too long. Try again, or type your city and state below.";
  }
  return "We could not get your location. Type your city and state below.";
}

async function currentPosition(timeoutMs = 12_000): Promise<Coordinates> {
  if (nativePlatform() !== "web") {
    const { Geolocation } = await import("@capacitor/geolocation");
    try {
      let permission = await Geolocation.checkPermissions();
      if (permission.location !== "granted" && permission.coarseLocation !== "granted") {
        permission = await Geolocation.requestPermissions();
      }
      if (permission.location !== "granted" && permission.coarseLocation !== "granted") {
        throw new DeviceLocationError(
          "Location permission is blocked. Allow it in your phone settings, or type your city and state below.",
        );
      }
      const position = await Geolocation.getCurrentPosition({
        enableHighAccuracy: false,
        maximumAge: 5 * 60_000,
        timeout: timeoutMs,
      });
      return { latitude: position.coords.latitude, longitude: position.coords.longitude };
    } catch (error) {
      if (error instanceof DeviceLocationError) throw error;
      if (error instanceof Error && /denied|permission/iu.test(error.message)) {
        throw new DeviceLocationError(
          "Location permission is blocked. Allow it in your phone settings, or type your city and state below.",
        );
      }
      if (error instanceof Error && /timeout|timed out/iu.test(error.message)) {
        throw new DeviceLocationError(
          "Finding your location took too long. Try again, or type your city and state below.",
        );
      }
      throw error;
    }
  }
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(
        new DeviceLocationError(
          "This browser cannot share a location. Type your city and state below.",
        ),
      );
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude }),
      (error) => reject(error),
      { enableHighAccuracy: false, maximumAge: 5 * 60_000, timeout: timeoutMs },
    );
  });
}

/**
 * Ask the device for coordinates, then let the caller resolve them (in this app,
 * through the authenticated server function that calls the Census geocoder).
 */
export async function locateDevice(
  geocode: (coordinates: Coordinates) => Promise<DeviceLocation>,
  position: () => Promise<Coordinates> = currentPosition,
): Promise<DeviceLocation> {
  const coordinates = await position();
  return geocode(coordinates);
}
