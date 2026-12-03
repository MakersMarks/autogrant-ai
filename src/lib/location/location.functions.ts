import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { fetchCensusPlace } from "./census-lookup.server";
import type { DeviceLocation } from "./device-location";

const coordinatesSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

/**
 * Coordinates go through the server, not the browser, because the Census
 * geocoder does not send CORS headers. The call is authenticated so the app
 * cannot be used as an open geocoding proxy.
 */
export const reverseGeocodeDevice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => coordinatesSchema.parse(input))
  .handler(async ({ data }): Promise<DeviceLocation> => fetchCensusPlace(data));
