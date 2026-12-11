import {
  itinerarySchema,
  type Itinerary,
  type Place,
} from "@intellitravel/contracts";
import { describe, expect, it } from "vitest";
import { CompareRouteOrder } from "../../../itineraries/application/compare-route-order.js";
import type {
  ItinerariesRepository,
  NewItineraryRevision,
} from "../../../itineraries/application/itineraries.repository.js";
import { ModifyItinerary } from "../../../itineraries/application/modify-itinerary.js";
import { SearchAlternatives } from "../../../itineraries/application/search-alternatives.js";
import {
  buildItineraryFixture,
  buildPlace,
  buildTrip,
} from "../../../itineraries/itineraries.testing.js";
import { SearchPlaces } from "../../../places/application/search-places.js";
import { PlaceCatalog } from "../../../places/place-catalog.js";
import { MockRoutingProvider } from "../../../routing/routing-provider.js";
import {
  AgentToolRegistry,
  type AgentToolContext,
  type AgentTurnEffects,
} from "./agent-tool.js";
import {
  createItineraryTools,
  itineraryToolNames,
  type ItineraryToolDependencies,
} from "./itinerary-tools.js";
import { PendingProposalStore } from "./pending-proposals.js";

const a = buildPlace("a", { name: "Parada A", latitude: 35 });
const b = buildPlace("b", { name: "Parada B", latitude: 35.01 });
const c = buildPlace("c", { name: "Parada C", latitude: 35.02 });
const candidate = buildPlace("cand", {
  name: "Museo cubierto",
  category: "museum",
  latitude: 35.005,
});

function setup() {
  const trip = buildTrip();
  const state: { itinerary: Itinerary | null } = {
    itinerary: buildItineraryFixture({
      tripId: trip.id,
      revisionNumber: 2,
      days: [{ dayNumber: 1, places: [a, b, c], walkingSeconds: [600, null] }],
    }),
  };
  const saved: NewItineraryRevision[] = [];
  const repository: ItinerariesRepository = {
    saveRevision: (input) => {
      saved.push(input);
      return Promise.resolve(
        itinerarySchema.parse({
          id: "0d7f5f0e-7a52-4d6e-9d84-5f2b9a3c1e11",
          tripId: input.tripId,
          status: "ready",
          revisionNumber: 3,
          planningSummary: input.planningSummary,
          createdBy: input.createdBy,
          days: input.days,
          warnings: input.warnings,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        }),
      );
    },
    findCurrentByTripId: () => Promise.resolve(state.itinerary),
  };
  const catalog = new PlaceCatalog();
  catalog.remember([candidate]);
  const searchPlaces = new SearchPlaces(
    {
      provider: "mock",
      search: () => Promise.resolve({ places: [candidate], provider: "mock" }),
    },
    catalog,
  );
  const places = new Map<string, Place>([[candidate.id, candidate]]);
  const pendingProposals = new PendingProposalStore();
  const deps: ItineraryToolDependencies = {
    getCurrentItinerary: {
      execute: () => {
        if (state.itinerary === null) {
          return Promise.reject(new Error("unreachable in these tests"));
        }
        return Promise.resolve(state.itinerary);
      },
    } as unknown as ItineraryToolDependencies["getCurrentItinerary"],
    modifyItinerary: new ModifyItinerary(
      searchPlaces,
      new MockRoutingProvider(),
      repository,
    ),
    compareRouteOrder: new CompareRouteOrder(new MockRoutingProvider()),
    searchAlternatives: new SearchAlternatives(searchPlaces),
    getPlace: {
      execute: (id: string) => {
        const place = places.get(id);
        if (!place) {
          throw new Error("not in catalog");
        }
        return place;
      },
    } as unknown as ItineraryToolDependencies["getPlace"],
    pendingProposals,
  };
  const registry = new AgentToolRegistry(createItineraryTools(deps));
  const effects: AgentTurnEffects = { itineraryUpdated: false };
  const context = (
    overrides: Partial<AgentToolContext> = {},
  ): AgentToolContext => ({
    trip,
    question: "hola",
    knownPlaceIds: new Set(),
    itineraryStopIds: new Set(),
    itineraryStopNames: new Set(),
    effects,
    ...overrides,
  });
  return { registry, context, saved, state, pendingProposals, effects, trip };
}

const proposeInput = (placeId: string) => ({
  changes: [
    { action: "replace", dayNumber: 1, position: 3, withPlaceId: placeId },
  ],
});

