import { describe, expect, it } from "vitest";
import {
  buildItineraryFixture,
  buildPlace,
} from "../../itineraries/itineraries.testing.js";
import { PlaceCatalog } from "../place-catalog.js";
import { rememberItineraryPlaces } from "./remember-itinerary-places.js";

describe("rememberItineraryPlaces", () => {
  it("rehydrates catalog entries from itinerary stop snapshots", () => {
    const place = buildPlace("node:kiyomizu", {
      name: "Kiyomizu-dera",
      category: "temple",
      address: "1 Chome-294 Kiyomizu, Higashiyama",
      latitude: 34.9949,
      longitude: 135.785,
    });
    const itinerary = buildItineraryFixture({
      days: [{ dayNumber: 1, places: [place] }],
    });

    const catalog = new PlaceCatalog();
    expect(catalog.get(place.id)).toBeNull();

    rememberItineraryPlaces(catalog, itinerary);

    const remembered = catalog.get(place.id);
    expect(remembered?.name).toBe("Kiyomizu-dera");
    expect(remembered?.address).toBe(place.address);
    expect(remembered?.latitude).toBe(place.latitude);
    expect(remembered?.longitude).toBe(place.longitude);
  });

  it("no-ops for a missing itinerary", () => {
    const catalog = new PlaceCatalog();
    rememberItineraryPlaces(catalog, null);
    rememberItineraryPlaces(catalog, undefined);
  });
});
