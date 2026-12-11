import type {
  Itinerary,
  ItineraryDay,
  ItineraryStop,
  ModeEstimate,
  RouteSegment,
  TravelMode,
} from "@intellitravel/contracts";

export type RouteLine = NonNullable<RouteSegment["geometry"]>;

/** Línea de ruta asociada a un día del itinerario (para colorear el mapa). */
export interface DayRouteLine {
  dayNumber: number;
  geometry: RouteLine;
  /** True when the provider had no polyline and we drew stop-to-stop. */
  isFallback?: boolean;
}

export interface ItineraryStopMarker {
  /** `${provider}:${providerPlaceId}`; permite casar con los lugares de búsqueda. */
  providerKey: string;
  placeId: string;
  name: string;
  latitude: number;
  longitude: number;
  dayNumber: number;
  position: number;
}

/** Paleta fija (máx. 7 días del MVP) para diferenciar rutas y paradas. */
export const DAY_ROUTE_COLORS = [
  "#0f766e",
  "#c2410c",
  "#1d4ed8",
  "#be123c",
  "#047857",
  "#0e7490",
  "#a16207",
] as const;

export function routeColorForDay(dayNumber: number): string {
  const index =
    (((Math.max(1, Math.floor(dayNumber)) - 1) % DAY_ROUTE_COLORS.length) +
      DAY_ROUTE_COLORS.length) %
    DAY_ROUTE_COLORS.length;
  return DAY_ROUTE_COLORS[index] ?? DAY_ROUTE_COLORS[0];
}

export const TRAVEL_MODE_OPTIONS = [
  { mode: "walking", label: "A pie" },
  { mode: "cycling", label: "Bici" },
  { mode: "driving", label: "Coche" },
  { mode: "transit", label: "Transporte" },
] as const satisfies ReadonlyArray<{ mode: TravelMode; label: string }>;

const notAvailable = "N/D";

export function travelModeLabel(mode: TravelMode): string {
  return (
    TRAVEL_MODE_OPTIONS.find((option) => option.mode === mode)?.label ?? mode
  );
}

export function formatDurationMinutes(seconds: number): string {
  const minutes = seconds > 0 ? Math.max(1, Math.round(seconds / 60)) : 0;
  return `${minutes} min`;
}

/** Distancia legible: "450 m" o "1,2 km". */
export function formatDistanceMeters(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) {
    return notAvailable;
  }
  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  const km = meters / 1000;
  const rounded = km >= 10 ? Math.round(km) : Math.round(km * 10) / 10;
  return `${String(rounded).replace(".", ",")} km`;
}

function formatEstimate(estimate: ModeEstimate): string {
  return estimate.available && estimate.durationSeconds !== null
    ? formatDurationMinutes(estimate.durationSeconds)
    : notAvailable;
}

/** Ej.: "A pie 12 min · Bici 4 min · Coche N/D · Transporte 20 min". */
export function formatModeEstimates(
  estimates: RouteSegment["estimates"],
): string {
  return TRAVEL_MODE_OPTIONS.map(
    ({ mode, label }) => `${label} ${formatEstimate(estimates[mode])}`,
  ).join(" · ");
}

/** Tiempo de un único modo entre dos paradas, p. ej. "12 min" o "N/D". */
export function formatModeTravel(
  estimates: RouteSegment["estimates"],
  mode: TravelMode,
): string {
  return formatEstimate(estimates[mode]);
}

/**
 * Etiqueta estilo Maps entre paradas, p. ej. "Camina 1,2 km · 16 min".
 * Si falta distancia o duración, omite esa parte; si no hay nada útil → "N/D".
 */
export function formatModeTravelDetail(
  estimates: RouteSegment["estimates"],
  mode: TravelMode,
): string {
  const estimate = estimates[mode];
  if (!estimate.available) {
    return notAvailable;
  }
  const parts: string[] = [];
  if (estimate.distanceMeters !== null) {
    parts.push(formatDistanceMeters(estimate.distanceMeters));
  }
  if (estimate.durationSeconds !== null) {
    parts.push(formatDurationMinutes(estimate.durationSeconds));
  }
  if (parts.length === 0) {
    return notAvailable;
  }
  return `${travelVerbForMode(mode)} ${parts.join(" · ")}`;
}

