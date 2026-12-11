import { describe, expect, it, vi } from "vitest";
import type { Itinerary, Place, Trip } from "@intellitravel/contracts";
import { ApplyItineraryEdit } from "./apply-itinerary-edit.js";
import { ItineraryNotFoundError } from "./itinerary-errors.js";

const tripId = "6b9f1c0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
const placeId = "0d7f5f0e-7a52-4d6e-9d84-5f2b9a3c1e11";

const trip = {
  id: tripId,
  destinationQuery: "Kyoto",
  destinationName: "Kyoto",
  destinationLat: 35,
  destinationLon: 135,
  durationDays: 2,
  interests: ["museos"],
  freeTextPreferences: "",
  pace: "balanced",
  transportMode: "walking",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
} as Trip;

const place = {
  id: placeId,
  name: "Kiyomizu-dera",
} as Place;

const itinerary = { id: "itin", tripId, revisionNumber: 1 } as Itinerary;

describe("ApplyItineraryEdit", () => {
  it("builds a remove command and returns an updated itinerary", async () => {
    const modify = {
      execute: vi.fn().mockResolvedValue({
        kind: "updated",
        itinerary,
        reply: "Quitada",
      }),
    };
    const useCase = new ApplyItineraryEdit(
      { execute: vi.fn().mockResolvedValue(trip) } as never,
      { execute: vi.fn().mockResolvedValue(itinerary) } as never,
      { execute: vi.fn().mockReturnValue(place) } as never,
      modify as never,
    );

    const result = await useCase.execute(tripId, {
      action: "remove",
      placeId,
    });

    expect(modify.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        text: "Quita Kiyomizu-dera",
        selectedPlace: place,
        placeNameHint: "Kiyomizu-dera",
      }),
    );
    expect(result).toEqual({
      reply: "Quitada",
      clarification: false,
      itineraryUpdated: true,
      itinerary,
    });
  });

  it("tolerates a missing current itinerary", async () => {
    const modify = {
      execute: vi.fn().mockResolvedValue({
        kind: "unchanged",
        reply: "Sin plan",
        clarification: true,
      }),
    };
    const useCase = new ApplyItineraryEdit(
      { execute: vi.fn().mockResolvedValue(trip) } as never,
      {
        execute: vi.fn().mockRejectedValue(new ItineraryNotFoundError(tripId)),
      } as never,
      { execute: vi.fn().mockReturnValue(place) } as never,
      modify as never,
    );

    const result = await useCase.execute(tripId, {
      action: "add",
      placeId,
      dayNumber: 1,
    });

    expect(modify.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        itinerary: null,
        text: "Añade Kiyomizu-dera al día 1",
      }),
    );
    expect(result.itineraryUpdated).toBe(false);
    expect(result.clarification).toBe(true);
  });
});
