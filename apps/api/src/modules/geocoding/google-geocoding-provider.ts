import {
  GeocodingRequestError,
  type GeocodeHit,
  type GeocodingProvider,
} from "./geocoding-provider.js";

const geocodeUrl = "https://maps.googleapis.com/maps/api/geocode/json";
const textSearchUrl = "https://places.googleapis.com/v1/places:searchText";
const textSearchFieldMask =
  "places.displayName,places.formattedAddress,places.location";

/**
 * Google Geocoding API. The key is sent only as a query parameter, which is
 * how this endpoint authenticates, and it is never logged.
 */
export class GoogleGeocodingProvider implements GeocodingProvider {
  readonly provider = "google" as const;
  private readonly cache = new Map<string, GeocodeHit | null>();
  private gate: Promise<void> = Promise.resolve();
  private lastRequestAt = 0;
  /** Geocoding API rejected the key (billing). Later queries use Places text search. */
  private legacyDenied = false;

  constructor(
    private readonly settings: { apiKey: string },
    private readonly fetchImpl: typeof fetch,
  ) {}

  async geocode(query: string): Promise<GeocodeHit | null> {
    const normalized = query.trim().toLowerCase();
    if (normalized.length === 0) {
      return null;
    }
    if (this.cache.has(normalized)) {
      return this.cache.get(normalized) ?? null;
    }

    const hit = await this.search(query.trim());
    this.cache.set(normalized, hit);
    return hit;
  }

  private async search(query: string): Promise<GeocodeHit | null> {
    if (!this.legacyDenied) {
      const legacy = await this.searchLegacy(query);
      if (legacy.kind === "hit") {
        return legacy.hit;
      }
      this.legacyDenied = true;
    }

    return this.searchByPlaceText(query);
  }

  private async searchLegacy(
    query: string,
  ): Promise<{ kind: "hit"; hit: GeocodeHit | null } | { kind: "denied" }> {
    await this.waitForSlot();
    const url = new URL(geocodeUrl);
    url.searchParams.set("address", query);
    url.searchParams.set("language", "es");
    url.searchParams.set("key", this.settings.apiKey);

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: "GET",
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new GeocodingRequestError("unavailable");
    }

    if (response.status === 429) {
      throw new GeocodingRequestError("rate-limited");
    }
    if (response.status === 401 || response.status === 403) {
      return { kind: "denied" };
    }
    if (!response.ok) {
      throw new GeocodingRequestError("unavailable");
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new GeocodingRequestError("malformed");
    }

    if (
      typeof body === "object" &&
      body !== null &&
      (body as { status?: unknown }).status === "REQUEST_DENIED"
    ) {
      return { kind: "denied" };
    }

    return { kind: "hit", hit: readGoogleGeocode(body) };
  }

  private async searchByPlaceText(query: string): Promise<GeocodeHit | null> {
    await this.waitForSlot();
    let response: Response;
    try {
      response = await this.fetchImpl(textSearchUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "X-Goog-Api-Key": this.settings.apiKey,
          "X-Goog-FieldMask": textSearchFieldMask,
        },
        body: JSON.stringify({
          textQuery: query,
          languageCode: "es",
          maxResultCount: 1,
        }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new GeocodingRequestError("unavailable");
    }

    if (response.status === 429) {
      throw new GeocodingRequestError("rate-limited");
    }
    if (!response.ok) {
      throw new GeocodingRequestError("unavailable");
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new GeocodingRequestError("malformed");
    }

    return readGooglePlaceText(body);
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

export function readGoogleGeocode(body: unknown): GeocodeHit | null {
  if (typeof body !== "object" || body === null) {
    throw new GeocodingRequestError("malformed");
  }

  const record = body as { status?: unknown; results?: unknown };
  if (record.status === "ZERO_RESULTS") {
    return null;
  }
  if (record.status === "OVER_QUERY_LIMIT") {
    throw new GeocodingRequestError("rate-limited");
  }
  if (record.status === "REQUEST_DENIED" || record.status === "UNKNOWN_ERROR") {
    throw new GeocodingRequestError("unavailable");
  }
  if (record.status !== "OK" || !Array.isArray(record.results)) {
    throw new GeocodingRequestError("malformed");
  }
  if (record.results.length === 0) {
    return null;
  }

  const first = record.results[0];
  if (typeof first !== "object" || first === null) {
    throw new GeocodingRequestError("malformed");
  }
  const result = first as {
    formatted_address?: unknown;
    geometry?: { location?: { lat?: unknown; lng?: unknown } };
  };
  const name =
    typeof result.formatted_address === "string"
      ? result.formatted_address.trim()
      : "";
  const lat = Number(result.geometry?.location?.lat);
  const lon = Number(result.geometry?.location?.lng);
  if (
    name.length === 0 ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    throw new GeocodingRequestError("malformed");
  }

  return { name: name.slice(0, 300), lat, lon };
}

export function readGooglePlaceText(body: unknown): GeocodeHit | null {
  if (typeof body !== "object" || body === null) {
    throw new GeocodingRequestError("malformed");
  }

  const places = (body as { places?: unknown }).places;
  if (places === undefined) {
    return null;
  }
  if (!Array.isArray(places)) {
    throw new GeocodingRequestError("malformed");
  }
  if (places.length === 0) {
    return null;
  }

  const first = places[0];
  if (typeof first !== "object" || first === null) {
    throw new GeocodingRequestError("malformed");
  }

  const place = first as {
    displayName?: { text?: unknown };
    formattedAddress?: unknown;
    location?: { latitude?: unknown; longitude?: unknown };
  };
  const formatted =
    typeof place.formattedAddress === "string"
      ? place.formattedAddress.trim()
      : "";
  const display =
    typeof place.displayName?.text === "string"
      ? place.displayName.text.trim()
      : "";
  const name = formatted.length > 0 ? formatted : display;
  const lat = Number(place.location?.latitude);
  const lon = Number(place.location?.longitude);
  if (
    name.length === 0 ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    throw new GeocodingRequestError("malformed");
  }

  return { name: name.slice(0, 300), lat, lon };
}
