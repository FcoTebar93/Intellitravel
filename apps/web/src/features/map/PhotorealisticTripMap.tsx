import { useEffect, useMemo, useRef, useState } from "react";
import type {
  Itinerary,
  Place,
  TravelMode,
  Trip,
} from "@intellitravel/contracts";
import {
  collectModeLines,
  collectStopMarkers,
  placeProviderKey,
  routeColorForDay,
} from "../itinerary/itinerary-view.js";
import { resolveSelectablePlace } from "../places/place-selection.js";

type PhotorealisticTripMapProps = {
  tilesRootUrl: string;
  pitch?: number;
  bearing?: number;
  trip: Trip;
  places: Place[];
  itinerary?: Itinerary | null;
  selectedDayNumber?: number | null;
  travelMode?: TravelMode;
  selectedPlaceId?: string | null;
  onSelectPlace?: (place: Place | null) => void;
};

type CesiumModule = typeof import("cesium");
type CesiumViewer = import("cesium").Viewer;

function placeIdFromEntityId(entityId: string): string | null {
  if (entityId.startsWith("place:")) {
    return entityId.slice("place:".length);
  }
  if (entityId.startsWith("stop:")) {
    return entityId.slice("stop:".length);
  }
  return null;
}

function describePhotorealisticError(cause: unknown): string {
  const parts: string[] = [];
  let current: unknown = cause;
  for (let i = 0; i < 4 && current; i += 1) {
    if (current instanceof Error) {
      parts.push(current.message);
      current = current.cause;
      continue;
    }
    if (typeof current === "string") {
      parts.push(current);
    }
    break;
  }
  const message = parts.join(" | ");
  if (
    /403|401|PERMISSION|ACCESS_DENIED|API[_ ]?KEY|Map Tiles|Denied/i.test(
      message,
    )
  ) {
    return "Google rechazó Photorealistic (403). En Cloud Console activa Map Tiles API, asegúrate de que la facturación esté on y que GOOGLE_MAPS_API_KEY pueda usar ese servicio (referrer http://localhost:5173/*).";
  }
  if (message.length > 0) {
    return `No se ha podido cargar Google Photorealistic 3D Tiles: ${message.slice(0, 180)}`;
  }
  return "No se ha podido cargar Google Photorealistic 3D Tiles.";
}

/**
 * Google Photorealistic 3D Tiles via CesiumJS (Map Tiles API).
 * Markers stay selectable with the same place ids as MapLibre.
 */
