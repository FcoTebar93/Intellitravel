import { describe, expect, it, vi } from "vitest";
import type { CreateTripRequest, Trip } from "@intellitravel/contracts";
import {
  GeocodingRequestError,
  type GeocodingProvider,
} from "../../geocoding/geocoding-provider.js";
import { CreateTrip } from "./create-trip.js";
import type { TripsRepository } from "./trips.repository.js";

const input: CreateTripRequest = {
  destinationQuery: "Madrid",
  durationDays: 3,
  interests: ["museos"],
  freeTextPreferences: "",
  pace: "balanced",
  transportMode: "walking",
};

const saved: Trip = {
  id: "6b9f1c0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
  destinationQuery: "Madrid",
  destinationName: "Madrid, España",
  destinationLat: 40.4168,
  destinationLon: -3.7038,
  durationDays: 3,
  interests: ["museos"],
  freeTextPreferences: "",
  pace: "balanced",
  transportMode: "walking",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("CreateTrip", () => {
  it("persists geocoded coordinates when the provider finds a hit", async () => {
    const trips: TripsRepository = {
      create: vi.fn().mockResolvedValue(saved),
      findById: vi.fn(),
      listRecent: vi.fn(),
      deleteById: vi.fn(),
      rememberDestination: vi.fn(),
    };
    const geocoding: GeocodingProvider = {
      provider: "nominatim",
      geocode: vi.fn().mockResolvedValue({
        name: "Madrid, España",
        lat: 40.4168,
        lon: -3.7038,
      }),
    };

    const enqueue = { execute: vi.fn().mockResolvedValue(undefined) };
    const result = await new CreateTrip(
      trips,
      geocoding,
      enqueue as never,
    ).execute(input);

    expect(trips.create).toHaveBeenCalledWith({
      ...input,
      destinationName: "Madrid, España",
      destinationLat: 40.4168,
      destinationLon: -3.7038,
    });
    expect(enqueue.execute).toHaveBeenCalledWith({
      type: "TripCreated",
      tripId: saved.id,
    });
    expect(result).toEqual(saved);
  });

  it("keeps null coordinates when geocoding fails", async () => {
    const trips: TripsRepository = {
      create: vi.fn().mockResolvedValue({
        ...saved,
        destinationName: null,
        destinationLat: null,
        destinationLon: null,
      }),
      findById: vi.fn(),
      listRecent: vi.fn(),
      deleteById: vi.fn(),
      rememberDestination: vi.fn(),
    };
    const geocoding: GeocodingProvider = {
      provider: "nominatim",
      geocode: vi
        .fn()
        .mockRejectedValue(new GeocodingRequestError("unavailable")),
    };

    await new CreateTrip(trips, geocoding).execute(input);

    expect(trips.create).toHaveBeenCalledWith({
      ...input,
      destinationName: null,
      destinationLat: null,
      destinationLon: null,
    });
  });
});
