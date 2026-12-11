import type { Place, PlaceSearchQuery } from "@intellitravel/contracts";
import { describe, expect, it, vi } from "vitest";
import { SearchPlaces } from "../../places/application/search-places.js";
import { PlaceCatalog } from "../../places/place-catalog.js";
import type {
  PlacesProvider,
  PlacesSearchResult,
} from "../../places/places-provider.js";
import {
  buildItineraryFixture,
  buildPlace,
  buildTrip,
} from "../itineraries.testing.js";
import {
  SearchAlternatives,
  TripWithoutCoordinatesError,
  indoorCategories,
  outdoorCategories,
} from "./search-alternatives.js";

function setup(places: Place[]) {
  const search = vi.fn<
    (query: PlaceSearchQuery) => Promise<PlacesSearchResult>
  >(() => Promise.resolve({ places, provider: "mock" }));
  const provider: PlacesProvider = { provider: "mock", search };
  return {
    search,
    alternatives: new SearchAlternatives(
      new SearchPlaces(provider, new PlaceCatalog()),
    ),
  };
}

const park = buildPlace("park", { name: "Parque", category: "park" });
const used = buildPlace("used", {
  name: "Museo ya visitado",
  category: "museum",
});
const museum = buildPlace("museum", {
  name: "Museo nuevo",
  category: "museum",
  latitude: 35.002,
});
const farMuseum = buildPlace("far", {
  name: "Museo lejano",
  category: "museum",
  latitude: 35.04,
});
const restaurant = buildPlace("food", {
  name: "Restaurante",
  category: "restaurant",
});

describe("SearchAlternatives", () => {
  const itinerary = buildItineraryFixture({
    days: [{ dayNumber: 1, places: [park, used] }],
  });

  it("returns only the requested categories, excluding stops already in the plan", async () => {
    const { alternatives, search } = setup([used, museum, restaurant, park]);

    const result = await alternatives.execute({
      trip: buildTrip(),
      itinerary,
      categories: indoorCategories,
      limit: 5,
    });

    const names = result.map((item) => item.place.name);
    expect(names).toContain("Museo nuevo");
    expect(names).toContain("Restaurante");
    expect(names).not.toContain("Museo ya visitado");
    expect(names).not.toContain("Parque");
    expect(search).toHaveBeenCalledOnce();
  });

  it("excludes a stop already in the plan even under another provider id", async () => {
    const clone = buildPlace("clone", {
      name: "Museo Ya Visitado",
      category: "museum",
    });
    const { alternatives } = setup([clone, museum]);

    const result = await alternatives.execute({
      trip: buildTrip(),
      itinerary,
      categories: indoorCategories,
      limit: 5,
    });

    expect(result.map((item) => item.place.name)).toEqual(["Museo nuevo"]);
  });

  it("respects the limit and reports straight-line distance", async () => {
    const { alternatives } = setup([museum, farMuseum]);

    const result = await alternatives.execute({
      trip: buildTrip(),
      itinerary,
      categories: ["museum"],
      limit: 1,
    });

    expect(result).toHaveLength(1);
    expect(result[0]?.distanceMeters).toBeGreaterThanOrEqual(0);
  });

  it("works without an itinerary, around the destination", async () => {
    const { alternatives, search } = setup([museum]);

    const result = await alternatives.execute({
      trip: buildTrip(),
      itinerary: null,
      categories: indoorCategories,
      limit: 3,
    });

    expect(result).toHaveLength(1);
    expect(search.mock.calls[0]?.[0]).toMatchObject({ lat: 35, lon: 135 });
  });

  it("fails clearly when the trip has no coordinates", async () => {
    const { alternatives } = setup([]);

    await expect(
      alternatives.execute({
        trip: buildTrip({ destinationLat: null, destinationLon: null }),
        itinerary: null,
        categories: indoorCategories,
        limit: 3,
      }),
    ).rejects.toBeInstanceOf(TripWithoutCoordinatesError);
  });

  it("keeps indoor and outdoor categories disjoint", () => {
    expect(
      indoorCategories.filter((category) =>
        outdoorCategories.includes(category),
      ),
    ).toEqual([]);
  });
});
