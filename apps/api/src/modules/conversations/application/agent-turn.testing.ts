import {
  type ConversationMessage,
  type Itinerary,
  type Place,
  type PlaceSearchQuery,
  type Trip,
} from "@intellitravel/contracts";
import { randomUUID } from "node:crypto";
import { vi } from "vitest";
import type { GeocodingProvider } from "../../geocoding/geocoding-provider.js";
import {
  MockLanguageModel,
  type LanguageModel,
} from "../../assistant/language-model.js";
import { CompareRouteOrder } from "../../itineraries/application/compare-route-order.js";
import { GetCurrentItinerary } from "../../itineraries/application/get-current-itinerary.js";
import { GetTripContext } from "../../itineraries/application/get-trip-context.js";
import type {
  ItinerariesRepository,
  NewItineraryRevision,
} from "../../itineraries/application/itineraries.repository.js";
import { ModifyItinerary } from "../../itineraries/application/modify-itinerary.js";
import { SearchAlternatives } from "../../itineraries/application/search-alternatives.js";
import {
  buildPlace,
  buildTrip,
} from "../../itineraries/itineraries.testing.js";
import { GetPlace } from "../../places/application/get-place.js";
import { GetPlaceDetails } from "../../places/application/get-place-details.js";
import { SearchPlaces } from "../../places/application/search-places.js";
import {
  MockOfficialSiteProvider,
  type OfficialSiteProvider,
} from "../../places/official-site-provider.js";
import { PlaceCatalog } from "../../places/place-catalog.js";
import { MockPlaceWebsiteProvider } from "../../places/place-website-provider.js";
import type {
  PlacesProvider,
  PlacesSearchResult,
} from "../../places/places-provider.js";
import {
  MockWikipediaProvider,
  type WikipediaProvider,
} from "../../places/wikipedia-provider.js";
import { MockWikidataProvider } from "../../places/wikidata-provider.js";
import { MockOpeningHoursProvider } from "../../places/opening-hours-provider.js";
import { MockRoutingProvider } from "../../routing/routing-provider.js";
import { GetTrip } from "../../trips/application/get-trip.js";
import type { TripsRepository } from "../../trips/application/trips.repository.js";
import type {
  ConversationRepository,
  NewConversationMessage,
} from "./conversation.repository.js";
import { HandleTripMessage } from "./handle-trip-message.js";

/**
 * Shared test harness for `HandleTripMessage`: in-memory repositories and
 * mock providers (no network, no keys). Used by the use-case spec and by the
 * 20-question regression suite so both exercise the same wiring.
 */

export class InMemoryConversation implements ConversationRepository {
  readonly messages: ConversationMessage[] = [];

  append(input: NewConversationMessage): Promise<ConversationMessage> {
    const message: ConversationMessage = {
      id: randomUUID(),
      tripId: input.tripId,
      role: input.role,
      content: input.content,
      metadata: input.metadata ?? {},
      createdAt: new Date(
        Date.UTC(2026, 0, 1, 0, 0, this.messages.length),
      ).toISOString(),
    };
    this.messages.push(message);
    return Promise.resolve(message);
  }

  listByTrip(tripId: string, limit = 50): Promise<ConversationMessage[]> {
    return Promise.resolve(
      this.messages
        .filter((message) => message.tripId === tripId)
        .slice(-limit),
    );
  }

  findByIdForTrip(
    tripId: string,
    messageId: string,
  ): Promise<ConversationMessage | null> {
    return Promise.resolve(
      this.messages.find(
        (message) => message.tripId === tripId && message.id === messageId,
      ) ?? null,
    );
  }

  updateMetadata(
    tripId: string,
    messageId: string,
    metadata: ConversationMessage["metadata"],
  ): Promise<ConversationMessage | null> {
    const index = this.messages.findIndex(
      (message) => message.tripId === tripId && message.id === messageId,
    );
    if (index < 0) {
      return Promise.resolve(null);
    }
    const current = this.messages[index]!;
    const updated: ConversationMessage = { ...current, metadata };
    this.messages[index] = updated;
    return Promise.resolve(updated);
  }

  summarizeFeedback(tripId: string): Promise<{
    useful: number;
    notUseful: number;
    rated: number;
  }> {
    let useful = 0;
    let notUseful = 0;
    for (const message of this.messages) {
      if (message.tripId !== tripId || message.role !== "assistant") {
        continue;
      }
      if (message.metadata.feedback === "useful") {
        useful += 1;
      } else if (message.metadata.feedback === "not_useful") {
        notUseful += 1;
      }
    }
    return Promise.resolve({
      useful,
      notUseful,
      rated: useful + notUseful,
    });
  }
}

export const kiyomizu = buildPlace("node:1002", {
  name: "Kiyomizu-dera",
  category: "temple",
  tags: ["amenity=place_of_worship", "religion=buddhist"],
  address: "Kyoto, Japan",
  sourceUrl: "https://www.openstreetmap.org/node/1002",
  wikipediaUrl: "https://es.wikipedia.org/wiki/Kiyomizu-dera",
  attribution: "Datos © OpenStreetMap contributors, ODbL.",
});
export const museum = buildPlace("node:1001", {
  name: "Kyoto National Museum",
});

