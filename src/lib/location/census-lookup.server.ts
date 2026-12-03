import {
  DeviceLocationError,
  censusCoordinatesUrl,
  parseCensusGeographies,
  type Coordinates,
  type DeviceLocation,
} from "./device-location";

const RETRY_MESSAGE =
  "The U.S. Census location service could not be reached. Type your city and state below.";

/**
 * Ask the Census Bureau's geocoder for the place at these coordinates. Kept
 * separate from the server function so every failure branch is testable.
 */
export async function fetchCensusPlace(
  coordinates: Coordinates,
  fetcher: typeof fetch = fetch,
): Promise<DeviceLocation> {
  let response: Response;
  try {
    response = await fetcher(censusCoordinatesUrl(coordinates.latitude, coordinates.longitude), {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    throw new DeviceLocationError(RETRY_MESSAGE);
  }
  if (!response.ok) throw new DeviceLocationError(RETRY_MESSAGE);

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new DeviceLocationError(
      "The U.S. Census location service returned an answer we could not read. Type your city and state below.",
    );
  }
  const place = parseCensusGeographies(payload);
  if (!place) {
    throw new DeviceLocationError(
      "That location is outside the United States, or the Census Bureau could not place it. Type your city and state below.",
    );
  }
  return place;
}
