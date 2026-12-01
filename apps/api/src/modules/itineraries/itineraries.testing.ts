import type { Place, Trip } from "@travelmind/contracts";
import { stablePlaceId } from "../places/place-id.js";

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
