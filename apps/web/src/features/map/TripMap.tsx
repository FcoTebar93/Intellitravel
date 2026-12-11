import { useEffect, useMemo, useRef, useState } from "react";
import {
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  type DataDrivenPropertyValueSpecification,
  type GeoJSONSource,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type {
  Itinerary,
  Place,
  TravelMode,
  Trip,
  WalkingRouteResponse,
} from "@intellitravel/contracts";
import {
  collectModeLines,
  collectStopMarkers,
  DAY_ROUTE_COLORS,
  placeProviderKey,
  routeColorForDay,
  travelModeLabel,
  type DayRouteLine,
  type RouteLine,
} from "../itinerary/itinerary-view.js";
import { resolveSelectablePlace } from "../places/place-selection.js";
import { applyMap3dEnhancements } from "./map-3d-enhancements.js";
import { planWalkingRoute } from "./map-api.js";
import { ensureMapLibreWorker } from "./maplibre-setup.js";

type TripMapProps = {
  styleUrl: string;
  /** Camera pitch in degrees; >0 reveals extruded buildings in 3D views. */
  pitch?: number;
  bearing?: number;
  buildings3d?: boolean;
  terrain?: boolean;
  trip: Trip;
  places: Place[];
  itinerary?: Itinerary | null;
  /** Si se indica, solo se dibujan trayectos y paradas de ese día. */
  selectedDayNumber?: number | null;
  /** Modo cuya polilínea se dibuja (geometrías guardadas al generar). */
  travelMode?: TravelMode;
  selectedPlaceId?: string | null;
  onSelectPlace?: (place: Place | null) => void;
};

type MarkerKind = "place" | "stop";

const markerClasses: Record<
  MarkerKind,
  { base: string; idle: string; selected: string }
> = {
  place: {
    base: "h-3.5 w-3.5 cursor-pointer rounded-full bg-amber-600 shadow transition-transform",
    idle: "ring-2 ring-white",
    selected: "z-10 scale-150 ring-4 ring-stone-900",
  },
  stop: {
    base: "flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-xs font-semibold text-white shadow-lg transition-transform",
    idle: "ring-4 ring-white",
    selected: "z-10 scale-125 ring-4 ring-stone-900",
  },
};

const DEFAULT_ROUTE_COLOR = DAY_ROUTE_COLORS[0];

function splitClasses(value: string): string[] {
  return value.split(" ").filter((token) => token.length > 0);
}

/** Uses classList so MapLibre's own `maplibregl-marker` classes survive. */
function styleMarker(
  element: HTMLElement,
  kind: MarkerKind,
  selected: boolean,
): void {
  const classes = markerClasses[kind];
  element.classList.add(...splitClasses(classes.base));
  element.classList.remove(
    ...splitClasses(selected ? classes.idle : classes.selected),
  );
  element.classList.add(
    ...splitClasses(selected ? classes.selected : classes.idle),
  );
  element.setAttribute("aria-pressed", String(selected));
}

export function TripMap({
  styleUrl,
  pitch = 0,
  bearing = 0,
  buildings3d = false,
  terrain = false,
  trip,
  places,
  itinerary = null,
  selectedDayNumber = null,
  travelMode = "walking",
  selectedPlaceId = null,
  onSelectPlace,
}: TripMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const markerElementsRef = useRef(
    new Map<string, { element: HTMLElement; kind: MarkerKind }>(),
  );
  const selectedIdRef = useRef<string | null>(selectedPlaceId);
  const onSelectRef = useRef(onSelectPlace);
  const placesRef = useRef(places);
  const itineraryRef = useRef(itinerary);
  useEffect(() => {
    selectedIdRef.current = selectedPlaceId;
    onSelectRef.current = onSelectPlace;
    placesRef.current = places;
    itineraryRef.current = itinerary;
  }, [selectedPlaceId, onSelectPlace, places, itinerary]);
  const [error, setError] = useState<string | null>(null);
  const [styleLoading, setStyleLoading] = useState(true);
  const [routeNote, setRouteNote] = useState<string | null>(null);
  const lat = trip.destinationLat!;
  const lon = trip.destinationLon!;
  const hasItineraryRoutes = Boolean(
    itinerary && itinerary.days.some((day) => day.segments.length > 0),
  );
  const itineraryLines = useMemo(
    () => collectModeLines(itinerary, travelMode, selectedDayNumber),
    [itinerary, travelMode, selectedDayNumber],
  );
  const stopMarkers = useMemo(
    () => collectStopMarkers(itinerary, selectedDayNumber),
    [itinerary, selectedDayNumber],
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    ensureMapLibreWorker();
    setError(null);
    setStyleLoading(true);

    const map = new MapLibreMap({
      container,
      style: styleUrl,
      center: [lon, lat],
      zoom: 13,
      pitch,
      bearing,
      attributionControl: { compact: true },
      maxPitch: 85,
    });
    map.addControl(
      new NavigationControl({
        showCompass: pitch > 0,
        visualizePitch: pitch > 0,
      }),
      "bottom-right",
    );
    map.on("error", (event) => {
      const status =
        event.error &&
        typeof event.error === "object" &&
        "status" in event.error &&
        typeof event.error.status === "number"
          ? event.error.status
          : null;
      const message =
        event.error instanceof Error
          ? event.error.message
          : event.error &&
              typeof event.error === "object" &&
              "message" in event.error &&
              typeof event.error.message === "string"
            ? event.error.message
            : "";
      setError(
        status === 404
          ? "El estilo del mapa no existe en MapTiler. Revisa MAP_STYLE_URL (por ejemplo maps/streets-v4/style.json)."
          : status === 403 || status === 401
            ? "MapTiler ha rechazado la clave o el origen. Revisa la API key y Allowed HTTP origins (localhost:5173)."
            : /worker|mime|failed to fetch/i.test(message)
              ? "El worker de MapLibre no ha arrancado. Recarga la página tras reiniciar Vite."
              : "No se ha podido cargar el estilo del mapa.",
      );
    });
    map.on("load", () => {
      try {
        applyMap3dEnhancements(map, {
          styleUrl,
          buildings3d,
          terrain,
        });
      } catch {
        // Style without building/terrain sources: keep the flat basemap.
      }
      map.resize();
      setError(null);
      setStyleLoading(false);
    });
    mapRef.current = map;
    // Fullscreen tab mount often lays out one frame later.
    requestAnimationFrame(() => {
      map.resize();
    });

    return () => {
      for (const marker of markersRef.current) {
        marker.remove();
      }
      markersRef.current = [];
      if (map.getTerrain()) {
        map.setTerrain(null);
      }
      map.remove();
      mapRef.current = null;
    };
  }, [styleUrl, pitch, bearing, buildings3d, terrain, lat, lon]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) {
      return;
    }

    for (const marker of markersRef.current) {
      marker.remove();
    }
    markersRef.current = [];
    markerElementsRef.current.clear();

    const addSelectableMarker = (
      kind: MarkerKind,
      placeId: string,
      element: HTMLButtonElement,
      position: [number, number],
    ): void => {
      styleMarker(element, kind, selectedIdRef.current === placeId);
      element.addEventListener("click", (event) => {
        event.stopPropagation();
        const selected = resolveSelectablePlace(
          placeId,
          placesRef.current,
          itineraryRef.current,
        );
        onSelectRef.current?.(selected);
      });
      markerElementsRef.current.set(placeId, { element, kind });
      markersRef.current.push(
        new Marker({ element }).setLngLat(position).addTo(map),
      );
    };

    const destination = document.createElement("div");
    destination.className =
      "h-4 w-4 rounded-full bg-teal-700 ring-4 ring-white shadow-lg";
    destination.title = trip.destinationName ?? trip.destinationQuery;
    markersRef.current.push(
      new Marker({ element: destination }).setLngLat([lon, lat]).addTo(map),
    );

    const stopKeys = new Set(stopMarkers.map((stop) => stop.providerKey));
    for (const place of places) {
      if (stopKeys.has(placeProviderKey(place))) {
        continue;
      }
      const el = document.createElement("button");
      el.type = "button";
      el.title = `${place.name} (${place.category})`;
      el.setAttribute("aria-label", place.name);
      addSelectableMarker("place", place.id, el, [
        place.longitude,
        place.latitude,
      ]);
    }

    for (const stop of stopMarkers) {
      const el = document.createElement("button");
      el.type = "button";
      el.style.backgroundColor = routeColorForDay(stop.dayNumber);
      el.title = `Día ${stop.dayNumber}, parada ${stop.position}: ${stop.name}`;
      el.setAttribute(
        "aria-label",
        `Día ${stop.dayNumber}, parada ${stop.position}: ${stop.name}`,
      );
      const badge = document.createElement("span");
      badge.textContent = String(stop.position);
      el.append(badge);
      const label = document.createElement("span");
      label.className =
        "pointer-events-none absolute left-1/2 top-full z-10 mt-1 -translate-x-1/2 whitespace-nowrap rounded-md bg-white/95 px-1.5 py-0.5 text-[10px] font-medium text-stone-800 shadow";
      label.textContent = stop.name;
      el.classList.add("relative");
      el.append(label);
      addSelectableMarker("stop", stop.placeId, el, [
        stop.longitude,
        stop.latitude,
      ]);
    }

    const bounds = new LngLatBounds([lon, lat], [lon, lat]);
    for (const place of places) {
      bounds.extend([place.longitude, place.latitude]);
    }
    for (const stop of stopMarkers) {
      bounds.extend([stop.longitude, stop.latitude]);
    }
    for (const line of itineraryLines) {
      for (const [lineLon, lineLat] of line.geometry.coordinates) {
        bounds.extend([lineLon, lineLat]);
      }
    }
    map.fitBounds(bounds, {
      padding: 48,
      // Buildings extrude from ~z14; keep 3D views a bit closer.
      maxZoom: buildings3d ? 16.5 : 15,
      duration: 600,
      pitch,
      bearing,
    });
  }, [
    places,
    stopMarkers,
    itineraryLines,
    trip.destinationName,
    trip.destinationQuery,
    lat,
    lon,
    pitch,
    bearing,
    buildings3d,
  ]);

  useEffect(() => {
    for (const [placeId, { element, kind }] of markerElementsRef.current) {
      styleMarker(element, kind, placeId === selectedPlaceId);
    }
  }, [selectedPlaceId, places, stopMarkers]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) {
      return;
    }

    let cancelled = false;

    if (hasItineraryRoutes) {
      const drawItinerary = (): void => {
        if (itineraryLines.length === 0) {
          clearRoute(map);
          setRouteNote(
            selectedDayNumber != null
              ? `Sin geometría ${travelModeLabel(travelMode).toLowerCase()} para el día ${selectedDayNumber}.`
              : `Sin geometría para ${travelModeLabel(travelMode).toLowerCase()}.`,
          );
          return;
        }
        applyLines(map, itineraryLines);
        const usedFallback = itineraryLines.some((line) => line.isFallback);
        const modeLabel = travelModeLabel(travelMode).toLowerCase();
        const dayLabel =
          selectedDayNumber != null ? ` del día ${selectedDayNumber}` : "";
        setRouteNote(
          usedFallback
            ? `Ruta ${modeLabel}${dayLabel}: algunos tramos van en línea recta porque el proveedor no devolvió geometría (cuota o error de rutas).`
            : `Ruta ${modeLabel}${dayLabel} (estimación del proveedor).`,
        );
      };

      if (map.isStyleLoaded()) {
        drawItinerary();
      } else {
        map.once("load", drawItinerary);
      }

      return () => {
        map.off("load", drawItinerary);
      };
    }

    const waypoints = [
      { latitude: lat, longitude: lon },
      ...places.slice(0, 3).map((place) => ({
        latitude: place.latitude,
        longitude: place.longitude,
      })),
    ];

    async function drawRoute(activeMap: MapLibreMap): Promise<void> {
      if (waypoints.length < 2) {
        clearRoute(activeMap);
        setRouteNote("Sin ruta: hacen falta lugares cerca del destino.");
        return;
      }

      try {
        const route = await planWalkingRoute({ waypoints });
        if (cancelled) {
          return;
        }
        applyRoute(activeMap, route);
        if (route.distanceMeters !== null && route.durationSeconds !== null) {
          setRouteNote(
            `Ruta peatonal estimada: ${Math.round(route.distanceMeters)} m · ${Math.round(route.durationSeconds / 60)} min.`,
          );
        } else {
          setRouteNote("Ruta peatonal estimada disponible.");
        }
      } catch {
        if (!cancelled) {
          clearRoute(activeMap);
          setRouteNote("No se ha podido calcular la ruta peatonal.");
        }
      }
    }

    const onReady = (): void => {
      void drawRoute(map);
    };

    if (map.isStyleLoaded()) {
      onReady();
    } else {
      map.once("load", onReady);
    }

    return () => {
      cancelled = true;
      map.off("load", onReady);
    };
  }, [
    places,
    itineraryLines,
    hasItineraryRoutes,
    selectedDayNumber,
    travelMode,
    lat,
    lon,
  ]);

  return (
    <div className="absolute inset-0">
      <div ref={containerRef} className="h-full w-full" />
      {error ? (
        <p
          className="absolute right-3 bottom-3 left-3 rounded-xl bg-red-50/95 px-3 py-2 text-sm text-red-800"
          role="alert"
        >
          {error}
        </p>
      ) : null}
      {!error && styleLoading ? (
        <p
          className="absolute right-3 bottom-3 left-3 rounded-xl bg-white/95 px-3 py-2 text-sm text-stone-700"
          role="status"
        >
          Cargando el mapa…
        </p>
      ) : null}
      {!error && !styleLoading && routeNote ? (
        <p
          className="absolute right-3 bottom-3 left-3 rounded-xl bg-white/95 px-3 py-2 text-sm text-stone-700"
          role="status"
        >
          {routeNote}
        </p>
      ) : null}
    </div>
  );
}

