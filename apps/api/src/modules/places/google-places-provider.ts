import type {
  Place,
  PlaceCategory,
  PlaceSearchQuery,
} from "@intellitravel/contracts";
import { TtlMemoryCache } from "../../infrastructure/cache/ttl-memory-cache.js";
import { stablePlaceId } from "./place-id.js";
import {
  PlacesRequestError,
  type PlacesProvider,
  type PlacesSearchResult,
} from "./places-provider.js";

const nearbyUrl = "https://places.googleapis.com/v1/places:searchNearby";
const fieldMask =
  "places.id,places.displayName,places.formattedAddress,places.location,places.types,places.websiteUri";
const googleAttribution = "Datos de Google Maps Platform.";
const maxNearbyResults = 20;
const placesCacheTtlMs = 6 * 60 * 60 * 1000;

const googleTypesByCategory: Record<PlaceCategory, readonly string[]> = {
  museum: ["museum"],
  restaurant: ["restaurant"],
  nightlife: ["bar", "night_club"],
  park: ["park"],
  temple: ["church", "hindu_temple", "mosque", "synagogue"],
  viewpoint: ["tourist_attraction"],
  other: [],
};

/**
 * Places API (New) Nearby Search. One request per search, field mask limited
 * to the current place contract. The API key is a header and is never logged.
 */
export class GooglePlacesProvider implements PlacesProvider {
  readonly provider = "google" as const;
  private readonly cache = new TtlMemoryCache<Place[]>({
    ttlMs: placesCacheTtlMs,
    maxEntries: 200,
  });
  private gate: Promise<void> = Promise.resolve();
  private lastRequestAt = 0;

  constructor(
    private readonly settings: { apiKey: string },
    private readonly fetchImpl: typeof fetch,
  ) {}

  async search(query: PlaceSearchQuery): Promise<PlacesSearchResult> {
    const includedTypes = typesForCategories(query.categories);
    if (includedTypes.length === 0) {
      return { places: [], provider: "google" };
    }

    const cacheKey = [
      query.lat.toFixed(4),
      query.lon.toFixed(4),
      query.radiusMeters,
      includedTypes.slice().sort().join(","),
      query.limit,
    ].join("|");
    const cached = this.cache.peek(cacheKey);
    if (cached.hit) {
      return { places: cached.value, provider: "google" };
    }

    const places = await this.searchNearby(query, includedTypes);
    this.cache.set(cacheKey, places);
    return { places, provider: "google" };
  }

  private async searchNearby(
    query: PlaceSearchQuery,
    includedTypes: readonly string[],
  ): Promise<Place[]> {
    await this.waitForSlot();
    let response: Response;
    try {
      response = await this.fetchImpl(nearbyUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "X-Goog-Api-Key": this.settings.apiKey,
          "X-Goog-FieldMask": fieldMask,
        },
        body: JSON.stringify({
          includedTypes,
          maxResultCount: Math.min(query.limit, maxNearbyResults),
          languageCode: "es",
          // Prefer well-known places over the nearest pin to the geocode.
          rankPreference: "POPULARITY",
          locationRestriction: {
            circle: {
              center: { latitude: query.lat, longitude: query.lon },
              radius: query.radiusMeters,
            },
          },
        }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new PlacesRequestError("unavailable");
    }

    if (response.status === 429) {
      throw new PlacesRequestError("rate-limited");
    }
    if (!response.ok) {
      throw new PlacesRequestError("unavailable");
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new PlacesRequestError("malformed");
    }

    return readGooglePlaces(body).slice(0, query.limit);
  }

  private waitForSlot(): Promise<void> {
    const run = this.gate.then(async () => {
      const waitMs = Math.max(0, 1000 - (Date.now() - this.lastRequestAt));
      if (waitMs > 0) {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, waitMs);
        });
      }
      this.lastRequestAt = Date.now();
    });
    this.gate = run.catch(() => undefined);
    return run;
  }
}

export function typesForCategories(
  categories: readonly PlaceCategory[],
): string[] {
  const types: string[] = [];
  const seen = new Set<string>();
  for (const category of categories) {
    for (const type of googleTypesByCategory[category]) {
      if (!seen.has(type)) {
        seen.add(type);
        types.push(type);
      }
    }
  }
  return types;
}

export function readGooglePlaces(body: unknown): Place[] {
  if (typeof body !== "object" || body === null) {
    throw new PlacesRequestError("malformed");
  }

  const places = (body as { places?: unknown }).places;
  if (places === undefined) {
    return [];
  }
  if (!Array.isArray(places)) {
    throw new PlacesRequestError("malformed");
  }

  const fetchedAt = new Date().toISOString();
  const normalized: Place[] = [];
  for (const entry of places) {
    const place = readPlace(entry, fetchedAt);
    if (place) {
      normalized.push(place);
    }
  }
  return normalized;
}

function readPlace(entry: unknown, fetchedAt: string): Place | null {
  if (typeof entry !== "object" || entry === null) {
    return null;
  }

  const record = entry as {
    id?: unknown;
    displayName?: { text?: unknown };
    formattedAddress?: unknown;
    location?: { latitude?: unknown; longitude?: unknown };
    types?: unknown;
    websiteUri?: unknown;
  };
  const providerPlaceId = typeof record.id === "string" ? record.id.trim() : "";
  const name =
    typeof record.displayName?.text === "string"
      ? record.displayName.text.trim()
      : "";
  const latitude = Number(record.location?.latitude);
  const longitude = Number(record.location?.longitude);
  const types = Array.isArray(record.types)
    ? record.types.filter((type): type is string => typeof type === "string")
    : [];
  if (
    providerPlaceId.length === 0 ||
    providerPlaceId.length > 255 ||
    name.length === 0 ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }

  const address =
    typeof record.formattedAddress === "string"
      ? record.formattedAddress.trim().slice(0, 300)
      : "";
  const websiteRaw =
    typeof record.websiteUri === "string" ? record.websiteUri.trim() : "";
  const website =
    websiteRaw.length > 0 && /^https?:\/\//i.test(websiteRaw)
      ? websiteRaw.slice(0, 500)
      : null;

  return {
    id: stablePlaceId("google", providerPlaceId),
    provider: "google",
    providerPlaceId,
    name: name.slice(0, 200),
    category: categoryFromGoogleTypes(types),
    tags: types.slice(0, 24).map((type) => type.slice(0, 80)),
    latitude,
    longitude,
    address: address.length > 0 ? address : null,
    website,
    wikipediaUrl: null,
    sourceUrl: googleMapsUrl(providerPlaceId),
    attribution: googleAttribution,
    lastFetchedAt: fetchedAt,
  };
}

export function categoryFromGoogleTypes(
  types: readonly string[],
): PlaceCategory {
  const set = new Set(types);
  if (set.has("museum")) {
    return "museum";
  }
  if (
    set.has("church") ||
    set.has("hindu_temple") ||
    set.has("mosque") ||
    set.has("synagogue")
  ) {
    return "temple";
  }
  if (set.has("park")) {
    return "park";
  }
  if (set.has("bar") || set.has("night_club")) {
    return "nightlife";
  }
  if (set.has("restaurant") || set.has("cafe")) {
    return "restaurant";
  }
  if (set.has("tourist_attraction")) {
    return "viewpoint";
  }
  return "other";
}

function googleMapsUrl(placeId: string): string {
  const url = new URL("https://www.google.com/maps/search/");
  url.searchParams.set("api", "1");
  url.searchParams.set("query_place_id", placeId);
  return url.toString();
}