describe("read tools", () => {
  it("calculate_day_schedule gives the end time from stored and estimated legs and says what is unverified", async () => {
    const { registry, context } = setup();

    const result = await registry.run(
      itineraryToolNames.calculateDaySchedule,
      { startTime: "09:00" },
      context(),
    );

    expect(result).toMatchObject({ ok: true });
    if (!result.ok) {
      return;
    }
    expect(result.output).toMatchObject({
      hasItinerary: true,
      schedules: [
        {
          dayNumber: 1,
          startTime: "09:00",
          visitMinutes: 180,
          stops: [
            { position: 1, arrival: "09:00" },
            { position: 2, arrival: "10:10" },
            {},
          ],
        },
      ],
    });
    expect(result.summary).toContain("09:00");
    expect(result.summary).toContain("No verificado");
    expect(result.summary).toMatch(/horarios de apertura/i);
  });

  it("evaluate_itinerary reports minutes including travel and the gaps", async () => {
    const { registry, context } = setup();

    const result = await registry.run(
      itineraryToolNames.evaluateItinerary,
      {},
      context(),
    );

    expect(result).toMatchObject({ ok: true });
    if (!result.ok) {
      return;
    }
    expect(result.output).toMatchObject({
      hasItinerary: true,
      days: [
        { dayNumber: 1, visitMinutes: 180, routedLegs: 1, estimatedLegs: 1 },
      ],
    });
    expect(result.summary).toMatch(/min/);
    expect(result.summary).toContain("No verificado");
  });

  it("get_route compares both directions and rejects positions that do not exist", async () => {
    const { registry, context } = setup();

    const ok = await registry.run(
      itineraryToolNames.getRoute,
      { dayNumber: 1, positionA: 1, positionB: 2 },
      context(),
    );
    expect(ok).toMatchObject({
      ok: true,
      output: { compared: true, forward: { minutes: 10, source: "persisted" } },
    });

    const bad = await registry.run(
      itineraryToolNames.getRoute,
      { dayNumber: 1, positionA: 1, positionB: 8 },
      context(),
    );
    expect(bad).toMatchObject({
      ok: true,
      output: { compared: false },
      empty: true,
    });
  });

  it("answers without inventing data when there are no stops", async () => {
    const { registry, context, state, trip } = setup();
    state.itinerary = buildItineraryFixture({
      tripId: trip.id,
      days: [{ dayNumber: 1, places: [] }],
    });

    const result = await registry.run(
      itineraryToolNames.evaluateItinerary,
      {},
      context(),
    );

    expect(result).toMatchObject({
      ok: true,
      output: { hasItinerary: false, days: [] },
      empty: true,
    });
  });

  it.each([
    [itineraryToolNames.calculateDaySchedule, { startTime: "25:00" }],
    [itineraryToolNames.calculateDaySchedule, { startTime: "9h" }],
    [
      itineraryToolNames.calculateDaySchedule,
      { startTime: "09:00", tripId: "x" },
    ],
    [itineraryToolNames.getRoute, { dayNumber: 1, positionA: 0, positionB: 2 }],
    [itineraryToolNames.searchAlternatives, { categories: ["other"] }],
    [itineraryToolNames.searchAlternatives, { limit: 50 }],
  ])("rejects bad input for %s", async (tool, input) => {
    const { registry, context } = setup();

    await expect(registry.run(tool, input, context())).resolves.toMatchObject({
      ok: false,
      error: "invalid_input",
    });
  });
});

describe("propose_itinerary_changes", () => {
  it("proposes a known place, stores the proposal and saves nothing", async () => {
    const { registry, context, saved, pendingProposals, trip } = setup();

    const result = await registry.run(
      itineraryToolNames.proposeChanges,
      proposeInput(candidate.id),
      context({ knownPlaceIds: new Set([candidate.id]) }),
    );

    expect(result).toMatchObject({
      ok: true,
      output: { proposed: true, baseRevision: 2 },
    });
    expect(saved).toHaveLength(0);
    expect((await pendingProposals.get(trip.id))?.baseRevision).toBe(2);
    expect(result.ok && result.summary).toContain("todavía NO aplicada");
  });

  it("refuses a place id the model did not get from a tool in this turn", async () => {
    const { registry, context, saved, pendingProposals, trip } = setup();

    const result = await registry.run(
      itineraryToolNames.proposeChanges,
      proposeInput(candidate.id),
      context(),
    );

    expect(result).toMatchObject({ ok: true, output: { proposed: false } });
    expect(saved).toHaveLength(0);
    expect(await pendingProposals.get(trip.id)).toBeNull();
  });

  it("rejects the whole set when one change is invalid", async () => {
    const { registry, context, saved, pendingProposals, trip } = setup();

    const result = await registry.run(
      itineraryToolNames.proposeChanges,
      {
        changes: [
          { action: "remove", dayNumber: 1, position: 1 },
          { action: "remove", dayNumber: 1, position: 8 },
        ],
      },
      context(),
    );

    expect(result).toMatchObject({ ok: true, output: { proposed: false } });
    expect(saved).toHaveLength(0);
    expect(await pendingProposals.get(trip.id)).toBeNull();
  });

  it.each([
    [
      "more than four changes",
      {
        changes: Array.from({ length: 5 }, () => ({
          action: "remove",
          dayNumber: 1,
          position: 1,
        })),
      },
    ],
    ["no changes", { changes: [] }],
    [
      "a place name instead of an id",
      { changes: [{ action: "add", dayNumber: 1, placeId: "Sanjusangen-do" }] },
    ],
    [
      "a trip id",
      {
        tripId: "6b9f1c0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
        changes: [{ action: "remove", dayNumber: 1, position: 1 }],
      },
    ],
    ["an unknown action", { changes: [{ action: "delete_trip" }] }],
  ])("rejects %s", async (_label, input) => {
    const { registry, context } = setup();

    await expect(
      registry.run(itineraryToolNames.proposeChanges, input, context()),
    ).resolves.toMatchObject({ ok: false, error: "invalid_input" });
  });
});

