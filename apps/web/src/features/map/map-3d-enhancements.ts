import type { Map as MapLibreMap } from "maplibre-gl";

const BUILDINGS_LAYER_ID = "intellitravel-buildings-3d";
const TERRAIN_SOURCE_ID = "intellitravel-terrain-dem";

const PREFERRED_VECTOR_SOURCES = [
  "maptiler_planet",
  "maptiler_planet_v4",
  "openmaptiles",
  "composite",
] as const;

/** Extract MapTiler key already present on the public style URL. */
export function mapTilerKeyFromStyleUrl(styleUrl: string): string | null {
  try {
    return new URL(styleUrl).searchParams.get("key");
  } catch {
    return null;
  }
}

/**
 * Adds extruded buildings and optional terrain DEM for the 3D / topo views.
 * Safe to call once after style load; no-ops if layers/sources already exist.
 */
export function applyMap3dEnhancements(
  map: MapLibreMap,
  options: {
    styleUrl: string;
    buildings3d: boolean;
    terrain: boolean;
  },
): void {
  if (options.buildings3d) {
    addBuildings3dLayer(map);
  }
  if (options.terrain) {
    enableTerrain(map, options.styleUrl);
  }
}

function addBuildings3dLayer(map: MapLibreMap): void {
  if (map.getLayer(BUILDINGS_LAYER_ID)) {
    return;
  }

  const sourceId = findBuildingVectorSource(map);
  if (!sourceId) {
    return;
  }

  const layers = map.getStyle()?.layers ?? [];
  const labelLayerId = layers.find(
    (layer) =>
      layer.type === "symbol" &&
      layer.layout !== undefined &&
      "text-field" in layer.layout &&
      layer.layout["text-field"] !== undefined,
  )?.id;

  map.addLayer(
    {
      id: BUILDINGS_LAYER_ID,
      source: sourceId,
      "source-layer": "building",
      type: "fill-extrusion",
      minzoom: 14,
      filter: ["!", ["has", "hide_3d"]],
      paint: {
        "fill-extrusion-color": "hsl(36, 20%, 78%)",
        "fill-extrusion-height": [
          "coalesce",
          ["get", "render_height"],
          ["get", "height"],
          8,
        ],
        "fill-extrusion-base": [
          "coalesce",
          ["get", "render_min_height"],
          ["get", "min_height"],
          0,
        ],
        "fill-extrusion-opacity": 0.72,
      },
    },
    labelLayerId,
  );
}

function enableTerrain(map: MapLibreMap, styleUrl: string): void {
  const key = mapTilerKeyFromStyleUrl(styleUrl);
  if (!key) {
    return;
  }

  if (!map.getSource(TERRAIN_SOURCE_ID)) {
    map.addSource(TERRAIN_SOURCE_ID, {
      type: "raster-dem",
      url: `https://api.maptiler.com/tiles/terrain-rgb-v2/tiles.json?key=${encodeURIComponent(key)}`,
      tileSize: 256,
    });
  }

  map.setTerrain({
    source: TERRAIN_SOURCE_ID,
    exaggeration: 1.15,
  });
}

function findBuildingVectorSource(map: MapLibreMap): string | null {
  const sources = map.getStyle()?.sources;
  if (!sources) {
    return null;
  }

  for (const id of PREFERRED_VECTOR_SOURCES) {
    if (sources[id]?.type === "vector") {
      return id;
    }
  }

  for (const [id, source] of Object.entries(sources)) {
    if (source.type === "vector") {
      return id;
    }
  }

  return null;
}