function applyRoute(map: MapLibreMap, route: WalkingRouteResponse): void {
  if (!route.geometry) {
    clearRoute(map);
    return;
  }

  setRouteFeatures(map, [
    {
      type: "Feature",
      properties: { dayNumber: 1 },
      geometry: route.geometry,
    },
  ]);
}

function applyLines(map: MapLibreMap, lines: DayRouteLine[]): void {
  setRouteFeatures(
    map,
    lines.map((line) => ({
      type: "Feature" as const,
      properties: { dayNumber: line.dayNumber },
      geometry: line.geometry,
    })),
  );
}

type RouteFeature = {
  type: "Feature";
  properties: { dayNumber: number };
  geometry: RouteLine;
};

/** Expresión MapLibre: color distinto por `properties.dayNumber`. */
function dayRouteColorExpression(): DataDrivenPropertyValueSpecification<string> {
  return [
    "match",
    ["coalesce", ["get", "dayNumber"], 1],
    1,
    DAY_ROUTE_COLORS[0],
    2,
    DAY_ROUTE_COLORS[1],
    3,
    DAY_ROUTE_COLORS[2],
    4,
    DAY_ROUTE_COLORS[3],
    5,
    DAY_ROUTE_COLORS[4],
    6,
    DAY_ROUTE_COLORS[5],
    7,
    DAY_ROUTE_COLORS[6],
    DEFAULT_ROUTE_COLOR,
  ];
}

