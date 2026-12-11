import {
  itinerarySchema,
  type Itinerary,
  type ItineraryProposal,
  type Place,
  type PlaceSearchQuery,
  type RouteRequest,
  type RouteResponse,
  type Trip,
  type WalkingRouteRequest,
  type WalkingRouteResponse,
} from "@intellitravel/contracts";
import { describe, expect, it, vi } from "vitest";
import { PlaceCatalog } from "../../places/place-catalog.js";
import {
  type PlacesProvider,
  type PlacesSearchResult,
} from "../../places/places-provider.js";
import { SearchPlaces } from "../../places/application/search-places.js";
import {
  MockRoutingProvider,
  RoutingRequestError,
  type RoutingProvider,
} from "../../routing/routing-provider.js";
import {
  GeminiRequestError,
  MockLanguageModel,
  type LanguageModel,
  type ProposeItineraryInput,
} from "../../assistant/language-model.js";
import type { GeocodingProvider } from "../../geocoding/geocoding-provider.js";
import { GetTrip } from "../../trips/application/get-trip.js";
import type { TripsRepository } from "../../trips/application/trips.repository.js";
import { buildPlace, buildTrip, testCenter } from "../itineraries.testing.js";
import { GenerateItinerary } from "./generate-itinerary.js";
import { ItineraryValidationFailedError } from "./itinerary-errors.js";
import type {
  ItinerariesRepository,
  NewItineraryRevision,
} from "./itineraries.repository.js";

class InMemoryItineraries implements ItinerariesRepository {
  readonly saved: NewItineraryRevision[] = [];

