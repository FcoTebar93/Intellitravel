import type {
  WalkingRouteRequest,
  WalkingRouteResponse,
} from "@travelmind/contracts";

export interface RoutingProvider {
  readonly provider: "mock" | "osrm";
  routeWalking(input: WalkingRouteRequest): Promise<WalkingRouteResponse>;
}

export class RoutingRequestError extends Error {
  constructor(readonly reason: "rate-limited" | "unavailable" | "malformed") {
    super(`Routing request failed: ${reason}`);
    this.name = "RoutingRequestError";
  }
}

export class MockRoutingProvider implements RoutingProvider {
  readonly provider = "mock" as const;

  routeWalking(input: WalkingRouteRequest): Promise<WalkingRouteResponse> {
    const coordinates = input.waypoints.map((point) => [
      point.longitude,
      point.latitude,
    ]) as Array<[number, number]>;
    let distanceMeters = 0;
    for (let index = 1; index < coordinates.length; index += 1) {
      distanceMeters += roughMeters(
        coordinates[index - 1]!,
        coordinates[index]!,
      );
    }

    return Promise.resolve({
      provider: "mock",
      distanceMeters: Math.round(distanceMeters),
      durationSeconds: Math.round(distanceMeters / 1.25),
      geometry: { type: "LineString", coordinates },
      isEstimate: true,
    });
  }
}

export class OsrmRoutingProvider implements RoutingProvider {
  readonly provider = "osrm" as const;
  private readonly cache = new Map<string, WalkingRouteResponse>();
  private gate: Promise<void> = Promise.resolve();
  private lastRequestAt = 0;

  constructor(
    private readonly settings: { userAgent: string },
    private readonly fetchImpl: typeof fetch,
  ) {}

  async routeWalking(
    input: WalkingRouteRequest,
  ): Promise<WalkingRouteResponse> {
    const cacheKey = input.waypoints
      .map(
        (point) => `${point.longitude.toFixed(5)},${point.latitude.toFixed(5)}`,
      )
      .join(";");
    const cached = this.cache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const route = await this.requestRoute(input);
    this.cache.set(cacheKey, route);
    return route;
  }

  private async requestRoute(
    input: WalkingRouteRequest,
  ): Promise<WalkingRouteResponse> {
    await this.waitForSlot();
    const path = input.waypoints
      .map((point) => `${point.longitude},${point.latitude}`)
      .join(";");
    const url = new URL(
      `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${path}`,
    );
    url.searchParams.set("overview", "full");
    url.searchParams.set("geometries", "geojson");
    url.searchParams.set("steps", "false");

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: "GET",
        headers: { "user-agent": this.settings.userAgent },
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new RoutingRequestError("unavailable");
    }

    if (response.status === 429) {
      throw new RoutingRequestError("rate-limited");
    }
    if (!response.ok) {
      throw new RoutingRequestError("unavailable");
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new RoutingRequestError("malformed");
    }

    return readOsrmRoute(body);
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

export function readOsrmRoute(body: unknown): WalkingRouteResponse {
  if (typeof body !== "object" || body === null) {
    throw new RoutingRequestError("malformed");
  }

  const record = body as {
    code?: unknown;
    routes?: unknown;
  };
  if (
    record.code !== "Ok" ||
    !Array.isArray(record.routes) ||
    !record.routes[0]
  ) {
    throw new RoutingRequestError("unavailable");
  }

  const route = record.routes[0] as {
    distance?: unknown;
    duration?: unknown;
    geometry?: unknown;
  };
  const geometry = route.geometry;
  if (
    typeof geometry !== "object" ||
    geometry === null ||
    (geometry as { type?: unknown }).type !== "LineString" ||
    !Array.isArray((geometry as { coordinates?: unknown }).coordinates)
  ) {
    throw new RoutingRequestError("malformed");
  }

  const coordinates = (
    geometry as { coordinates: unknown[] }
  ).coordinates.filter(
    (pair): pair is [number, number] =>
      Array.isArray(pair) &&
      pair.length >= 2 &&
      typeof pair[0] === "number" &&
      typeof pair[1] === "number",
  );
  if (coordinates.length < 2) {
    throw new RoutingRequestError("malformed");
  }

  return {
    provider: "osrm",
    distanceMeters: typeof route.distance === "number" ? route.distance : null,
    durationSeconds: typeof route.duration === "number" ? route.duration : null,
    geometry: { type: "LineString", coordinates },
    isEstimate: true,
  };
}

function roughMeters(from: [number, number], to: [number, number]): number {
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const earth = 6_371_000;
  const dLat = toRad(to[1] - from[1]);
  const dLon = toRad(to[0] - from[0]);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(from[1])) * Math.cos(toRad(to[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * earth * Math.asin(Math.sqrt(a));
}
