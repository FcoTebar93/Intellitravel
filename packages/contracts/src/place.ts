import { z } from "zod";

export const placeProviderSchema = z.enum(["mock", "osm", "google"]);

export const placeCategorySchema = z.enum([
  "museum",
  "restaurant",
  "nightlife",
  "park",
  "temple",
  "viewpoint",
  "other",
]);

export const placeSchema = z.object({
  id: z.uuid(),
  provider: placeProviderSchema,
  providerPlaceId: z.string().min(1).max(255),
  name: z.string().min(1).max(200),
  category: placeCategorySchema,
  tags: z.array(z.string().min(1).max(80)).max(24),
  latitude: z.number().gte(-90).lte(90),
  longitude: z.number().gte(-180).lte(180),
  address: z.string().min(1).max(300).nullable(),
  website: z.url().nullable(),
  wikipediaUrl: z.url().nullable(),
  sourceUrl: z.url().nullable(),
  attribution: z.string().min(1).max(300),
  lastFetchedAt: z.iso.datetime(),
});

export const placeSearchQuerySchema = z.object({
  lat: z.coerce.number().gte(-90).lte(90),
  lon: z.coerce.number().gte(-180).lte(180),
  radiusMeters: z.coerce
    .number()
    .int()
    .min(200)
    .max(15_000)
    .optional()
    .default(1200),
  categories: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .transform((value, context) => {
      const parts = value
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part.length > 0);
      if (parts.length === 0) {
        context.addIssue({
          code: "custom",
          message: "At least one category is required.",
        });
        return z.NEVER;
      }
      if (parts.length > 6) {
        context.addIssue({
          code: "custom",
          message: "At most 6 categories are allowed.",
        });
        return z.NEVER;
      }

      const categories: PlaceCategory[] = [];
      for (const part of parts) {
        const parsed = placeCategorySchema.safeParse(part);
        if (!parsed.success) {
          context.addIssue({
            code: "custom",
            message: `Unknown category: ${part}`,
          });
          return z.NEVER;
        }
        if (!categories.includes(parsed.data)) {
          categories.push(parsed.data);
        }
      }
      return categories;
    }),
  limit: z.coerce.number().int().min(1).max(40).optional().default(20),
});

export const placeSearchResponseSchema = z.object({
  places: z.array(placeSchema),
  provider: z.enum(["mock", "overpass", "google"]),
});

export const placeIdSchema = z.uuid({ error: "Place id must be a UUID." });

/** Optional thumbnail from an enrichment source (e.g. Wikipedia REST summary). */
export const placeImageSchema = z.object({
  url: z.url(),
  attribution: z.string().min(1).max(300),
  width: z.number().int().positive().max(4000).nullable(),
  height: z.number().int().positive().max(4000).nullable(),
});

/** Optional text from an external source (e.g. Wikipedia): untrusted data. */
export const placeEnrichmentSchema = z.object({
  extract: z.string().max(2000).nullable(),
  sourceUrl: z.url().nullable(),
  sourceLabel: z.string().min(1).max(80),
  fetchedAt: z.iso.datetime().nullable(),
  /** Optional media; absent on older clients / official-site scrapes. */
  image: placeImageSchema.nullable().optional(),
});

/**
 * Provider-reported opening hours (ADR-0015). Never invent; `openNow` may be
 * null when the source does not state live status.
 */
export const placeOpeningHoursSchema = z.object({
  weekdayText: z.array(z.string().min(1).max(160)).max(7),
  openNow: z.boolean().nullable(),
  sourceLabel: z.string().min(1).max(80),
  sourceUrl: z.url().nullable(),
  fetchedAt: z.iso.datetime().nullable(),
});

export const placeDetailsSchema = placeSchema.extend({
  enrichment: placeEnrichmentSchema.nullable(),
  /** Optional scrape of an allowlisted official museum page (exhibitions, etc.). */
  officialSite: placeEnrichmentSchema.nullable(),
  /** Optional scrape of the place's own `website` URL (ADR-0010). */
  websitePage: placeEnrichmentSchema.nullable(),
  /** Optional structured Wikidata claims (architecture, inception, heritage). */
  wikidata: placeEnrichmentSchema.nullable(),
  /** Optional weekday hours from Places / mock (ADR-0015). */
  openingHours: placeOpeningHoursSchema.nullable(),
});

export type PlaceProviderName = z.infer<typeof placeProviderSchema>;
export type PlaceCategory = z.infer<typeof placeCategorySchema>;
export type Place = z.infer<typeof placeSchema>;
export type PlaceImage = z.infer<typeof placeImageSchema>;
export type PlaceEnrichment = z.infer<typeof placeEnrichmentSchema>;
export type PlaceOpeningHours = z.infer<typeof placeOpeningHoursSchema>;
export type PlaceDetails = z.infer<typeof placeDetailsSchema>;
export type PlaceSearchQuery = z.infer<typeof placeSearchQuerySchema>;
export type PlaceSearchResponse = z.infer<typeof placeSearchResponseSchema>;
