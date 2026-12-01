import {
  itinerarySchema,
  type Itinerary,
  type ItineraryStop,
  type Place,
  type PlaceSearchQuery,
  type RouteRequest,
  type WalkingRouteRequest,
  type WalkingRouteResponse,
} from "@travelmind/contracts";
import { describe, expect, it, vi } from "vitest";
import { PlaceCatalog } from "../../places/place-catalog.js";
import { SearchPlaces } from "../../places/application/search-places.js";
import {
  PlacesRequestError,
  type PlacesProvider,
  type PlacesSearchResult,
} from "../../places/places-provider.js";
import {
  MockRoutingProvider,
  RoutingRequestError,
  type RoutingProvider,
} from "../../routing/routing-provider.js";
import { buildPlace, buildTrip } from "../itineraries.testing.js";
import type {
  ItinerariesRepository,
  NewItineraryRevision,
} from "./itineraries.repository.js";
import { ModifyItinerary } from "./modify-itinerary.js";

const museum = buildPlace("node:1", {
  name: "Kyoto National Museum",
  latitude: 35,
  longitude: 135,
});
const temple = buildPlace("node:2", {
  name: "Kiyomizu-dera",
  category: "temple",
  latitude: 35.01,
  longitude: 135.01,
});
const shrine = buildPlace("node:3", {
  name: "Fushimi Inari",
  category: "temple",
  latitude: 34.967,
  longitude: 135.772,
});

class InMemoryItineraries implements ItinerariesRepository {
  readonly saved: NewItineraryRevision[] = [];

  saveRevision(input: NewItineraryRevision): Promise<Itinerary> {
    this.saved.push(input);
    return Promise.resolve(
      itinerarySchema.parse({
        id: "0d7f5f0e-7a52-4d6e-9d84-5f2b9a3c1e11",
        tripId: input.tripId,
        status: "ready",
        revisionNumber: 4,
        planningSummary: input.planningSummary,
        createdBy: input.createdBy,
        days: input.days,
        warnings: input.warnings,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      }),
    );
  }

  findCurrentByTripId(): Promise<Itinerary | null> {
    return Promise.resolve(null);
  }
}

function stop(place: Place, position: number): ItineraryStop {
  return {
    id: crypto.randomUUID(),
    placeId: place.id,
    position,
    estimatedVisitMinutes: 60,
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
      sourceUrl: place.sourceUrl,
    },
  };
}

function itinerary(
  days: Array<{ dayNumber: number; places: Place[] }>,
): Itinerary {
  return itinerarySchema.parse({
    id: "1d7f5f0e-7a52-4d6e-9d84-5f2b9a3c1e11",
    tripId: buildTrip().id,
    status: "ready",
    revisionNumber: 2,
    planningSummary: "Plan inicial",
    createdBy: "assistant",
    days: days.map((day) => ({
      id: crypto.randomUUID(),
      dayNumber: day.dayNumber,
      title: `Day ${day.dayNumber}`,
      notes: "Notas",
      stops: day.places.map((place, index) => stop(place, index + 1)),
      segments: [],
    })),
    warnings: ["Opening hours were not verified for these places."],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  });
}

function setup(searchResult: Place[] | Error = []) {
  const catalog = new PlaceCatalog();
  const search = vi.fn<
    (query: PlaceSearchQuery) => Promise<PlacesSearchResult>
  >(() =>
    searchResult instanceof Error
      ? Promise.reject(searchResult)
      : Promise.resolve({ places: searchResult, provider: "mock" }),
  );
  const provider: PlacesProvider = { provider: "mock", search };
  const repository = new InMemoryItineraries();
  const routing = new MockRoutingProvider();
  const route = vi.spyOn(routing, "route");
  const useCase = new ModifyItinerary(
    new SearchPlaces(provider, catalog),
    routing,
    repository,
  );
  return { useCase, repository, route, search };
}

