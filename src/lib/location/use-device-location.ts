import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";

import {
  deviceLocationFill,
  deviceLocationMessage,
  locateDevice,
  type DeviceLocation,
} from "./device-location";
import { reverseGeocodeDevice } from "./location.functions";

const REQUESTED_KEY = "autogrant.deviceLocationRequested";

export type DeviceLocationFillResult = DeviceLocation & { note: string };

/**
 * Device location for the two intake forms.
 *
 * When the form has no location yet, the lookup runs automatically once per
 * browser session: the browser's permission prompt is the only interaction, and
 * an already-granted permission fills the fields silently. A saved location is
 * never overwritten, and a failed lookup leaves the fields editable with the
 * button available to try again.
 */
export function useDeviceLocation({
  city,
  stateCode,
  hasLocation,
  onPlace,
}: {
  city: string;
  stateCode: string;
  /** True when the form already has a city or state; automatic lookup is skipped. */
  hasLocation: boolean;
  onPlace: (place: DeviceLocationFillResult) => void;
}) {
  const reverseGeocode = useServerFn(reverseGeocodeDevice);
  const [locating, setLocating] = useState(false);
  const [note, setNote] = useState("");
  const latest = useRef({ city, stateCode });
  const place = useRef(onPlace);
  const autoStarted = useRef(false);
  const applied = useRef<{ city: string; stateCode: string } | null>(null);

  useEffect(() => {
    latest.current = { city, stateCode };
    // Editing after a fill clears the note, so it cannot describe a place that
    // is no longer in the form.
    if (
      applied.current &&
      (applied.current.city !== city || applied.current.stateCode !== stateCode)
    ) {
      applied.current = null;
      setNote("");
    }
  }, [city, stateCode]);

  useEffect(() => {
    place.current = onPlace;
  }, [onPlace]);

  const locate = useCallback(async (): Promise<DeviceLocationFillResult | null> => {
    const started = { ...latest.current };
    setLocating(true);
    setNote("");
    try {
      const found = await locateDevice((coordinates) => reverseGeocode({ data: coordinates }));
      // The applicant may have typed while the permission prompt or lookup was
      // open. Their entry wins; never replace it with the detected place.
      if (latest.current.city !== started.city || latest.current.stateCode !== started.stateCode) {
        setNote("Kept the location you entered while we were looking.");
        return null;
      }
      const filled = deviceLocationFill(found, started);
      applied.current = { city: filled.city, stateCode: filled.stateCode };
      place.current(filled);
      setNote(filled.note);
      return filled;
    } catch (error) {
      setNote(deviceLocationMessage(error));
      return null;
    } finally {
      setLocating(false);
    }
  }, [reverseGeocode]);

  // The automatic lookup is mount-only: a saved location, or one the applicant
  // deliberately clears later, must not start a new detection.
  useEffect(() => {
    if (autoStarted.current) return;
    autoStarted.current = true;
    if (hasLocation) return;
    try {
      // One automatic prompt per tab. A manual click still retries after a
      // denial or timeout.
      if (window.sessionStorage.getItem(REQUESTED_KEY)) return;
      window.sessionStorage.setItem(REQUESTED_KEY, "1");
    } catch {
      // Private mode can block storage; the browser still remembers its answer.
    }
    void locate();
  }, [hasLocation, locate]);

  return { locating, note, locate };
}
