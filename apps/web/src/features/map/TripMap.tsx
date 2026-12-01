import { useEffect, useMemo, useRef, useState } from "react";
import {
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  type GeoJSONSource,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type {
  Itinerary,
  Place,
  Trip,
  WalkingRouteResponse,
} from "@travelmind/contracts";
import {
  collectStopMarkers,
  collectWalkingLines,
  placeProviderKey,
  type RouteLine,
} from "../itinerary/itinerary-view.js";
import { planWalkingRoute } from "./map-api.js";
import { ensureMapLibreWorker } from "./maplibre-setup.js";

type TripMapProps = {
  styleUrl: string;
  trip: Trip;
  places: Place[];
  itinerary?: Itinerary | null;
};

export function TripMap({
  styleUrl,
  trip,
  places,
  itinerary = null,
}: TripMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [routeNote, setRouteNote] = useState<string | null>(null);
  const lat = trip.destinationLat!;
  const lon = trip.destinationLon!;
  const itineraryLines = useMemo(
    () => collectWalkingLines(itinerary),
    [itinerary],
  );
  const stopMarkers = useMemo(() => collectStopMarkers(itinerary), [itinerary]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    ensureMapLibreWorker();
    setError(null);

    const map = new MapLibreMap({
      container,
      style: styleUrl,
      center: [lon, lat],
      zoom: 13,
      attributionControl: { compact: true },
    });
    map.addControl(
      new NavigationControl({ showCompass: false }),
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
      setError(null);
    });
    mapRef.current = map;

    return () => {
      for (const marker of markersRef.current) {
        marker.remove();
      }
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, [styleUrl, lat, lon]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) {
      return;
    }

    for (const marker of markersRef.current) {
      marker.remove();
    }
    markersRef.current = [];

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
      el.className =
        "h-3.5 w-3.5 rounded-full bg-amber-600 ring-2 ring-white shadow";
      el.title = `${place.name} (${place.category})`;
      el.setAttribute("aria-label", place.name);
      markersRef.current.push(
        new Marker({ element: el })
          .setLngLat([place.longitude, place.latitude])
          .addTo(map),
      );
    }

    for (const stop of stopMarkers) {
      const el = document.createElement("button");
      el.type = "button";
      el.className =
        "flex h-7 w-7 items-center justify-center rounded-full bg-teal-700 text-xs font-semibold text-white ring-4 ring-white shadow-lg";
      el.textContent = String(stop.position);
      el.title = `Día ${stop.dayNumber}, parada ${stop.position}: ${stop.name}`;
      el.setAttribute(
        "aria-label",
        `Día ${stop.dayNumber}, parada ${stop.position}: ${stop.name}`,
      );
      markersRef.current.push(
        new Marker({ element: el })
          .setLngLat([stop.longitude, stop.latitude])
          .addTo(map),
      );
    }

    const bounds = new LngLatBounds([lon, lat], [lon, lat]);
    for (const place of places) {
      bounds.extend([place.longitude, place.latitude]);
    }
    for (const stop of stopMarkers) {
      bounds.extend([stop.longitude, stop.latitude]);
    }
    for (const line of itineraryLines) {
      for (const [lineLon, lineLat] of line.coordinates) {
        bounds.extend([lineLon, lineLat]);
      }
    }
    map.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 600 });
  }, [
    places,
    stopMarkers,
    itineraryLines,
    trip.destinationName,
    trip.destinationQuery,
    lat,
    lon,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) {
      return;
    }

    let cancelled = false;

    if (itineraryLines.length > 0) {
      const drawItinerary = (): void => {
        applyLines(map, itineraryLines);
        setRouteNote(
          "Ruta peatonal del itinerario (estimación del proveedor de rutas).",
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
  }, [places, itineraryLines, lat, lon]);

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
      {!error && routeNote ? (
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

  setRouteGeometry(map, route.geometry);
}

function applyLines(map: MapLibreMap, lines: RouteLine[]): void {
  setRouteGeometry(map, {
    type: "MultiLineString",
    coordinates: lines.map((line) => line.coordinates),
  });
}

function setRouteGeometry(
  map: MapLibreMap,
  geometry:
    RouteLine | { type: "MultiLineString"; coordinates: [number, number][][] },
): void {
  const data = {
    type: "Feature" as const,
    properties: {},
    geometry,
  };

  const existing = map.getSource("walking-route");
  if (existing) {
    (existing as GeoJSONSource).setData(data);
    return;
  }

  map.addSource("walking-route", { type: "geojson", data });
  map.addLayer({
    id: "walking-route-line",
    type: "line",
    source: "walking-route",
    paint: {
      "line-color": "#0f766e",
      "line-width": 4,
      "line-opacity": 0.85,
    },
  });
}

function clearRoute(map: MapLibreMap): void {
  if (map.getLayer("walking-route-line")) {
    map.removeLayer("walking-route-line");
  }
  if (map.getSource("walking-route")) {
    map.removeSource("walking-route");
  }
}
