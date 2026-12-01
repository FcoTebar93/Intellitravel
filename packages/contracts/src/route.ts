import { z } from "zod";

export const travelModeSchema = z.enum([
  "walking",
  "cycling",
  "driving",
  "transit",
]);

export const routeWaypointSchema = z.object({
  latitude: z.number().gte(-90).lte(90),
  longitude: z.number().gte(-180).lte(180),
});

export const routeRequestSchema = z.object({
  mode: travelModeSchema.default("walking"),
  waypoints: z.array(routeWaypointSchema).min(2).max(8),
  includeGeometry: z.boolean().optional().default(true),
});

/** @deprecated Prefer routeRequestSchema */
export const walkingRouteRequestSchema = z.object({
  waypoints: z.array(routeWaypointSchema).min(2).max(8),
});

export const routeGeometrySchema = z.object({
  type: z.literal("LineString"),
  coordinates: z.array(z.tuple([z.number(), z.number()])).min(2),
});

export const routeProviderSchema = z.enum([
  "mock",
  "osrm",
  "valhalla",
  "google",
]);

export const routeResponseSchema = z.object({
  provider: routeProviderSchema,
  mode: travelModeSchema,
  distanceMeters: z.number().nonnegative().nullable(),
  durationSeconds: z.number().nonnegative().nullable(),
  geometry: routeGeometrySchema.nullable(),
  isEstimate: z.boolean(),
  /** Short human-readable transit hint when mode is transit; otherwise null. */
  transitSummary: z.string().max(200).nullable().optional().default(null),
});

/** @deprecated Prefer routeResponseSchema */
export const walkingRouteResponseSchema = z.object({
  provider: routeProviderSchema,
  distanceMeters: z.number().nonnegative().nullable(),
  durationSeconds: z.number().nonnegative().nullable(),
  geometry: routeGeometrySchema.nullable(),
  isEstimate: z.boolean(),
});

export type TravelMode = z.infer<typeof travelModeSchema>;
export type RouteRequest = z.infer<typeof routeRequestSchema>;
export type RouteResponse = z.infer<typeof routeResponseSchema>;
export type WalkingRouteRequest = z.infer<typeof walkingRouteRequestSchema>;
export type WalkingRouteResponse = z.infer<typeof walkingRouteResponseSchema>;