export function PhotorealisticTripMap({
  tilesRootUrl,
  pitch = 60,
  bearing = -20,
  trip,
  places,
  itinerary = null,
  selectedDayNumber = null,
  travelMode = "walking",
  selectedPlaceId = null,
  onSelectPlace,
}: PhotorealisticTripMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<CesiumViewer | null>(null);
  const cesiumRef = useRef<CesiumModule | null>(null);
  const selectedIdRef = useRef(selectedPlaceId);
  const onSelectRef = useRef(onSelectPlace);
  const placesRef = useRef(places);
  const itineraryRef = useRef(itinerary);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [viewerReady, setViewerReady] = useState(false);

  const lat = trip.destinationLat!;
  const lon = trip.destinationLon!;
  const itineraryLines = useMemo(
    () => collectModeLines(itinerary, travelMode, selectedDayNumber),
    [itinerary, travelMode, selectedDayNumber],
  );
  const stopMarkers = useMemo(
    () => collectStopMarkers(itinerary, selectedDayNumber),
    [itinerary, selectedDayNumber],
  );

  useEffect(() => {
    selectedIdRef.current = selectedPlaceId;
    onSelectRef.current = onSelectPlace;
    placesRef.current = places;
    itineraryRef.current = itinerary;
  }, [selectedPlaceId, onSelectPlace, places, itinerary]);

  useEffect(() => {
    const host = containerRef.current;
    if (!host) {
      return;
    }

    let cancelled = false;
    let clickHandler: { destroy: () => void } | null = null;

    async function boot(): Promise<void> {
      setLoading(true);
      setViewerReady(false);
      setError(null);
      try {
        const Cesium = await import("cesium");
        await import("cesium/Build/Cesium/Widgets/widgets.css");
        if (cancelled) {
          return;
        }
        cesiumRef.current = Cesium;

        Cesium.RequestScheduler.requestsByServer["tile.googleapis.com:443"] =
          18;

        // Narrowed above; async closure loses the null check for tsc.
        const viewer = new Cesium.Viewer(host as HTMLDivElement, {
          animation: false,
          baseLayerPicker: false,
          fullscreenButton: false,
          geocoder: false,
          homeButton: false,
          infoBox: false,
          sceneModePicker: false,
          selectionIndicator: false,
          timeline: false,
          navigationHelpButton: false,
          baseLayer: false,
          requestRenderMode: true,
        });
        viewer.scene.globe.show = false;
        viewerRef.current = viewer;

        const tileset = await Cesium.Cesium3DTileset.fromUrl(tilesRootUrl, {
          showCreditsOnScreen: true,
        });
        if (cancelled) {
          viewer.destroy();
          return;
        }
        viewer.scene.primitives.add(tileset);

        viewer.camera.setView({
          destination: Cesium.Cartesian3.fromDegrees(lon, lat, 650),
          orientation: {
            heading: Cesium.Math.toRadians(bearing),
            // MapLibre pitch 0 = nadir; Cesium pitch -90 = nadir.
            pitch: Cesium.Math.toRadians(pitch - 90),
            roll: 0,
          },
        });

        const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
        handler.setInputAction((movement: { position: unknown }) => {
          const picked = viewer.scene.pick(movement.position as never);
          if (!Cesium.defined(picked) || !picked.id) {
            onSelectRef.current?.(null);
            return;
          }
          const entityId =
            typeof picked.id.id === "string"
              ? picked.id.id
              : String(picked.id.id ?? "");
          const placeId = placeIdFromEntityId(entityId);
          if (!placeId) {
            onSelectRef.current?.(null);
            return;
          }
          const selected = resolveSelectablePlace(
            placeId,
            placesRef.current,
            itineraryRef.current,
          );
          onSelectRef.current?.(selected);
        }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
        clickHandler = handler;

        setLoading(false);
        setViewerReady(true);
      } catch (cause) {
        if (cancelled) {
          return;
        }
        const message = describePhotorealisticError(cause);
        setError(message);
        setLoading(false);
        setViewerReady(false);
      }
    }

    void boot();

    return () => {
      cancelled = true;
      clickHandler?.destroy();
      clickHandler = null;
      const viewer = viewerRef.current;
      viewerRef.current = null;
      cesiumRef.current = null;
      setViewerReady(false);
      viewer?.destroy();
    };
  }, [tilesRootUrl, lat, lon, pitch, bearing]);

  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || !Cesium || !viewerReady) {
      return;
    }

    viewer.entities.removeAll();

    viewer.entities.add({
      id: "destination",
      position: Cesium.Cartesian3.fromDegrees(lon, lat, 40),
      point: {
        pixelSize: 14,
        color: Cesium.Color.fromCssColorString("#0f766e"),
        outlineColor: Cesium.Color.WHITE,
        outlineWidth: 2,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
    });

    const stopKeys = new Set(stopMarkers.map((stop) => stop.providerKey));
    for (const place of places) {
      if (stopKeys.has(placeProviderKey(place))) {
        continue;
      }
      const selected = selectedPlaceId === place.id;
      viewer.entities.add({
        id: `place:${place.id}`,
        position: Cesium.Cartesian3.fromDegrees(
          place.longitude,
          place.latitude,
          35,
        ),
        point: {
          pixelSize: selected ? 16 : 12,
          color: Cesium.Color.fromCssColorString("#d97706"),
          outlineColor: selected
            ? Cesium.Color.fromCssColorString("#1c1917")
            : Cesium.Color.WHITE,
          outlineWidth: selected ? 3 : 2,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      });
    }

    for (const stop of stopMarkers) {
      const selected = selectedPlaceId === stop.placeId;
      const color = Cesium.Color.fromCssColorString(
        routeColorForDay(stop.dayNumber),
      );
      viewer.entities.add({
        id: `stop:${stop.placeId}`,
        position: Cesium.Cartesian3.fromDegrees(
          stop.longitude,
          stop.latitude,
          45,
        ),
        point: {
          pixelSize: selected ? 18 : 14,
          color,
          outlineColor: Cesium.Color.WHITE,
          outlineWidth: 2,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: {
          text: String(stop.position),
          font: "bold 11px sans-serif",
          fillColor: Cesium.Color.WHITE,
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 3,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          verticalOrigin: Cesium.VerticalOrigin.CENTER,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      });
    }

    for (const [index, line] of itineraryLines.entries()) {
      const positions = line.geometry.coordinates.map(([lineLon, lineLat]) =>
        Cesium.Cartesian3.fromDegrees(lineLon, lineLat, 25),
      );
      if (positions.length < 2) {
        continue;
      }
      viewer.entities.add({
        id: `route-casing:${index}`,
        polyline: {
          positions,
          width: 10,
          material: Cesium.Color.WHITE.withAlpha(0.85),
          clampToGround: false,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      });
      viewer.entities.add({
        id: `route:${index}`,
        polyline: {
          positions,
          width: 6,
          material: Cesium.Color.fromCssColorString(
            routeColorForDay(line.dayNumber),
          ).withAlpha(0.95),
          clampToGround: false,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      });
    }

    viewer.scene.requestRender();
  }, [
    places,
    stopMarkers,
    itineraryLines,
    selectedPlaceId,
    lat,
    lon,
    viewerReady,
  ]);

  return (
    <div className="absolute inset-0">
      <div ref={containerRef} className="h-full w-full" />
      {loading ? (
        <p
          className="absolute bottom-4 left-4 z-10 rounded-xl bg-white/95 px-3 py-2 text-sm text-stone-700 shadow"
          role="status"
        >
          Cargando mapa fotorrealista…
        </p>
      ) : null}
      {error ? (
        <p
          className="absolute bottom-4 left-4 z-10 max-w-sm rounded-xl bg-white/95 px-3 py-2 text-sm text-red-700 shadow"
          role="alert"
        >
          {error}
        </p>
      ) : null}
      {!loading && !error ? (
        <p className="absolute bottom-4 left-4 z-10 max-w-md rounded-xl bg-white/90 px-3 py-2 text-xs text-stone-600 shadow">
          Google Photorealistic 3D Tiles · créditos en la esquina del mapa
        </p>
      ) : null}
    </div>
  );
}
