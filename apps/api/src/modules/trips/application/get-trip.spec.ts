import { describe, expect, it, vi } from "vitest";
import type { CreateTripRequest, Trip } from "@travelmind/contracts";
import { GetTrip } from "./get-trip.js";
import { TripNotFoundError } from "./trip-not-found.error.js";
import type { TripsRepository } from "./trips.repository.js";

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

describe("GetTrip", () => {
  it("returns the stored trip", async () => {
    const repository: TripsRepository = {
      create: vi.fn<(input: CreateTripRequest) => Promise<Trip>>(),
      findById: vi.fn<(id: string) => Promise<Trip | null>>(async () => trip),
    };

    await expect(new GetTrip(repository).execute(trip.id)).resolves.toEqual(
      trip,
    );
  });

  it("fails when the trip does not exist", async () => {
    const repository: TripsRepository = {
      create: vi.fn<(input: CreateTripRequest) => Promise<Trip>>(),
      findById: vi.fn<(id: string) => Promise<Trip | null>>(async () => null),
    };

    await expect(
      new GetTrip(repository).execute(trip.id),
    ).rejects.toBeInstanceOf(TripNotFoundError);
  });
});