export function itineraryWith(
  places: Place[],
  tripId: string,
  withSegments = false,
): Itinerary {
  const itinerary = baseItinerary(places, tripId);
  const day = itinerary.days[0];
  const [first, second] = day?.stops ?? [];
  if (withSegments && day && first && second) {
    day.segments = [
      {
        id: randomUUID(),
        fromStopId: first.id,
        toStopId: second.id,
        estimates: {
          walking: {
            distanceMeters: 900,
            durationSeconds: 720,
            available: true,
          },
          cycling: {
            distanceMeters: null,
            durationSeconds: null,
            available: false,
          },
          driving: {
            distanceMeters: null,
            durationSeconds: null,
            available: false,
          },
          transit: {
            distanceMeters: null,
            durationSeconds: null,
            available: false,
          },
        },
        transitSummary: null,
        geometries: {
          walking: null,
          cycling: null,
          driving: null,
          transit: null,
        },
        geometry: null,
        provider: "mock",
        calculatedAt: "2026-01-01T00:00:00.000Z",
        isEstimate: true,
      },
    ];
  }
  return itinerary;
}

function baseItinerary(places: Place[], tripId: string): Itinerary {
  return {
    id: randomUUID(),
    tripId,
    status: "ready",
    revisionNumber: 2,
    planningSummary: "Plan",
    createdBy: "assistant",
    days: [
      {
        id: randomUUID(),
        dayNumber: 1,
        title: "Día 1",
        notes: "",
        stops: places.map((place, index) => ({
          id: randomUUID(),
          placeId: place.id,
          position: index + 1,
          estimatedVisitMinutes: 60,
          reason: "Motivo",
          openingStatus: "unknown" as const,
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
        })),
        segments: [],
      },
    ],
    warnings: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

export interface SetupOptions {
  trip?: Trip | null;
  itineraryPlaces?: Place[] | null;
  itinerarySegments?: boolean;
  /** Full itinerary fixture (wins over itineraryPlaces); receives the trip id. */
  itinerary?: (tripId: string) => Itinerary | null;
  catalog?: Place[];
  /**
   * Places the provider returns: a fixed list, an error, or a function of the
   * query (so a fixture can filter by category like a real provider).
   */
  searchResult?: Place[] | Error | ((query: PlaceSearchQuery) => Place[]);
  model?: LanguageModel;
  wikipedia?: WikipediaProvider;
  officialSites?: OfficialSiteProvider;
}

export function setup(options: SetupOptions = {}) {
  const trip = options.trip === undefined ? buildTrip() : options.trip;
  const trips: TripsRepository = {
    create: vi.fn(),
    findById: vi.fn(() => Promise.resolve(trip)),
    listRecent: vi.fn(async () => (trip ? [trip] : [])),
    deleteById: vi.fn(async () => trip !== null),
    rememberDestination: vi.fn(async () => trip),
  };
  const geocoding: GeocodingProvider = {
    provider: "mock",
    geocode: vi.fn(async () => null),
  };
  const catalog = new PlaceCatalog();
  catalog.remember(options.catalog ?? []);
  const search = vi.fn<
    (query: PlaceSearchQuery) => Promise<PlacesSearchResult>
  >((query) => {
    const result = options.searchResult ?? [];
    if (result instanceof Error) {
      return Promise.reject(result);
    }
    return Promise.resolve({
      places: typeof result === "function" ? result(query) : result,
      provider: "mock",
    });
  });
  const placesProvider: PlacesProvider = { provider: "mock", search };
  const getTrip = new GetTrip(trips, geocoding);
  const itineraries = options.itineraryPlaces;
  const buildItinerary = (tripId: string): Itinerary | null =>
    options.itinerary
      ? options.itinerary(tripId)
      : itineraries
        ? itineraryWith(itineraries, tripId, options.itinerarySegments)
        : null;
  const itinerariesRepository: ItinerariesRepository = {
    saveRevision: vi.fn((input: NewItineraryRevision) =>
      Promise.resolve({
        id: "0d7f5f0e-7a52-4d6e-9d84-5f2b9a3c1e11",
        tripId: input.tripId,
        status: "ready" as const,
        revisionNumber: 3,
        planningSummary: input.planningSummary,
        createdBy: input.createdBy,
        days: input.days,
        warnings: input.warnings,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      }),
    ),
    findCurrentByTripId: (tripId: string) =>
      Promise.resolve(buildItinerary(tripId)),
  };
  const currentItinerary = new GetCurrentItinerary(
    getTrip,
    itinerariesRepository,
    catalog,
  );
  const conversation = new InMemoryConversation();
  const getPlace = new GetPlace(catalog);
  const useCase = new HandleTripMessage(
    getTrip,
    getPlace,
    new SearchPlaces(placesProvider, catalog),
    currentItinerary,
    conversation,
    options.model ?? new MockLanguageModel(),
    new GetPlaceDetails(
      getPlace,
      options.wikipedia ?? new MockWikipediaProvider(),
      new MockWikidataProvider(),
      new MockOpeningHoursProvider(),
      options.officialSites ?? new MockOfficialSiteProvider(),
      new MockPlaceWebsiteProvider(),
    ),
    new ModifyItinerary(
      new SearchPlaces(placesProvider, catalog),
      new MockRoutingProvider(),
      itinerariesRepository,
    ),
    new GetTripContext(getTrip, currentItinerary),
    new CompareRouteOrder(new MockRoutingProvider()),
    new SearchAlternatives(new SearchPlaces(placesProvider, catalog)),
    options.wikipedia ?? new MockWikipediaProvider(),
    null,
    // Regression/demo fixtures still use the curated Kyoto pack (TOPIC_PACK=fixture).
    "fixture",
  );

  return {
    useCase,
    conversation,
    search,
    itinerariesRepository,
    trip: trip ?? buildTrip(),
  };
}
