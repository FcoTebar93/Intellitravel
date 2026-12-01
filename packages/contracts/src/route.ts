import { z } from "zod";

export const travelModeSchema = z.enum(["walking", "cycling", "driving"]);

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

export const routeResponseSchema = z.object({
  provider: z.enum(["mock", "osrm"]),
  mode: travelModeSchema,
  distanceMeters: z.number().nonnegative().nullable(),
  durationSeconds: z.number().nonnegative().nullable(),
  geometry: routeGeometrySchema.nullable(),
  isEstimate: z.boolean(),
});

/** @deprecated Prefer routeResponseSchema */
export const walkingRouteResponseSchema = z.object({
  provider: z.enum(["mock", "osrm"]),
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
