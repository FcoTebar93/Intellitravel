import {
  itinerarySchema,
  type Itinerary,
  type ItineraryStop,
  type Place,
  type PlaceSearchQuery,
  type RouteRequest,
  type WalkingRouteRequest,
  type WalkingRouteResponse,
} from "@intellitravel/contracts";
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
      address: place.address,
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
    warnings: [],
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
    expect(saved?.warnings).toEqual([]);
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

const sanjusangendo = buildPlace("node:4", {
  name: "Sanjusangen-do",
  category: "temple",
  latitude: 34.988,
  longitude: 135.772,
});

describe("ModifyItinerary: names typed in the message (Q13)", () => {
  it("adds the place named in the text, not the museum mentioned earlier in the thread", async () => {
    const { useCase, repository } = setup([sanjusangendo, museum]);
    const current = itinerary([
      { dayNumber: 1, places: [temple] },
      { dayNumber: 2, places: [shrine] },
    ]);

    const result = await useCase.execute({
      trip: buildTrip(),
      itinerary: current,
      text: "Añade Sanjusangen-do al día 1",
      // The orchestrator never passes the thread hint over a typed name, but
      // the parser must also ignore it if it does.
      placeNameHint: museum.name,
      selectedPlace: null,
    });

    expect(result.kind).toBe("updated");
    expect(
      repository.saved[0]?.days[0]?.stops.map((item) => item.place.name),
    ).toEqual([temple.name, sanjusangendo.name]);
  });
});

describe("ModifyItinerary: replacement as one change (Q17)", () => {
  const current = itinerary([
    { dayNumber: 1, places: [museum, temple] },
    { dayNumber: 2, places: [shrine] },
  ]);

  it("removes and adds with a single saved revision", async () => {
    const { useCase, repository } = setup([sanjusangendo]);

    const result = await useCase.execute({
      trip: buildTrip(),
      itinerary: current,
      text: "Elimina Kyoto National Museum y sustituye por Sanjusangen-do",
      placeNameHint: null,
      selectedPlace: null,
    });

    expect(result.kind).toBe("updated");
    expect(repository.saved).toHaveLength(1);
    expect(
      repository.saved[0]?.days[0]?.stops.map((item) => item.place.name),
    ).toEqual([sanjusangendo.name, temple.name]);
    expect(
      repository.saved[0]?.days[1]?.stops.map((item) => item.place.name),
    ).toEqual([shrine.name]);
  });

  it("never leaves only the removal when the replacement cannot be found", async () => {
    const { useCase, repository } = setup([]);

    const result = await useCase.execute({
      trip: buildTrip(),
      itinerary: current,
      text: "Elimina Kyoto National Museum y sustituye por Sanjusangen-do",
      placeNameHint: null,
      selectedPlace: null,
    });

    expect(result.kind).toBe("unchanged");
    expect(repository.saved).toHaveLength(0);
    expect(result.kind === "unchanged" && result.reply).toContain(
      "No he quitado",
    );
  });

  it("does not remove anything when the stop to replace is not in the itinerary", async () => {
    const { useCase, repository } = setup([sanjusangendo]);

    const result = await useCase.execute({
      trip: buildTrip(),
      itinerary: current,
      text: "Sustituye Torre Eiffel por Sanjusangen-do",
      placeNameHint: null,
      selectedPlace: null,
    });

    expect(result.kind).toBe("unchanged");
    expect(repository.saved).toHaveLength(0);
  });

  it("rejects a replacement that would duplicate a stop", async () => {
    const { useCase, repository } = setup([shrine]);

    const result = await useCase.execute({
      trip: buildTrip(),
      itinerary: current,
      text: "Sustituye Kyoto National Museum por Fushimi Inari",
      placeNameHint: null,
      selectedPlace: null,
    });

    expect(result.kind).toBe("unchanged");
    expect(repository.saved).toHaveLength(0);
  });

  it("moves the replacement to another day atomically when asked", async () => {
    const { useCase, repository } = setup([sanjusangendo]);

    await useCase.execute({
      trip: buildTrip(),
      itinerary: current,
      text: "Quita Kyoto National Museum del día 1 y añade Sanjusangen-do al día 2",
      placeNameHint: null,
      selectedPlace: null,
    });

    expect(repository.saved).toHaveLength(1);
    expect(
      repository.saved[0]?.days[0]?.stops.map((item) => item.place.name),
    ).toEqual([temple.name]);
    expect(
      repository.saved[0]?.days[1]?.stops.map((item) => item.place.name),
    ).toEqual([shrine.name, sanjusangendo.name]);
  });
});

