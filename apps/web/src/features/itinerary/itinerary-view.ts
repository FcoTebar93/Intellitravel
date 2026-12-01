import type {
  Itinerary,
  ItineraryDay,
  ItineraryStop,
  ModeEstimate,
  RouteSegment,
} from "@travelmind/contracts";

export type RouteLine = NonNullable<RouteSegment["geometry"]>;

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

const modeLabels = [
  ["walking", "A pie"],
  ["cycling", "Bici"],
  ["driving", "Coche"],
  ["transit", "Transporte"],
] as const;

const notAvailable = "N/D";

export function formatDurationMinutes(seconds: number): string {
  const minutes = seconds > 0 ? Math.max(1, Math.round(seconds / 60)) : 0;
  return `${minutes} min`;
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
  return modeLabels
    .map(([mode, label]) => `${label} ${formatEstimate(estimates[mode])}`)
    .join(" · ");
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

/** Geometrías peatonales del backend, en orden de día y tramo. */
export function collectWalkingLines(itinerary: Itinerary | null): RouteLine[] {
  if (!itinerary) {
    return [];
  }

  const lines: RouteLine[] = [];
  for (const day of itinerary.days) {
    for (const segment of day.segments) {
      if (segment.geometry) {
        lines.push(segment.geometry);
      }
    }
  }
  return lines;
}

export function placeProviderKey(place: {
  provider: string;
  providerPlaceId: string;
}): string {
  return `${place.provider}:${place.providerPlaceId}`;
}

export function collectStopMarkers(
  itinerary: Itinerary | null,
): ItineraryStopMarker[] {
  if (!itinerary) {
    return [];
  }

  return itinerary.days.flatMap((day) =>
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
