import { describe, expect, it, vi } from "vitest";
import type { Trip } from "@intellitravel/contracts";
import type { GeocodingProvider } from "../../geocoding/geocoding-provider.js";
import { GetTrip } from "./get-trip.js";
import { TripNotFoundError } from "./trip-not-found.error.js";
import type { NewTrip, TripsRepository } from "./trips.repository.js";

const trip: Trip = {
  id: "6b9f1c0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
  destinationQuery: "Kyoto, Japan",
  destinationName: null,
  destinationLat: null,
  destinationLon: null,
  durationDays: 3,
  interests: ["Buddhism"],
  freeTextPreferences: "",
  pace: "balanced",
  transportMode: "walking",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

function repositoryReturning(found: Trip | null): TripsRepository {
  return {
    create: vi.fn<(input: NewTrip) => Promise<Trip>>(),
    findById: vi.fn<(id: string) => Promise<Trip | null>>(async () => found),
    listRecent: vi.fn(async () => []),
    deleteById: vi.fn(async () => false),
    rememberDestination: vi.fn(),
  };
}

function geocoderReturning(
  hit: { name: string; lat: number; lon: number } | null,
): GeocodingProvider {
  return {
    provider: "mock",
    geocode: vi.fn(async () => hit),
  };
}

describe("GetTrip", () => {
  it("returns the stored trip when geocoding has no hit", async () => {
    const repository = repositoryReturning(trip);

    await expect(
      new GetTrip(repository, geocoderReturning(null)).execute(trip.id),
    ).resolves.toEqual(trip);
    expect(repository.rememberDestination).not.toHaveBeenCalled();
  });

  it("stores coordinates when the destination was saved without them", async () => {
    const resolved: Trip = {
      ...trip,
      destinationName: "Tokio, Japón",
      destinationLat: 35.68,
      destinationLon: 139.69,
    };
    const repository = repositoryReturning(trip);
    vi.mocked(repository.rememberDestination).mockResolvedValue(resolved);

    await expect(
      new GetTrip(
        repository,
        geocoderReturning({ name: "Tokio, Japón", lat: 35.68, lon: 139.69 }),
      ).execute(trip.id),
    ).resolves.toEqual(resolved);
    expect(repository.rememberDestination).toHaveBeenCalledWith(trip.id, {
      destinationName: "Tokio, Japón",
      destinationLat: 35.68,
      destinationLon: 139.69,
    });
  });

  it("fails when the trip does not exist", async () => {
    const repository = repositoryReturning(null);

    await expect(
      new GetTrip(repository, geocoderReturning(null)).execute(trip.id),
    ).rejects.toBeInstanceOf(TripNotFoundError);
  });
});
