import { z } from "zod";

export const mapViewIdSchema = z.enum([
  "traditional",
  "topographic",
  "three_d",
  "photorealistic",
]);

export const mapRendererSchema = z.enum(["maplibre", "cesium_photorealistic"]);

export const mapStyleOptionSchema = z.object({
  id: mapViewIdSchema,
  label: z.string().min(1),
  /** MapLibre style URL; null for Cesium photorealistic (uses tilesRootUrl). */
  styleUrl: z.url().nullable(),
  /** Google Photorealistic 3D Tiles root (Map Tiles API). */
  tilesRootUrl: z.url().nullable().default(null),
  renderer: mapRendererSchema.default("maplibre"),
  /** Camera pitch in degrees (0 = flat). Used for 3D building views. */
  pitch: z.number().min(0).max(85).default(0),
  bearing: z.number().min(-180).max(360).default(0),
  /** Extrude OSM/MapTiler building footprints into 3D volumes. */
  buildings3d: z.boolean().default(false),
  /** Enable MapTiler terrain-rgb DEM relief under the camera. */
  terrain: z.boolean().default(false),
});

export const mapConfigSchema = z.object({
  /** Default / legacy style URL (same as traditional when presets exist). */
  styleUrl: z.url().nullable(),
  styles: z.array(mapStyleOptionSchema).default([]),
  attribution: z.string().min(1),
});

export type MapViewId = z.infer<typeof mapViewIdSchema>;
export type MapRenderer = z.infer<typeof mapRendererSchema>;
export type MapStyleOption = z.infer<typeof mapStyleOptionSchema>;
export type MapConfig = z.infer<typeof mapConfigSchema>;
