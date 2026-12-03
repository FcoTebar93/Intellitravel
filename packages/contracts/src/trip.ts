import { z } from "zod";

export const paceSchema = z.enum(["relaxed", "balanced", "intensive"], {
  error: "Pace must be relaxed, balanced, or intensive.",
});

export const transportModeSchema = z.literal("walking", {
  error: "Transport mode must be walking.",
});

const interestSchema = z
  .string()
  .trim()
  .min(1, "Interest must not be empty.")
  .max(80, "Interest must be at most 80 characters.");

export const createTripRequestSchema = z.object({
  destinationQuery: z
    .string()
    .trim()
    .min(1, "Destination is required.")
    .max(200, "Destination must be at most 200 characters."),
  durationDays: z
    .number({ error: "Duration must be a whole number of days." })
    .int("Duration must be a whole number of days.")
    .min(1, "Must be between 1 and 7.")
    .max(7, "Must be between 1 and 7."),
  interests: z
    .array(interestSchema)
    .min(1, "At least one interest is required.")
    .max(12, "At most 12 interests are allowed.")
    .transform((items) => {
      const seen = new Set<string>();
      const unique: string[] = [];
      for (const item of items) {
        const key = item.toLocaleLowerCase();
        if (seen.has(key)) {
          continue;
        }
        seen.add(key);
        unique.push(item);
      }
      return unique;
    }),
  freeTextPreferences: z
    .string()
    .trim()
    .max(500, "Preferences must be at most 500 characters.")
    .optional()
    .default(""),
  pace: paceSchema,
  transportMode: transportModeSchema.default("walking"),
});

export const tripSchema = z.object({
  id: z.uuid(),
  destinationQuery: z.string().min(1),
  destinationName: z.string().min(1).nullable(),
  destinationLat: z.number().gte(-90).lte(90).nullable(),
  destinationLon: z.number().gte(-180).lte(180).nullable(),
  durationDays: z.number().int().min(1).max(7),
  interests: z.array(z.string().min(1)).min(1).max(12),
  freeTextPreferences: z.string(),
  pace: paceSchema,
  transportMode: transportModeSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const tripIdSchema = z.uuid({ error: "Trip id must be a UUID." });

export const listTripsResponseSchema = z.object({
  trips: z.array(tripSchema).max(50),
});

export type Pace = z.infer<typeof paceSchema>;
export type CreateTripRequest = z.infer<typeof createTripRequestSchema>;
export type Trip = z.infer<typeof tripSchema>;
export type ListTripsResponse = z.infer<typeof listTripsResponseSchema>;
