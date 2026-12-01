export type GeocodeHit = {
  name: string;
  lat: number;
  lon: number;
};

export interface GeocodingProvider {
  readonly provider: "mock" | "nominatim" | "google";
  geocode(query: string): Promise<GeocodeHit | null>;
}

export class MockGeocodingProvider implements GeocodingProvider {
  readonly provider = "mock" as const;

  geocode(): Promise<GeocodeHit | null> {
    return Promise.resolve(null);
  }
}

export class NominatimGeocodingProvider implements GeocodingProvider {
  readonly provider = "nominatim" as const;
  private readonly cache = new Map<string, GeocodeHit | null>();
  private gate: Promise<void> = Promise.resolve();
  private lastRequestAt = 0;

  constructor(
    private readonly settings: { userAgent: string },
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
    await this.waitForSlot();
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("q", query);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("limit", "1");

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: "GET",
        headers: {
          accept: "application/json",
          "accept-language": "es",
          "user-agent": this.settings.userAgent,
        },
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

    return readNominatimHit(body);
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

export class GeocodingRequestError extends Error {
  constructor(readonly reason: "rate-limited" | "unavailable" | "malformed") {
    super(`Geocoding request failed: ${reason}`);
    this.name = "GeocodingRequestError";
  }
}

export function nominatimSearchUrl(query: string): string {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", query);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "1");
  return url.toString();
}

function readNominatimHit(body: unknown): GeocodeHit | null {
  if (!Array.isArray(body) || body.length === 0) {
    return null;
  }

  const first = body[0];
  if (typeof first !== "object" || first === null) {
    throw new GeocodingRequestError("malformed");
  }

  const record = first as Record<string, unknown>;
  const name =
    typeof record.display_name === "string" ? record.display_name.trim() : "";
  const lat = Number(record.lat);
  const lon = Number(record.lon);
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

  return { name, lat, lon };
}
