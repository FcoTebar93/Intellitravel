import {
  itinerarySchema,
  type Itinerary,
  type Place,
  type Trip,
} from "@intellitravel/contracts";
import { randomUUID } from "node:crypto";
import { stablePlaceId } from "../places/place-id.js";

export interface FixtureDay {
  dayNumber: number;
  places: Place[];
  /** Visit minutes of every stop (default 60). */
  visitMinutes?: number;
  /**
   * One entry per consecutive pair of stops: walking seconds computed by the
   * router, or `null` when the router had no answer. Omit for no segments.
   */
  walkingSeconds?: Array<number | null>;
}

/** Valid itinerary with persisted walking segments, for tests. */
export function buildItineraryFixture(input: {
  tripId?: string;
  revisionNumber?: number;
  days: FixtureDay[];
}): Itinerary {
  const unavailable = {
    distanceMeters: null,
    durationSeconds: null,
    available: false,
  };
  return itinerarySchema.parse({
    id: randomUUID(),
    tripId: input.tripId ?? buildTrip().id,
    status: "ready",
    revisionNumber: input.revisionNumber ?? 2,
    planningSummary: "Plan",
    createdBy: "assistant",
    days: input.days.map((day) => {
      const stops = day.places.map((place, index) => ({
        id: randomUUID(),
        placeId: place.id,
        position: index + 1,
        estimatedVisitMinutes: day.visitMinutes ?? 60,
        reason: "Motivo",
        openingStatus: "unknown",
        place: {
          id: place.id,
          provider: place.provider,
          providerPlaceId: place.providerPlaceId,
          name: place.name,
          category: place.category,
          latitude: place.latitude,
          longitude: place.longitude,
          address: place.address,
          sourceUrl: place.sourceUrl,
        },
      }));
      const segments = (day.walkingSeconds ?? []).flatMap((seconds, index) => {
        const from = stops[index];
        const to = stops[index + 1];
        if (!from || !to) {
          return [];
        }
        return [
          {
            id: randomUUID(),
            fromStopId: from.id,
            toStopId: to.id,
            estimates: {
              walking:
                seconds === null
                  ? unavailable
                  : {
                      distanceMeters: Math.round(seconds * 1.25),
                      durationSeconds: seconds,
                      available: true,
                    },
              cycling: unavailable,
              driving: unavailable,
              transit: unavailable,
            },
            transitSummary: null,
            geometry: null,
            provider: "mock",
            calculatedAt: "2026-01-01T00:00:00.000Z",
            isEstimate: true,
          },
        ];
      });
      return {
        id: randomUUID(),
        dayNumber: day.dayNumber,
        title: `Día ${day.dayNumber}`,
        notes: "",
        stops,
        segments,
      };
    }),
    warnings: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  });
}

export const testCenter = { latitude: 35, longitude: 135 };

export function buildPlace(
  providerPlaceId: string,
  overrides: Partial<Place> = {},
): Place {
  return {
    id: stablePlaceId("mock", providerPlaceId),
    provider: "mock",
    providerPlaceId,
    name: `Place ${providerPlaceId}`,
    category: "museum",
    tags: [],
    latitude: testCenter.latitude,
    longitude: testCenter.longitude,
    address: null,
    website: null,
    wikipediaUrl: null,
    sourceUrl: null,
    attribution: "Test fixture",
    lastFetchedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

export function buildTrip(overrides: Partial<Trip> = {}): Trip {
  return {
    id: "6b9f1c0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
    destinationQuery: "Testville",
    destinationName: "Testville",
    destinationLat: testCenter.latitude,
    destinationLon: testCenter.longitude,
    durationDays: 2,
    interests: ["museums"],
    freeTextPreferences: "",
    pace: "balanced",
    transportMode: "walking",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}
