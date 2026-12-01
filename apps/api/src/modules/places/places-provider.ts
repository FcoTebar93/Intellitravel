import type {
  Place,
  PlaceCategory,
  PlaceSearchQuery,
} from "@travelmind/contracts";
import { filtersForCategories, categoryFromTags } from "./category-filters.js";
import { mockPlaces } from "./fixtures.js";
import { osmSourceUrl, stablePlaceId } from "./place-id.js";

export type PlacesSearchResult = {
  places: Place[];
  provider: "mock" | "overpass";
};

export interface PlacesProvider {
  readonly provider: "mock" | "overpass";
  search(query: PlaceSearchQuery): Promise<PlacesSearchResult>;
}

export class PlacesRequestError extends Error {
  constructor(readonly reason: "rate-limited" | "unavailable" | "malformed") {
    super(`Places request failed: ${reason}`);
    this.name = "PlacesRequestError";
  }
}

export class MockPlacesProvider implements PlacesProvider {
  readonly provider = "mock" as const;

  search(query: PlaceSearchQuery): Promise<PlacesSearchResult> {
    const places = mockPlaces
      .filter((place) => query.categories.includes(place.category))
      .filter((place) =>
        withinRadius(
          query.lat,
          query.lon,
          place.latitude,
          place.longitude,
          query.radiusMeters,
        ),
      )
      .slice(0, query.limit);

    return Promise.resolve({ places, provider: "mock" });
  }
}

export class OverpassPlacesProvider implements PlacesProvider {
  readonly provider = "overpass" as const;
  private readonly cache = new Map<string, Place[]>();
  private gate: Promise<void> = Promise.resolve();
  private lastRequestAt = 0;

  constructor(
    private readonly settings: { userAgent: string },
    private readonly fetchImpl: typeof fetch,
  ) {}

  async search(query: PlaceSearchQuery): Promise<PlacesSearchResult> {
    const filters = filtersForCategories(query.categories);
    if (filters.length === 0) {
      return { places: [], provider: "overpass" };
    }

    const cacheKey = [
      query.lat.toFixed(4),
      query.lon.toFixed(4),
      query.radiusMeters,
      query.categories.slice().sort().join(","),
      query.limit,
    ].join("|");
    const cached = this.cache.get(cacheKey);
    if (cached) {
      return { places: cached, provider: "overpass" };
    }

    const places = await this.queryOverpass(query, filters);
    this.cache.set(cacheKey, places);
    return { places, provider: "overpass" };
  }

