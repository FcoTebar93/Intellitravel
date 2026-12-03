import { z } from "zod";
import { DEMO_TRIP_ID } from "./demo.js";

/** Config pública de la app (sin secretos) para la UI. */
export const appConfigSchema = z.object({
  demoReadOnly: z.boolean(),
  demoTripId: z.uuid().default(DEMO_TRIP_ID),
});

export type AppConfig = z.infer<typeof appConfigSchema>;