describe("apply_itinerary_changes", () => {
  async function withProposal() {
    const fixture = setup();
    await fixture.registry.run(
      itineraryToolNames.proposeChanges,
      proposeInput(candidate.id),
      fixture.context({ knownPlaceIds: new Set([candidate.id]) }),
    );
    return fixture;
  }

  it("refuses without the traveler's confirmation, even with a pending proposal", async () => {
    const { registry, context, saved, pendingProposals, trip, effects } =
      await withProposal();

    const result = await registry.run(
      itineraryToolNames.applyChanges,
      { confirm: true },
      context(),
    );

    expect(result).toMatchObject({ ok: true, output: { applied: false } });
    expect(saved).toHaveLength(0);
    expect(effects.itineraryUpdated).toBe(false);
    expect(await pendingProposals.get(trip.id)).not.toBeNull();
  });

  it("applies the pending proposal as one revision once confirmed, and only once", async () => {
    const { registry, context, saved, pendingProposals, trip, effects } =
      await withProposal();

    const first = await registry.run(
      itineraryToolNames.applyChanges,
      { confirm: true },
      context({ writeAuthorized: true }),
    );
    const second = await registry.run(
      itineraryToolNames.applyChanges,
      { confirm: true },
      context({ writeAuthorized: true }),
    );

    expect(first).toMatchObject({
      ok: true,
      output: { applied: true, revisionNumber: 3 },
    });
    expect(saved).toHaveLength(1);
    expect(saved[0]?.days[0]?.stops.map((stop) => stop.place.name)).toEqual([
      "Parada A",
      "Parada B",
      "Museo cubierto",
    ]);
    expect(effects.itineraryUpdated).toBe(true);
    expect(await pendingProposals.get(trip.id)).toBeNull();
    expect(second).toMatchObject({ ok: true, output: { applied: false } });
    expect(saved).toHaveLength(1);
  });

  it("refuses when there is nothing pending", async () => {
    const { registry, context, saved } = setup();

    const result = await registry.run(
      itineraryToolNames.applyChanges,
      { confirm: true },
      context({ writeAuthorized: true }),
    );

    expect(result).toMatchObject({ ok: true, output: { applied: false } });
    expect(saved).toHaveLength(0);
  });

  it("refuses a proposal made obsolete by a newer revision", async () => {
    const { registry, context, saved, state, trip, pendingProposals } =
      await withProposal();
    state.itinerary = buildItineraryFixture({
      tripId: trip.id,
      revisionNumber: 3,
      days: [{ dayNumber: 1, places: [a, b, c] }],
    });

    const result = await registry.run(
      itineraryToolNames.applyChanges,
      { confirm: true },
      context({ writeAuthorized: true }),
    );

    expect(result).toMatchObject({ ok: true, output: { applied: false } });
    expect(result.ok && result.summary).toContain("ha cambiado");
    expect(saved).toHaveLength(0);
    expect(await pendingProposals.get(trip.id)).toBeNull();
  });

  it.each([
    ["confirm false", { confirm: false }],
    ["no arguments", {}],
    ["extra change data", { confirm: true, changes: [] }],
  ])("rejects %s", async (_label, input) => {
    const { registry, context, saved } = await withProposal();

    await expect(
      registry.run(
        itineraryToolNames.applyChanges,
        input,
        context({ writeAuthorized: true }),
      ),
    ).resolves.toMatchObject({ ok: false, error: "invalid_input" });
    expect(saved).toHaveLength(0);
  });
});

describe("search_alternatives", () => {
  it("lists indoor candidates by id and the outdoor stops that could be replaced", async () => {
    const park = buildPlace("park", {
      name: "Parque",
      category: "park",
      latitude: 35.03,
    });
    const { registry, context, state, trip } = setup();
    state.itinerary = buildItineraryFixture({
      tripId: trip.id,
      days: [{ dayNumber: 1, places: [a, park] }],
    });
    const known = new Set<string>();

    const result = await registry.run(
      itineraryToolNames.searchAlternatives,
      { indoor: true },
      context({ knownPlaceIds: known }),
    );

    expect(result).toMatchObject({
      ok: true,
      output: {
        candidates: [{ id: candidate.id, name: "Museo cubierto" }],
        replaceableStops: [{ dayNumber: 1, position: 2, name: "Parque" }],
      },
    });
    expect(known.has(candidate.id)).toBe(true);
    expect(result.ok && result.summary).toContain("No verificado");
  });
});