function setRouteFeatures(map: MapLibreMap, features: RouteFeature[]): void {
  const data = {
    type: "FeatureCollection" as const,
    features,
  };

  const existing = map.getSource("walking-route");
  if (existing) {
    (existing as GeoJSONSource).setData(data);
    if (map.getLayer("walking-route-line")) {
      map.setPaintProperty(
        "walking-route-line",
        "line-color",
        dayRouteColorExpression(),
      );
    }
    if (
      !map.getLayer("walking-route-casing") &&
      map.getLayer("walking-route-line")
    ) {
      map.addLayer(
        {
          id: "walking-route-casing",
          type: "line",
          source: "walking-route",
          layout: {
            "line-cap": "round",
            "line-join": "round",
          },
          paint: {
            "line-color": "#ffffff",
            "line-width": 8,
            "line-opacity": 0.9,
          },
        },
        "walking-route-line",
      );
    }
    return;
  }

  map.addSource("walking-route", { type: "geojson", data });
  map.addLayer({
    id: "walking-route-casing",
    type: "line",
    source: "walking-route",
    layout: {
      "line-cap": "round",
      "line-join": "round",
    },
    paint: {
      "line-color": "#ffffff",
      "line-width": 8,
      "line-opacity": 0.9,
    },
  });
  map.addLayer({
    id: "walking-route-line",
    type: "line",
    source: "walking-route",
    layout: {
      "line-cap": "round",
      "line-join": "round",
    },
    paint: {
      "line-color": dayRouteColorExpression(),
      "line-width": 5,
      "line-opacity": 0.95,
    },
  });
}

function clearRoute(map: MapLibreMap): void {
  if (map.getLayer("walking-route-line")) {
    map.removeLayer("walking-route-line");
  }
  if (map.getLayer("walking-route-casing")) {
    map.removeLayer("walking-route-casing");
  }
  if (map.getSource("walking-route")) {
    map.removeSource("walking-route");
  }
}
