import type {
  ItineraryDay,
  ItineraryStop,
  ModeEstimate,
  Place,
  RouteResponse,
  RouteSegment,
  TravelMode,
} from "@intellitravel/contracts";
import { randomUUID } from "node:crypto";
import {
  RoutingRequestError,
  type RoutingProvider,
} from "../../routing/routing-provider.js";
import {
  estimateWalkingSeconds,
  evaluateDayBudget,
} from "../domain/day-budget.js";
import { DAY_BUDGET_MINUTES, MAX_STOPS_PER_DAY } from "../domain/pace.js";

const travelModes: readonly TravelMode[] = [
  "walking",
  "cycling",
  "driving",
  "transit",
];

export interface PlannedDayStop {
  place: Place;
  visitMinutes: number;
  reason: string;
  /** From OpeningHoursProvider.openNow when known; defaults to unknown. */
  openingStatus?: ItineraryStop["openingStatus"];
}

/** Shared across days so a 429 stops further routing calls in this generation. */
export interface RoutingQuotaState {
  limited: boolean;
}

/**
 * Builds one day with fresh stop and segment ids and recalculated routes.
 * A failing mode becomes an unavailable estimate; it does not abort the day.
 */
export async function buildItineraryDay(
  routing: RoutingProvider,
  input: {
    dayNumber: number;
    title: string;
    stops: readonly PlannedDayStop[];
    warnings: string[];
    unavailableModes: Map<TravelMode, number>;
    routingQuota?: RoutingQuotaState;
  },
): Promise<ItineraryDay> {
  const routingQuota = input.routingQuota ?? { limited: false };
  const stops: ItineraryStop[] = input.stops
    .slice(0, MAX_STOPS_PER_DAY)
    .map((candidate, index) => ({
      id: randomUUID(),
      placeId: candidate.place.id,
      position: index + 1,
      estimatedVisitMinutes: candidate.visitMinutes,
      reason: candidate.reason,
      openingStatus: candidate.openingStatus ?? "unknown",
      place: {
        id: candidate.place.id,
        provider: candidate.place.provider,
        providerPlaceId: candidate.place.providerPlaceId,
        name: candidate.place.name,
        category: candidate.place.category,
        latitude: candidate.place.latitude,
        longitude: candidate.place.longitude,
        address: candidate.place.address,
        sourceUrl: candidate.place.sourceUrl,
      },
    }));

  const segments: RouteSegment[] = [];
  const walkingSeconds: number[] = [];
  for (let index = 1; index < stops.length; index += 1) {
    const from = stops[index - 1];
    const to = stops[index];
    if (!from || !to) {
      continue;
    }
    const segment = await buildSegment(
      routing,
      from,
      to,
      input.unavailableModes,
      routingQuota,
    );
    segments.push(segment);
    walkingSeconds.push(
      segment.estimates.walking.durationSeconds ??
        estimateWalkingSeconds(from.place, to.place),
    );
  }

  const budget = evaluateDayBudget(
    stops.map((stop) => stop.estimatedVisitMinutes),
    walkingSeconds,
  );
  if (!budget.withinBudget) {
    input.warnings.push(
      `Day ${input.dayNumber} is estimated at ${formatMinutes(budget.totalMinutes)}, above the ${DAY_BUDGET_MINUTES / 60}-hour budget.`,
    );
  }

  return {
    id: randomUUID(),
    dayNumber: input.dayNumber,
    title: input.title,
    notes:
      stops.length === 0
        ? "No stops could be planned for this day."
        : `Estimated ${formatMinutes(budget.totalMinutes)} including visits and walking.`,
    stops,
    segments,
  };
}

async function buildSegment(
  routing: RoutingProvider,
  from: ItineraryStop,
  to: ItineraryStop,
  unavailableModes: Map<TravelMode, number>,
  routingQuota: RoutingQuotaState,
): Promise<RouteSegment> {
  const waypoints = [from.place, to.place].map((place) => ({
    latitude: place.latitude,
    longitude: place.longitude,
  }));

  const responses: Array<RouteResponse | null> = [];
  // Serial per mode so a 429 can stop the rest of this generation.
  for (const mode of travelModes) {
    if (routingQuota.limited) {
      responses.push(null);
      continue;
    }
    const result = await tryRoute(routing, mode, waypoints);
    if (result.rateLimited) {
      routingQuota.limited = true;
      responses.push(null);
      continue;
    }
    responses.push(result.response);
  }

  const estimates: Record<TravelMode, ModeEstimate> = {
    walking: unavailable(),
    cycling: unavailable(),
    driving: unavailable(),
    transit: unavailable(),
  };
  travelModes.forEach((mode, index) => {
    const estimate = toEstimate(responses[index] ?? null);
    estimates[mode] = estimate;
    if (!estimate.available) {
      unavailableModes.set(mode, (unavailableModes.get(mode) ?? 0) + 1);
    }
  });

  const available = responses.filter(
    (response): response is RouteResponse => response !== null,
  );
  const geometries: Record<TravelMode, RouteResponse["geometry"]> = {
    walking: null,
    cycling: null,
    driving: null,
    transit: null,
  };
  travelModes.forEach((mode, index) => {
    geometries[mode] = responses[index]?.geometry ?? null;
  });
  return {
    id: randomUUID(),
    fromStopId: from.id,
    toStopId: to.id,
    estimates,
    transitSummary: transitSummaryOf(responses, estimates.transit),
    geometries,
    geometry: geometries.walking,
    provider: routing.provider,
    calculatedAt: new Date().toISOString(),
    isEstimate:
      available.length === 0 ||
      available.every((response) => response.isEstimate),
  };
}

async function tryRoute(
  routing: RoutingProvider,
  mode: TravelMode,
  waypoints: Array<{ latitude: number; longitude: number }>,
): Promise<{ response: RouteResponse | null; rateLimited: boolean }> {
  try {
    const response = await routing.route({
      mode,
      waypoints,
      includeGeometry: true,
    });
    return { response, rateLimited: false };
  } catch (error) {
    if (
      error instanceof RoutingRequestError &&
      error.reason === "rate-limited"
    ) {
      return { response: null, rateLimited: true };
    }
    return { response: null, rateLimited: false };
  }
}

function toEstimate(response: RouteResponse | null): ModeEstimate {
  if (
    !response ||
    response.distanceMeters === null ||
    response.durationSeconds === null
  ) {
    return unavailable();
  }

  return {
    distanceMeters: response.distanceMeters,
    durationSeconds: response.durationSeconds,
    available: true,
  };
}

function transitSummaryOf(
  responses: ReadonlyArray<RouteResponse | null>,
  transit: ModeEstimate,
): string | null {
  if (!transit.available) {
    return null;
  }

  const index = travelModes.indexOf("transit");
  return responses[index]?.transitSummary ?? null;
}

function unavailable(): ModeEstimate {
  return { distanceMeters: null, durationSeconds: null, available: false };
}

function formatMinutes(total: number): string {
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return hours > 0 ? `${hours}h ${minutes}min` : `${minutes}min`;
}