function travelVerbForMode(mode: TravelMode): string {
  switch (mode) {
    case "walking":
      return "Camina";
    case "cycling":
      return "En bici";
    case "driving":
      return "En coche";
    case "transit":
      return "Transporte";
  }
}

/**
 * Suma los tramos entre paradas del día para un modo.
 * Omite el tramo inicial (`fromStopId === null`) y modos no disponibles.
 */
export function sumDayModeTravelSeconds(
  day: ItineraryDay,
  mode: TravelMode,
): number | null {
  let total = 0;
  let anyAvailable = false;

  for (const stop of day.stops) {
    const segment = segmentBeforeStop(day, stop);
    if (!segment) {
      continue;
    }
    const estimate = segment.estimates[mode];
    if (estimate.available && estimate.durationSeconds !== null) {
      total += estimate.durationSeconds;
      anyAvailable = true;
    }
  }

  return anyAvailable ? total : null;
}

/** Tramo que llega a `stop` desde la parada anterior (excluye el tramo inicial). */
export function segmentBeforeStop(
  day: ItineraryDay,
  stop: ItineraryStop,
): RouteSegment | null {
  return (
    day.segments.find(
      (segment) => segment.toStopId === stop.id && segment.fromStopId !== null,
    ) ?? null
  );
}

/** Geometría de un tramo para un modo (fallback walking → `geometry` legacy). */
export function segmentGeometryForMode(
  segment: RouteSegment,
  mode: TravelMode,
): RouteLine | null {
  const fromGeometries = segment.geometries?.[mode] ?? null;
  if (fromGeometries) {
    return fromGeometries;
  }
  if (mode === "walking") {
    return segment.geometry;
  }
  return null;
}

/**
 * Polilíneas del itinerario para un modo (y día opcional).
 * Solo dibuja geometría real del modo. Si falta, no inventa la misma línea
 * recta para todos los modos (eso hacía que pie/bici/coche se vieran iguales).
 * Solo usa fallback recto cuando no hay segmento entre dos paradas consecutivas.
 */
export function collectModeLines(
  itinerary: Itinerary | null,
  mode: TravelMode,
  dayNumber?: number | null,
): DayRouteLine[] {
  if (!itinerary) {
    return [];
  }

  const lines: DayRouteLine[] = [];
  for (const day of itinerary.days) {
    if (dayNumber != null && day.dayNumber !== dayNumber) {
      continue;
    }
    for (let index = 1; index < day.stops.length; index += 1) {
      const from = day.stops[index - 1];
      const to = day.stops[index];
      if (!from || !to) {
        continue;
      }
      const segment = segmentBeforeStop(day, to);
      if (segment) {
        const geometry = segmentGeometryForMode(segment, mode);
        if (geometry) {
          lines.push({
            dayNumber: day.dayNumber,
            geometry,
          });
        }
        continue;
      }
      lines.push({
        dayNumber: day.dayNumber,
        isFallback: true,
        geometry: {
          type: "LineString",
          coordinates: [
            [from.place.longitude, from.place.latitude],
            [to.place.longitude, to.place.latitude],
          ],
        },
      });
    }
  }
  return lines;
}

/** @deprecated Prefer collectModeLines(itinerary, "walking", dayNumber). */
export function collectWalkingLines(
  itinerary: Itinerary | null,
  dayNumber?: number | null,
): DayRouteLine[] {
  return collectModeLines(itinerary, "walking", dayNumber);
}

export function placeProviderKey(place: {
  provider: string;
  providerPlaceId: string;
}): string {
  return `${place.provider}:${place.providerPlaceId}`;
}

export function collectStopMarkers(
  itinerary: Itinerary | null,
  dayNumber?: number | null,
): ItineraryStopMarker[] {
  if (!itinerary) {
    return [];
  }

  return itinerary.days
    .filter((day) => dayNumber == null || day.dayNumber === dayNumber)
    .flatMap((day) =>
      day.stops.map((stop) => ({
        providerKey: placeProviderKey(stop.place),
        placeId: stop.placeId,
        name: stop.place.name,
        latitude: stop.place.latitude,
        longitude: stop.place.longitude,
        dayNumber: day.dayNumber,
        position: stop.position,
      })),
    );
}