describe("ModifyItinerary", () => {
  const current = itinerary([
    { dayNumber: 1, places: [museum, temple] },
    { dayNumber: 2, places: [shrine] },
  ]);

  it("removes a stop, keeps the other day and recalculates only the affected day", async () => {
    const { useCase, repository, route } = setup();
    const before = JSON.stringify(current);

    const result = await useCase.execute({
      trip: buildTrip(),
      itinerary: current,
      text: "Quita Kyoto National Museum del día 1",
      placeNameHint: museum.name,
      selectedPlace: null,
    });

    expect(JSON.stringify(current)).toBe(before);
    expect(result.kind).toBe("updated");
    if (result.kind !== "updated") {
      return;
    }
    expect(result.itinerary.revisionNumber).toBe(4);
    expect(result.reply).toContain("Nueva revisión 4");
    expect(repository.saved).toHaveLength(1);
    const saved = repository.saved[0];
    expect(saved?.createdBy).toBe("user");
    expect(saved?.places).toEqual([]);
    expect(saved?.days[0]?.stops.map((item) => item.place.name)).toEqual([
      "Kiyomizu-dera",
    ]);
    expect(saved?.days[1]?.stops.map((item) => item.place.name)).toEqual([
      "Fushimi Inari",
    ]);
    expect(saved?.days[0]?.stops[0]?.id).not.toBe(
      current.days[0]?.stops[1]?.id,
    );
    expect(route).not.toHaveBeenCalled();
    expect(saved?.planningSummary).toContain("Quitada");
    expect(saved?.warnings).toContain(
      "Opening hours were not verified for these places.",
    );
  });

  it("adds a searched place and routes the day that changed", async () => {
    const { useCase, repository, route, search } = setup([shrine]);
    const oneDay = itinerary([{ dayNumber: 1, places: [museum] }]);

    const result = await useCase.execute({
      trip: buildTrip({ durationDays: 1 }),
      itinerary: oneDay,
      text: "Añade Fushimi Inari",
      placeNameHint: null,
      selectedPlace: null,
    });

    expect(result.kind).toBe("updated");
    expect(search).toHaveBeenCalledOnce();
    const saved = repository.saved[0];
    expect(saved?.places.map((place) => place.id)).toEqual([shrine.id]);
    expect(saved?.days[0]?.stops.map((item) => item.place.name)).toEqual([
      museum.name,
      shrine.name,
    ]);
    expect(saved?.days[0]?.segments).toHaveLength(1);
    expect(route.mock.calls.map(([input]) => input?.mode).sort()).toEqual([
      "cycling",
      "driving",
      "transit",
      "walking",
    ]);
  });

  it("adds the selected pin without searching", async () => {
    const { useCase, search, repository } = setup();
    const oneDay = itinerary([{ dayNumber: 1, places: [museum] }]);

    const result = await useCase.execute({
      trip: buildTrip({ durationDays: 1 }),
      itinerary: oneDay,
      text: "Añade este lugar",
      placeNameHint: null,
      selectedPlace: shrine,
    });

    expect(result.kind).toBe("updated");
    expect(search).not.toHaveBeenCalled();
    expect(repository.saved[0]?.days[0]?.stops[1]?.place.name).toBe(
      shrine.name,
    );
  });

  it("moves a stop onto another day and routes both days", async () => {
    const { useCase, repository, route } = setup();

    const result = await useCase.execute({
      trip: buildTrip(),
      itinerary: current,
      text: "Mueve Kiyomizu-dera al día 2",
      placeNameHint: temple.name,
      selectedPlace: null,
    });

    expect(result.kind).toBe("updated");
    const saved = repository.saved[0];
    expect(saved?.days[0]?.stops.map((item) => item.place.name)).toEqual([
      museum.name,
    ]);
    expect(saved?.days[1]?.stops.map((item) => item.place.name)).toEqual([
      shrine.name,
      temple.name,
    ]);
    expect(route).toHaveBeenCalled();
    const routedDays = new Set(
      route.mock.calls.map((call) => call[0]?.waypoints[0]?.latitude),
    );
    expect(routedDays.size).toBeGreaterThan(0);
  });

  it("does not save when the place, the day or the provider is missing", async () => {
    const missing = setup();
    const absent = await missing.useCase.execute({
      trip: buildTrip(),
      itinerary: current,
      text: "Quita un parque",
      placeNameHint: null,
      selectedPlace: null,
    });
    expect(absent).toMatchObject({ kind: "unchanged", clarification: true });
    expect(missing.repository.saved).toHaveLength(0);

    const fullDay = itinerary([
      {
        dayNumber: 1,
        places: Array.from({ length: 8 }, (_, index) =>
          buildPlace(`node:full-${index}`, {
            name: `Parada ${index}`,
            latitude: 35 + index / 100,
          }),
        ),
      },
    ]);
    const overflow = await missing.useCase.execute({
      trip: buildTrip({ durationDays: 1 }),
      itinerary: fullDay,
      text: "Añade este lugar",
      placeNameHint: null,
      selectedPlace: shrine,
    });
    expect(overflow.kind).toBe("unchanged");
    if (overflow.kind === "unchanged") {
      expect(overflow.reply).toContain("máximo");
    }

    const down = setup(new PlacesRequestError("unavailable"));
    const failed = await down.useCase.execute({
      trip: buildTrip({ durationDays: 1 }),
      itinerary: itinerary([{ dayNumber: 1, places: [museum] }]),
      text: "Añade Fushimi Inari",
      placeNameHint: null,
      selectedPlace: null,
    });
    expect(failed).toMatchObject({ kind: "unchanged", clarification: true });
    expect(down.repository.saved).toHaveLength(0);
    expect(failed.kind === "unchanged" && failed.reply).toContain(
      "no puedo buscar",
    );
  });

  it("saves the revision when routing is unavailable and says the walking time is unverified", async () => {
    const failing: RoutingProvider = {
      provider: "mock",
      route: (_input: RouteRequest) =>
        Promise.reject(new RoutingRequestError("unavailable")),
      routeWalking: (_input: WalkingRouteRequest) =>
        Promise.reject(
          new RoutingRequestError("unavailable"),
        ) as Promise<WalkingRouteResponse>,
    };
    const repository = new InMemoryItineraries();
    const useCase = new ModifyItinerary(
      new SearchPlaces(
        { provider: "mock", search: vi.fn() },
        new PlaceCatalog(),
      ),
      failing,
      repository,
    );
    const oneDay = itinerary([{ dayNumber: 1, places: [museum] }]);

    const result = await useCase.execute({
      trip: buildTrip({ durationDays: 1 }),
      itinerary: oneDay,
      text: "Añade este lugar",
      placeNameHint: null,
      selectedPlace: shrine,
    });

    expect(result.kind).toBe("updated");
    if (result.kind !== "updated") {
      return;
    }
    expect(result.reply).toContain(
      "No he podido verificar el tiempo de trayecto",
    );
    expect(
      repository.saved[0]?.days[0]?.segments[0]?.estimates.walking.available,
    ).toBe(false);
  });

  it("asks for a destination day before moving", async () => {
    const { useCase, repository } = setup();
    const result = await useCase.execute({
      trip: buildTrip(),
      itinerary: current,
      text: "Mueve Kiyomizu-dera",
      placeNameHint: temple.name,
      selectedPlace: null,
    });

    expect(result).toMatchObject({ kind: "unchanged", clarification: true });
    expect(repository.saved).toHaveLength(0);
  });
});
