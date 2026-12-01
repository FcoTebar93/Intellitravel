import { z } from "zod";

export const routeWaypointSchema = z.object({
  latitude: z.number().gte(-90).lte(90),
  longitude: z.number().gte(-180).lte(180),
});

export const walkingRouteRequestSchema = z.object({
  waypoints: z.array(routeWaypointSchema).min(2).max(8),
});

export const routeGeometrySchema = z.object({
  type: z.literal("LineString"),
  coordinates: z.array(z.tuple([z.number(), z.number()])).min(2),
});

export const walkingRouteResponseSchema = z.object({
  provider: z.enum(["mock", "osrm"]),
  distanceMeters: z.number().nonnegative().nullable(),
  durationSeconds: z.number().nonnegative().nullable(),
  geometry: routeGeometrySchema.nullable(),
  isEstimate: z.boolean(),
});

export type WalkingRouteRequest = z.infer<typeof walkingRouteRequestSchema>;
export type WalkingRouteResponse = z.infer<typeof walkingRouteResponseSchema>;