  private async queryOverpass(
    query: PlaceSearchQuery,
    filters: ReturnType<typeof filtersForCategories>,
  ): Promise<Place[]> {
    await this.waitForSlot();
    const ql = buildOverpassQuery(query, filters);
    let response: Response;
    try {
      response = await this.fetchImpl(
        "https://overpass-api.de/api/interpreter",
        {
          method: "POST",
          headers: {
            "content-type": "application/x-www-form-urlencoded;charset=UTF-8",
            "user-agent": this.settings.userAgent,
          },
          body: `data=${encodeURIComponent(ql)}`,
          signal: AbortSignal.timeout(25_000),
        },
      );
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

    return normalizeOverpassPlaces(body, query.categories, query.limit);
  }

  private waitForSlot(): Promise<void> {
    const run = this.gate.then(async () => {
      const waitMs = Math.max(0, 2000 - (Date.now() - this.lastRequestAt));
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

export function buildOverpassQuery(
  query: PlaceSearchQuery,
  filters: ReturnType<typeof filtersForCategories>,
): string {
  const clauses = filters
    .map(
      (filter) =>
        `  nwr["${filter.key}"="${filter.value}"](around:${query.radiusMeters},${query.lat},${query.lon});`,
    )
    .join("\n");
  return `[out:json][timeout:25];\n(\n${clauses}\n);\nout center;`;
}

export function normalizeOverpassPlaces(
  body: unknown,
  categories: PlaceCategory[],
  limit: number,
): Place[] {
  if (typeof body !== "object" || body === null || !("elements" in body)) {
    throw new PlacesRequestError("malformed");
  }

  const elements = (body as { elements: unknown }).elements;
  if (!Array.isArray(elements)) {
    throw new PlacesRequestError("malformed");
  }

  const now = new Date().toISOString();
  const places: Place[] = [];
  const seen = new Set<string>();

  for (const element of elements) {
    const place = readOverpassElement(element, categories, now);
    if (!place) {
      continue;
    }
    if (seen.has(place.providerPlaceId)) {
      continue;
    }
    seen.add(place.providerPlaceId);
    places.push(place);
    if (places.length >= limit) {
      break;
    }
  }

  return places;
}

function readOverpassElement(
  element: unknown,
  categories: PlaceCategory[],
  fetchedAt: string,
): Place | null {
  if (typeof element !== "object" || element === null) {
    return null;
  }

  const record = element as Record<string, unknown>;
  const type = record.type;
  const id = record.id;
  if (
    (type !== "node" && type !== "way" && type !== "relation") ||
    typeof id !== "number"
  ) {
    return null;
  }

  const tags =
    typeof record.tags === "object" && record.tags !== null
      ? (record.tags as Record<string, string>)
      : {};
  const name = typeof tags.name === "string" ? tags.name.trim() : "";
  if (name.length === 0) {
    return null;
  }

  const category = categoryFromTags(tags);
  if (!category || !categories.includes(category)) {
    return null;
  }

  const coords = readCoordinates(record);
  if (!coords) {
    return null;
  }

  const providerPlaceId = `${type}:${id}`;
  const website = optionalUrl(tags.website ?? tags["contact:website"]);
  const wikipediaUrl = wikipediaLink(tags.wikipedia);
  const tagList = Object.entries(tags)
    .slice(0, 24)
    .map(([key, value]) => `${key}=${value}`.slice(0, 80));

  return {
    id: stablePlaceId("osm", providerPlaceId),
    provider: "osm",
    providerPlaceId,
    name: name.slice(0, 200),
    category,
    tags: tagList,
    latitude: coords.lat,
    longitude: coords.lon,
    address: typeof tags["addr:full"] === "string" ? tags["addr:full"] : null,
    website,
    wikipediaUrl,
    sourceUrl: osmSourceUrl(providerPlaceId),
    attribution: "Datos © OpenStreetMap contributors, ODbL.",
    lastFetchedAt: fetchedAt,
  };
}

function readCoordinates(
  record: Record<string, unknown>,
): { lat: number; lon: number } | null {
  if (typeof record.lat === "number" && typeof record.lon === "number") {
    return { lat: record.lat, lon: record.lon };
  }

  if (
    typeof record.center === "object" &&
    record.center !== null &&
    typeof (record.center as { lat?: unknown }).lat === "number" &&
    typeof (record.center as { lon?: unknown }).lon === "number"
  ) {
    const center = record.center as { lat: number; lon: number };
    return { lat: center.lat, lon: center.lon };
  }

  return null;
}

function optionalUrl(value: string | undefined): string | null {
  if (!value) {
    return null;
  }
  try {
    return new URL(value).toString();
  } catch {
    return null;
  }
}

function wikipediaLink(value: string | undefined): string | null {
  if (!value) {
    return null;
  }
  const match = /^([a-z]{2,}):(.+)$/i.exec(value.trim());
  if (!match) {
    return null;
  }
  return `https://${match[1]!.toLowerCase()}.wikipedia.org/wiki/${encodeURIComponent(match[2]!.replaceAll(" ", "_"))}`;
}

function withinRadius(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
  radiusMeters: number,
): boolean {
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const earth = 6_371_000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const distance = 2 * earth * Math.asin(Math.sqrt(a));
  return distance <= radiusMeters;
}