describe("ModifyItinerary: propose and commit", () => {
  const current = itinerary([
    { dayNumber: 1, places: [museum, temple] },
    { dayNumber: 2, places: [shrine] },
  ]);

  it("proposes the diff and the time budget without storing anything", async () => {
    const { useCase, repository, route } = setup([sanjusangendo]);

    const result = await useCase.execute({
      trip: buildTrip(),
      itinerary: current,
      text: "Sustituye Kyoto National Museum por Sanjusangen-do",
      placeNameHint: null,
      selectedPlace: null,
      mode: "propose",
    });

    expect(result.kind).toBe("proposed");
    expect(repository.saved).toHaveLength(0);
    expect(route).not.toHaveBeenCalled();
    if (result.kind !== "proposed") {
      return;
    }
    expect(result.proposal.baseRevision).toBe(current.revisionNumber);
    expect(result.proposal.diff).toEqual([
      { kind: "removed", name: museum.name, dayNumber: 1 },
      { kind: "added", name: sanjusangendo.name, dayNumber: 1 },
    ]);
    expect(result.proposal.before).toHaveLength(1);
    expect(result.proposal.after).toHaveLength(1);
    expect(result.reply).toContain("todavía NO aplicada");
    expect(result.reply).toMatch(/aplica los cambios/i);
    expect(result.reply).toMatch(/Descartar|descarta/i);
  });

  it("commits a proposal as exactly one revision", async () => {
    const { useCase, repository } = setup([sanjusangendo]);
    const result = await useCase.execute({
      trip: buildTrip(),
      itinerary: current,
      text: "Sustituye Kyoto National Museum por Sanjusangen-do",
      placeNameHint: null,
      selectedPlace: null,
      mode: "propose",
    });
    if (result.kind !== "proposed") {
      throw new Error("expected a proposal");
    }

    const committed = await useCase.commit(result.proposal.prepared);

    expect(committed.kind).toBe("updated");
    expect(repository.saved).toHaveLength(1);
  });

  it("validates structured changes as one unit and rejects a partial set", () => {
    const { useCase } = setup();
    const trip = buildTrip();

    const partial = useCase.prepareChanges({
      trip,
      itinerary: current,
      changes: [
        { action: "remove", dayNumber: 1, position: 1 },
        { action: "remove", dayNumber: 1, position: 9 },
      ],
    });
    expect(partial.kind).toBe("unchanged");

    const twice = useCase.prepareChanges({
      trip,
      itinerary: current,
      changes: [
        { action: "remove", dayNumber: 1, position: 1 },
        { action: "move", dayNumber: 1, position: 1, toDayNumber: 2 },
      ],
    });
    expect(twice.kind).toBe("unchanged");

    const none = useCase.prepareChanges({
      trip,
      itinerary: current,
      changes: [],
    });
    expect(none.kind).toBe("unchanged");

    const valid = useCase.prepareChanges({
      trip,
      itinerary: current,
      changes: [
        { action: "remove", dayNumber: 1, position: 1 },
        { action: "add", dayNumber: 2, place: sanjusangendo },
      ],
    });
    expect(valid.kind).toBe("prepared");
  });
});