  saveRevision(input: NewItineraryRevision): Promise<Itinerary> {
    this.saved.push(input);
    return Promise.resolve({
      id: "0d7f5f0e-7a52-4d6e-9d84-5f2b9a3c1e11",
      tripId: input.tripId,
      status: "ready",
      revisionNumber: this.saved.length,
      planningSummary: input.planningSummary,
      createdBy: input.createdBy,
      days: input.days,
      warnings: input.warnings,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
  }

  findCurrentByTripId(): Promise<Itinerary | null> {
    return Promise.resolve(null);
  }
}

class ModeFailingRouting implements RoutingProvider {
  readonly provider = "mock" as const;
  private readonly delegate = new MockRoutingProvider();

  constructor(private readonly failing: RouteRequest["mode"]) {}

  route(input: RouteRequest): Promise<RouteResponse> {
    if (input.mode === this.failing) {
      return Promise.reject(new RoutingRequestError("unavailable"));
    }

    return this.delegate.route(input);
  }

  routeWalking(input: WalkingRouteRequest): Promise<WalkingRouteResponse> {
    return this.delegate.routeWalking(input);
  }
}

class RateLimitedRouting implements RoutingProvider {
  readonly provider = "mock" as const;
  readonly calls: RouteRequest["mode"][] = [];

  route(input: RouteRequest): Promise<RouteResponse> {
    this.calls.push(input.mode);
    return Promise.reject(new RoutingRequestError("rate-limited"));
  }

  routeWalking(): Promise<WalkingRouteResponse> {
    return Promise.reject(new RoutingRequestError("rate-limited"));
  }
}

function setup(options: {
  trip?: Trip;
  places?: Place[];
  routing?: RoutingProvider;
  model?: LanguageModel;
  /** When set, maps place name → openNow for openingStatus sync. */
  openNowByName?: ReadonlyMap<string, boolean | null>;
}) {
  const trip = options.trip ?? buildTrip();
  const search = vi.fn<
    (query: PlaceSearchQuery) => Promise<PlacesSearchResult>
  >(() => Promise.resolve({ places: options.places ?? [], provider: "mock" }));
  const placesProvider: PlacesProvider = {
    provider: "mock",
    search,
  };
  const trips: TripsRepository = {
    create: vi.fn(),
    findById: vi.fn(() => Promise.resolve(trip)),
    listRecent: vi.fn(async () => [trip]),
    deleteById: vi.fn(async () => true),
    rememberDestination: vi.fn(async () => trip),
  };
  const geocoding: GeocodingProvider = {
    provider: "mock",
    geocode: vi.fn(async () => null),
  };
  const repository = new InMemoryItineraries();
  const routing = options.routing ?? new MockRoutingProvider();
  const openNowByName = options.openNowByName;
  const useCase = new GenerateItinerary(
    new GetTrip(trips, geocoding),
    new SearchPlaces(placesProvider, new PlaceCatalog()),
    routing,
    repository,
    options.model ?? new MockLanguageModel(),
    {
      provider: "mock",
      fetchHours: async (query) => {
        if (openNowByName === undefined) {
          return null;
        }
        const openNow = openNowByName.get(query.name);
        if (openNow === undefined) {
          return null;
        }
        return {
          weekdayText: ["lunes: 09:00–17:00"],
          openNow,
          sourceLabel: "test",
          sourceUrl: null,
          fetchedAt: "2026-01-01T00:00:00.000Z",
        };
      },
    },
  );

  return { useCase, search, repository, trip };
}

/** Language model whose proposal is decided by the test. */
function modelProposing(
  propose: (input: ProposeItineraryInput) => Promise<ItineraryProposal>,
): LanguageModel {
  return {
    provider: "gemini",
    generateReply: () => Promise.resolve(""),
    classifyIntent: () =>
      Promise.resolve({ intent: "unknown", placeNameHint: null }),
    explainPlace: () => Promise.resolve(""),
    proposeItinerary: propose,
  };
}

function proposalOf(
  stops: Array<{ place: Place | string; dayNumber: number }>,
): ItineraryProposal {
  return {
    planningSummary: "Plan propuesto por el modelo.",
    stops: stops.map((stop) => ({
      placeId: typeof stop.place === "string" ? stop.place : stop.place.id,
      dayNumber: stop.dayNumber,
      reason: "Elegido por el modelo.",
    })),
  };
}

function museums(count: number, spacingDegrees = 0.002): Place[] {
  return Array.from({ length: count }, (_, index) =>
    buildPlace(`node:${index + 1}`, {
      name: `Museum ${String(index + 1).padStart(2, "0")}`,
      latitude: testCenter.latitude,
      longitude: testCenter.longitude + index * spacingDegrees,
    }),
  );
}

const noInstructions = { additionalInstructions: "" };

describe("GenerateItinerary", () => {
  it("rejects trips without destination coordinates before searching", async () => {
    const { useCase, search, repository } = setup({
      trip: buildTrip({ destinationLat: null, destinationLon: null }),
      places: museums(3),
    });

    await expect(
      useCase.execute("6b9f1c0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f", noInstructions),
    ).rejects.toBeInstanceOf(ItineraryValidationFailedError);
    expect(search).not.toHaveBeenCalled();
    expect(repository.saved).toHaveLength(0);
  });

  it("rejects the plan when no candidate places are found", async () => {
    const { useCase, repository } = setup({ places: [] });

    await expect(
      useCase.execute("6b9f1c0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f", noInstructions),
    ).rejects.toBeInstanceOf(ItineraryValidationFailedError);
    expect(repository.saved).toHaveLength(0);
  });

  it("searches the categories derived from the interests", async () => {
    const { useCase, search } = setup({
      trip: buildTrip({ interests: ["museos", "templos"] }),
      places: museums(3),
    });

    await useCase.execute("id", noInstructions);

    expect(search).toHaveBeenCalledWith(
      expect.objectContaining({
        lat: testCenter.latitude,
        lon: testCenter.longitude,
        categories: ["museum", "temple"],
        radiusMeters: 10_000,
        limit: 40,
      }),
    );
  });

  it("falls back to default categories for unrecognised interests", async () => {
    const { useCase, search } = setup({
      trip: buildTrip({ interests: ["Sengoku history"] }),
      places: museums(3),
    });

    await useCase.execute("id", noInstructions);

    expect(search).toHaveBeenCalledWith(
      expect.objectContaining({
        categories: ["museum", "park", "temple", "restaurant", "viewpoint"],
      }),
    );
  });

  it("builds a valid multi-day itinerary with multi-mode estimates", async () => {
    const { useCase, repository } = setup({
      trip: buildTrip({ durationDays: 2, pace: "balanced" }),
      places: museums(10),
    });

    const result = await useCase.execute("id", noInstructions);

    expect(itinerarySchema.safeParse(result).success).toBe(true);
    expect(result.days).toHaveLength(2);
    const stops = result.days.flatMap((day) => day.stops);
    expect(stops).toHaveLength(8);
    expect(new Set(stops.map((stop) => stop.placeId)).size).toBe(8);

    for (const day of result.days) {
      expect(day.stops).toHaveLength(4);
      expect(day.stops.map((stop) => stop.position)).toEqual([1, 2, 3, 4]);
      expect(day.segments).toHaveLength(3);
      day.segments.forEach((segment, index) => {
        expect(segment.fromStopId).toBe(day.stops[index]?.id);
        expect(segment.toStopId).toBe(day.stops[index + 1]?.id);
        expect(segment.provider).toBe("mock");
        expect(segment.isEstimate).toBe(true);
        expect(segment.geometry?.coordinates.length).toBeGreaterThanOrEqual(2);
        expect(
          segment.geometries.walking?.coordinates.length,
        ).toBeGreaterThanOrEqual(2);
        expect(
          segment.geometries.cycling?.coordinates.length,
        ).toBeGreaterThanOrEqual(2);
        expect(
          segment.geometries.driving?.coordinates.length,
        ).toBeGreaterThanOrEqual(2);
        expect(
          segment.geometries.transit?.coordinates.length,
        ).toBeGreaterThanOrEqual(2);
        expect(segment.estimates.walking.available).toBe(true);
        expect(segment.estimates.cycling.available).toBe(true);
        expect(segment.estimates.driving.available).toBe(true);
        expect(segment.estimates.transit.available).toBe(true);
        expect(segment.transitSummary).toEqual(expect.any(String));
        expect(segment.estimates.driving.durationSeconds ?? 0).toBeLessThan(
          segment.estimates.walking.durationSeconds ?? 0,
        );
      });
    }
    expect(
      result.warnings.some((warning) => /opening\s+hours/i.test(warning)),
    ).toBe(false);
    expect(
      result.days
        .flatMap((d) => d.stops)
        .every((s) => s.openingStatus === "unknown"),
    ).toBe(true);
    expect(repository.saved[0]?.places).toHaveLength(8);
  });

  it("syncs openingStatus from provider openNow when generating", async () => {
    const places = museums(2);
    const first = places[0];
    const second = places[1];
    if (first === undefined || second === undefined) {
      throw new Error("expected two museums");
    }
    const { useCase } = setup({
      trip: buildTrip({ durationDays: 1 }),
      places,
      openNowByName: new Map([
        [first.name, true],
        [second.name, false],
      ]),
    });

    const result = await useCase.execute("id", noInstructions);
    const statuses = result.days.flatMap((day) =>
      day.stops.map((stop) => [stop.place.name, stop.openingStatus] as const),
    );
    expect(statuses).toContainEqual([first.name, "reported_open"]);
    expect(statuses).toContainEqual([second.name, "reported_closed"]);
  });

  it("stops further routing after a rate limit and warns", async () => {
    const routing = new RateLimitedRouting();
    const { useCase, repository } = setup({
      trip: buildTrip({ durationDays: 1 }),
      places: museums(3),
      routing,
    });

    const result = await useCase.execute("id", noInstructions);

    expect(routing.calls).toEqual(["walking"]);
    expect(result.warnings).toContain(
      "Routing quota or rate limit reached; later segments have no route estimates. Try again later or raise the Routes API quota.",
    );
    expect(
      repository.saved[0]?.days
        .flatMap((day) => day.segments)
        .every((segment) => segment.geometry === null),
    ).toBe(true);
  });

  it("requests geometry for every travel mode", async () => {
    const routing = new MockRoutingProvider();
    const route = vi.spyOn(routing, "route");
    const { useCase } = setup({
      trip: buildTrip({ durationDays: 1 }),
      places: museums(2),
      routing,
    });

    await useCase.execute("id", noInstructions);

    const calls = route.mock.calls.map(([input]) => input);
    expect(calls.map((call) => call.mode).sort()).toEqual([
      "cycling",
      "driving",
      "transit",
      "walking",
    ]);
    for (const call of calls) {
      expect(call.includeGeometry).toBe(true);
    }
  });

  it("marks a failing mode as unavailable and warns without aborting", async () => {
    const { useCase } = setup({
      trip: buildTrip({ durationDays: 1 }),
      places: museums(3),
      routing: new ModeFailingRouting("cycling"),
    });

    const result = await useCase.execute("id", noInstructions);

    const segments = result.days.flatMap((day) => day.segments);
    expect(segments).toHaveLength(2);
    for (const segment of segments) {
      expect(segment.estimates.cycling).toEqual({
        distanceMeters: null,
        durationSeconds: null,
        available: false,
      });
      expect(segment.estimates.walking.available).toBe(true);
      expect(segment.geometry).not.toBeNull();
      expect(segment.geometries.walking).not.toBeNull();
      expect(segment.geometries.cycling).toBeNull();
    }
    expect(result.warnings).toContain(
      "cycling estimates were unavailable for 2 segment(s).",
    );
  });

  it("marks transit as unavailable without a summary when it fails", async () => {
    const { useCase } = setup({
      trip: buildTrip({ durationDays: 1 }),
      places: museums(3),
      routing: new ModeFailingRouting("transit"),
    });

    const result = await useCase.execute("id", noInstructions);

    const segments = result.days.flatMap((day) => day.segments);
    expect(segments).toHaveLength(2);
    for (const segment of segments) {
      expect(segment.estimates.transit.available).toBe(false);
      expect(segment.transitSummary).toBeNull();
      expect(segment.estimates.walking.available).toBe(true);
    }
    expect(result.warnings).toContain(
      "transit estimates were unavailable for 2 segment(s).",
    );
  });

  it("keeps segments without geometry when walking fails", async () => {
    const { useCase } = setup({
      trip: buildTrip({ durationDays: 1 }),
      places: museums(2),
      routing: new ModeFailingRouting("walking"),
    });

    const result = await useCase.execute("id", noInstructions);

    const segment = result.days[0]?.segments[0];
    expect(segment?.geometry).toBeNull();
    expect(segment?.geometries.walking).toBeNull();
    expect(segment?.geometries.driving).not.toBeNull();
    expect(segment?.estimates.walking.available).toBe(false);
    expect(segment?.estimates.driving.available).toBe(true);
  });

  it("creates a new revision on every generation", async () => {
    const { useCase, repository } = setup({ places: museums(4) });

    const first = await useCase.execute("id", noInstructions);
    const second = await useCase.execute("id", noInstructions);

    expect(repository.saved).toHaveLength(2);
    expect(first.revisionNumber).toBe(1);
    expect(second.revisionNumber).toBe(2);
    expect(second.days[0]?.id).not.toBe(first.days[0]?.id);
  });

  it("leaves days empty and warns when there are fewer places than days", async () => {
    const { useCase } = setup({
      trip: buildTrip({ durationDays: 3 }),
      places: museums(2),
    });

    const result = await useCase.execute("id", noInstructions);

    expect(result.days).toHaveLength(3);
    expect(result.days.map((day) => day.stops.length)).toEqual([1, 1, 0]);
    expect(
      result.warnings.some((warning) =>
        warning.startsWith("Day 3 has no stops"),
      ),
    ).toBe(true);
  });

  it("never exceeds the stops-per-pace target per day", async () => {
    const { useCase } = setup({
      trip: buildTrip({ durationDays: 1, pace: "relaxed" }),
      places: museums(20),
    });

    const result = await useCase.execute("id", noInstructions);

    expect(result.days[0]?.stops).toHaveLength(3);
  });

  it("shortens a day that cannot fit the ~8h budget", async () => {
    const { useCase } = setup({
      trip: buildTrip({ durationDays: 1, pace: "intensive" }),
      places: museums(6, 0.05),
    });

    const result = await useCase.execute("id", noInstructions);

    const day = result.days[0];
    expect(day?.stops.length).toBeGreaterThanOrEqual(1);
    expect(day?.stops.length).toBeLessThan(6);
    expect(
      result.warnings.some((warning) => /Day 1 was shortened/.test(warning)),
    ).toBe(true);
  });

  describe("language-model stop selection", () => {
    const unknownId = "99999999-9999-4999-8999-999999999999";

    it("uses the proposed stops, summary and reasons, ordered by proximity", async () => {
      const places = museums(6);
      const [a, b, c, d] = [places[0], places[1], places[2], places[5]];
      if (!a || !b || !c || !d) {
        throw new Error("fixture");
      }
      let received: ProposeItineraryInput | null = null;
      const model = modelProposing((input) => {
        received = input;
        // Day 1 listed far-to-near on purpose; backend must reorder.
        return Promise.resolve(
          proposalOf([
            { place: d, dayNumber: 1 },
            { place: a, dayNumber: 1 },
            { place: b, dayNumber: 1 },
            { place: c, dayNumber: 2 },
          ]),
        );
      });
      const { useCase, repository } = setup({
        trip: buildTrip({ durationDays: 2, pace: "balanced" }),
        places,
        model,
      });

      const result = await useCase.execute("id", noInstructions);

      expect(result.planningSummary).toBe("Plan propuesto por el modelo.");
      expect(result.days[0]?.stops.map((stop) => stop.placeId)).toEqual([
        a.id,
        b.id,
        d.id,
      ]);
      expect(result.days[1]?.stops.map((stop) => stop.placeId)).toEqual([c.id]);
      expect(
        result.days.flatMap((day) => day.stops).map((stop) => stop.reason),
      ).toEqual(Array(4).fill("Elegido por el modelo."));
      expect(result.warnings).not.toContain(
        "Assistant proposal was incomplete; used ranked candidates.",
      );
      expect(repository.saved[0]?.places).toHaveLength(4);

      const input = received as ProposeItineraryInput | null;
      expect(input?.maxStopsPerDay).toBe(4);
      expect(input?.durationDays).toBe(2);
      expect(input?.candidates.map((candidate) => candidate.id).sort()).toEqual(
        places.map((place) => place.id).sort(),
      );
    });

    it("drops unknown, repeated and surplus stops and warns", async () => {
      const places = museums(6);
      const [a, b] = [places[0], places[1]];
      if (!a || !b) {
        throw new Error("fixture");
      }
      const model = modelProposing(() =>
        Promise.resolve(
          proposalOf([
            { place: unknownId, dayNumber: 1 },
            { place: a, dayNumber: 1 },
            { place: a, dayNumber: 2 },
            { place: b, dayNumber: 2 },
            { place: places[2] ?? a, dayNumber: 3 },
          ]),
        ),
      );
      const { useCase } = setup({
        trip: buildTrip({ durationDays: 2 }),
        places,
        model,
      });

      const result = await useCase.execute("id", noInstructions);

      const stopIds = result.days.flatMap((day) =>
        day.stops.map((s) => s.placeId),
      );
      expect(stopIds).toEqual([a.id, b.id]);
      expect(stopIds).not.toContain(unknownId);
      expect(result.planningSummary).toBe("Plan propuesto por el modelo.");
      expect(
        result.warnings.some((warning) => /3 proposed stop\(s\)/.test(warning)),
      ).toBe(true);
    });

    it("never exceeds the per-day limit sent to the model", async () => {
      const places = museums(8);
      const model = modelProposing(() =>
        Promise.resolve(
          proposalOf(places.map((place) => ({ place, dayNumber: 1 }))),
        ),
      );
      const { useCase } = setup({
        trip: buildTrip({ durationDays: 1, pace: "relaxed" }),
        places,
        model,
      });

      const result = await useCase.execute("id", noInstructions);

      expect(result.days[0]?.stops).toHaveLength(3);
    });

    it("falls back to ranked candidates when no proposed id is valid", async () => {
      const places = museums(10);
      const model = modelProposing(() =>
        Promise.resolve(proposalOf([{ place: unknownId, dayNumber: 1 }])),
      );
      const { useCase } = setup({
        trip: buildTrip({ durationDays: 2, pace: "balanced" }),
        places,
        model,
      });

      const result = await useCase.execute("id", noInstructions);

      expect(result.warnings).toContain(
        "Assistant proposal was incomplete; used ranked candidates.",
      );
      expect(result.planningSummary).not.toBe("Plan propuesto por el modelo.");
      const known = new Set(places.map((place) => place.id));
      const stops = result.days.flatMap((day) => day.stops);
      expect(stops).toHaveLength(8);
      expect(stops.every((stop) => known.has(stop.placeId))).toBe(true);
    });

    it("falls back to ranked candidates when the model throws", async () => {
      const places = museums(10);
      const model = modelProposing(() =>
        Promise.reject(new GeminiRequestError("unavailable")),
      );
      const { useCase, repository } = setup({
        trip: buildTrip({ durationDays: 2, pace: "balanced" }),
        places,
        model,
      });

      const result = await useCase.execute("id", noInstructions);

      expect(result.warnings).toContain(
        "Assistant proposal was incomplete; used ranked candidates.",
      );
      expect(result.days.flatMap((day) => day.stops)).toHaveLength(8);
      expect(result.planningSummary).toMatch(/stop\(s\) over 2 day\(s\)/);
      expect(repository.saved).toHaveLength(1);
    });
  });

  it("only uses places returned by the provider", async () => {
    const places = museums(5);
    const { useCase } = setup({ places });

    const result = await useCase.execute("id", noInstructions);

    const known = new Set(places.map((place) => place.id));
    for (const stop of result.days.flatMap((day) => day.stops)) {
      expect(known.has(stop.placeId)).toBe(true);
      expect(stop.place.id).toBe(stop.placeId);
    }
  });
});
