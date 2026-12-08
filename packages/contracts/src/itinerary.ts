import { z } from "zod";
import { placeCategorySchema, placeProviderSchema } from "./place.js";
import { routeGeometrySchema, routeProviderSchema } from "./route.js";

export const itineraryStatusSchema = z.enum(["draft", "ready", "stale"]);
export const itineraryCreatedBySchema = z.enum(["assistant", "user"]);
export const openingStatusSchema = z.enum([
  "unknown",
  "reported_open",
  "reported_closed",
]);

export const modeEstimateSchema = z.object({
  distanceMeters: z.number().nonnegative().nullable(),
  durationSeconds: z.number().nonnegative().nullable(),
  available: z.boolean(),
});

export const stopPlaceSnapshotSchema = z.object({
  id: z.uuid(),
  provider: placeProviderSchema,
  providerPlaceId: z.string().min(1),
  name: z.string().min(1),
  category: placeCategorySchema,
  latitude: z.number().gte(-90).lte(90),
  longitude: z.number().gte(-180).lte(180),
  /** Copied from the Place at plan time; may be null for older revisions. */
  address: z.string().min(1).max(300).nullable(),
  sourceUrl: z.url().nullable(),
});

export const itineraryStopSchema = z.object({
  id: z.uuid(),
  placeId: z.uuid(),
  position: z.number().int().min(1).max(8),
  estimatedVisitMinutes: z.number().int().min(15).max(240),
  reason: z.string().min(1).max(300),
  openingStatus: openingStatusSchema,
  place: stopPlaceSnapshotSchema,
});

export const modeGeometriesSchema = z.object({
  walking: routeGeometrySchema.nullable(),
  cycling: routeGeometrySchema.nullable(),
  driving: routeGeometrySchema.nullable(),
  transit: routeGeometrySchema.nullable(),
});

const emptyModeGeometries = {
  walking: null,
  cycling: null,
  driving: null,
  transit: null,
} as const;

/**
 * `geometries` is the source of truth per travel mode.
 * `geometry` remains as a walking alias for older clients/tests.
 */
export const routeSegmentSchema = z
  .object({
    id: z.uuid(),
    fromStopId: z.uuid().nullable(),
    toStopId: z.uuid(),
    estimates: z.object({
      walking: modeEstimateSchema,
      cycling: modeEstimateSchema,
      driving: modeEstimateSchema,
      transit: modeEstimateSchema.default({
        distanceMeters: null,
        durationSeconds: null,
        available: false,
      }),
    }),
    /** Optional short summary when transit was calculated (bus/rail/transfers). */
    transitSummary: z.string().max(200).nullable().default(null),
    geometries: modeGeometriesSchema.optional(),
    geometry: routeGeometrySchema.nullable(),
    provider: routeProviderSchema,
    calculatedAt: z.iso.datetime(),
    isEstimate: z.boolean(),
  })
  .transform((segment) => {
    const geometries = {
      ...emptyModeGeometries,
      ...segment.geometries,
    };
    const walking = geometries.walking ?? segment.geometry;
    return {
      ...segment,
      geometries: {
        ...geometries,
        walking,
      },
      geometry: walking,
    };
  });

export const itineraryDaySchema = z.object({
  id: z.uuid(),
  dayNumber: z.number().int().min(1).max(7),
  title: z.string().min(1).max(120),
  notes: z.string().max(500),
  stops: z.array(itineraryStopSchema).max(8),
  segments: z.array(routeSegmentSchema).max(8),
});

export const itinerarySchema = z.object({
  id: z.uuid(),
  tripId: z.uuid(),
  status: itineraryStatusSchema,
  revisionNumber: z.number().int().min(1),
  planningSummary: z.string().min(1).max(500),
  createdBy: itineraryCreatedBySchema,
  days: z.array(itineraryDaySchema).min(1).max(7),
  warnings: z.array(z.string().min(1).max(300)).max(20),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const generateItineraryRequestSchema = z.object({
  additionalInstructions: z.string().trim().max(500).optional().default(""),
});

/** Structured itinerary edit from the UI (Epic 8.2). */
export const editItineraryRequestSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("remove"),
    placeId: z.uuid(),
    dayNumber: z.number().int().min(1).max(7).optional(),
  }),
  z.object({
    action: z.literal("add"),
    placeId: z.uuid(),
    dayNumber: z.number().int().min(1).max(7),
  }),
  z.object({
    action: z.literal("move"),
    placeId: z.uuid(),
    dayNumber: z.number().int().min(1).max(7),
  }),
]);

export const editItineraryResponseSchema = z.object({
  reply: z.string().max(4000),
  clarification: z.boolean(),
  itineraryUpdated: z.boolean(),
  itinerary: itinerarySchema.nullable(),
});

/** Structured stop selection returned by a language model. Never trusted as-is. */
export const itineraryStopProposalSchema = z.object({
  placeId: z.uuid(),
  dayNumber: z.number().int().min(1).max(7),
  reason: z.string().min(1).max(300),
});

export const itineraryProposalSchema = z.object({
  planningSummary: z.string().min(1).max(500),
  stops: z.array(itineraryStopProposalSchema).min(1).max(56),
});

export type ItineraryStopProposal = z.infer<typeof itineraryStopProposalSchema>;
export type ItineraryProposal = z.infer<typeof itineraryProposalSchema>;
export type ModeEstimate = z.infer<typeof modeEstimateSchema>;
export type ModeGeometries = z.infer<typeof modeGeometriesSchema>;
export type ItineraryStop = z.infer<typeof itineraryStopSchema>;
export type RouteSegment = z.infer<typeof routeSegmentSchema>;
export type ItineraryDay = z.infer<typeof itineraryDaySchema>;
export type Itinerary = z.infer<typeof itinerarySchema>;
export type GenerateItineraryRequest = z.infer<
  typeof generateItineraryRequestSchema
>;
export type EditItineraryRequest = z.infer<typeof editItineraryRequestSchema>;
export type EditItineraryResponse = z.infer<typeof editItineraryResponseSchema>;
