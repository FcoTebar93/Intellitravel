import type { MapConfig, MapStyleOption } from "@intellitravel/contracts";

const MAPTILER_STYLE_PATH =
  /^(https:\/\/api\.maptiler\.com\/maps\/)([^/]+)(\/style\.json(?:\?.*)?)$/i;

const DEFAULT_MAP_OPTION = {
  pitch: 0,
  bearing: 0,
  buildings3d: false,
  terrain: false,
  tilesRootUrl: null,
  renderer: "maplibre" as const,
};

/**
 * Builds selectable map view presets from `MAP_STYLE_URL` and optional Google key.
 * Non-MapTiler URLs stay as a single traditional option.
 * Photorealistic appears only when `googleMapsApiKey` is non-empty (Map Tiles API).
 */
export function buildMapConfig(
  mapStyleUrl: string | null,
  attribution: string,
  googleMapsApiKey: string | null = null,
): MapConfig {
  if (mapStyleUrl === null && !googleMapsApiKey) {
    return { styleUrl: null, styles: [], attribution };
  }

  const styles = buildMapStyles(mapStyleUrl, googleMapsApiKey);
  return {
    styleUrl: styles.find((s) => s.styleUrl)?.styleUrl ?? mapStyleUrl,
    styles,
    attribution,
  };
}

export function buildMapStyles(
  mapStyleUrl: string | null,
  googleMapsApiKey: string | null = null,
): MapStyleOption[] {
  const styles: MapStyleOption[] = [];

  if (mapStyleUrl) {
    const match = MAPTILER_STYLE_PATH.exec(mapStyleUrl);
    if (!match) {
      styles.push({
        id: "traditional",
        label: "Tradicional",
        styleUrl: mapStyleUrl,
        ...DEFAULT_MAP_OPTION,
      });
    } else {
      const [, prefix, , suffix] = match;
      const withMapId = (mapId: string): string => `${prefix}${mapId}${suffix}`;

      styles.push(
        {
          id: "traditional",
          label: "Tradicional",
          styleUrl: mapStyleUrl,
          ...DEFAULT_MAP_OPTION,
        },
        {
          id: "topographic",
          label: "Topográfico",
          styleUrl: withMapId("outdoor-v4"),
          ...DEFAULT_MAP_OPTION,
          terrain: true,
        },
        {
          id: "three_d",
          label: "3D",
          styleUrl: withMapId("streets-v4"),
          ...DEFAULT_MAP_OPTION,
          pitch: 55,
          bearing: -20,
          buildings3d: true,
          terrain: true,
        },
      );
    }
  }

  const key = googleMapsApiKey?.trim() ?? "";
  if (key.length > 0) {
    styles.push({
      id: "photorealistic",
      label: "Fotorrealista",
      styleUrl: null,
      tilesRootUrl: `https://tile.googleapis.com/v1/3dtiles/root.json?key=${encodeURIComponent(key)}`,
      renderer: "cesium_photorealistic",
      pitch: 60,
      bearing: -20,
      buildings3d: false,
      terrain: false,
    });
  }

  return styles;
}
