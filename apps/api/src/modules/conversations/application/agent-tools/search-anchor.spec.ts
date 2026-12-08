import { describe, expect, it, vi } from "vitest";
import {
  buildPlace,
  buildTrip,
} from "../../../itineraries/itineraries.testing.js";
import { PlaceNotFoundError } from "../../../places/application/place-not-found.error.js";
import {
  nearAnchorNeedleFromQuestion,
  resolveSearchOrigin,
} from "./search-anchor.js";

const kiyomizu = buildPlace("node:kiyomizu", {
  name: "Kiyomizu-dera",
  category: "temple",
  latitude: 34.9949,
  longitude: 135.785,
});

const museum = buildPlace("node:museum", {
  name: "Kyoto National Museum",
  category: "museum",
  latitude: 34.99,
  longitude: 135.78,
});

describe("nearAnchorNeedleFromQuestion", () => {
  it("extracts the named stop after cerca de", () => {
    expect(
      nearAnchorNeedleFromQuestion(
        "¿Hay algún templo cerca de Kiyomizu-dera que merezca la pena?",
      ),
    ).toBe("Kiyomizu-dera");
  });

  it("returns null without cerca de phrasing", () => {
    expect(nearAnchorNeedleFromQuestion("¿Qué templos hay en Kioto?")).toBe(
      null,
    );
  });
});

describe("resolveSearchOrigin", () => {
  const trip = buildTrip({
    destinationLat: 35.0116,
    destinationLon: 135.7681,
  });

  it("anchors search to a known itinerary stop when named", () => {
    const getPlace = {
      execute: vi.fn((id: string) => {
        if (id === kiyomizu.id) {
          return kiyomizu;
        }
        if (id === museum.id) {
          return museum;
        }
        throw new PlaceNotFoundError(id);
      }),
    };

    const origin = resolveSearchOrigin(
      "¿Hay algún templo cerca de Kiyomizu-dera?",
      new Set([museum.id, kiyomizu.id]),
      getPlace,
      trip,
    );

    expect(origin.anchor?.placeId).toBe(kiyomizu.id);
    expect(origin.lat).toBe(kiyomizu.latitude);
    expect(origin.lon).toBe(kiyomizu.longitude);
  });

  it("falls back to the trip destination when the needle is unknown", () => {
    const getPlace = {
      execute: vi.fn((id: string) => {
        if (id === museum.id) {
          return museum;
        }
        throw new PlaceNotFoundError(id);
      }),
    };

    const origin = resolveSearchOrigin(
      "¿Hay algún templo cerca de Fushimi Inari?",
      new Set([museum.id]),
      getPlace,
      trip,
    );

    expect(origin.anchor).toBeNull();
    expect(origin.lat).toBe(trip.destinationLat);
    expect(origin.lon).toBe(trip.destinationLon);
  });
});
