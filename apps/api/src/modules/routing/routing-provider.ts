import type {
  RouteRequest,
  RouteResponse,
  TravelMode,
  WalkingRouteRequest,
  WalkingRouteResponse,
} from "@travelmind/contracts";

export interface RoutingProvider {
  readonly provider: "mock" | "osrm";
  route(input: RouteRequest): Promise<RouteResponse>;
  /** @deprecated Prefer route({ mode: "walking", ... }) */
  routeWalking(input: WalkingRouteRequest): Promise<WalkingRouteResponse>;
}

export class RoutingRequestError extends Error {
  constructor(readonly reason: "rate-limited" | "unavailable" | "malformed") {
    super(`Routing request failed: ${reason}`);
    this.name = "RoutingRequestError";
  }
}

const mockSpeedMetersPerSecond: Record<TravelMode, number> = {
  walking: 1.25,
  cycling: 4.5,
  driving: 8,
};

const osrmProfile: Record<TravelMode, { base: string; profile: string }> = {
  walking: {
    base: "https://routing.openstreetmap.de/routed-foot",
    profile: "foot",
  },
  cycling: {
    base: "https://routing.openstreetmap.de/routed-bike",
    profile: "bike",
  },
  driving: {
    base: "https://routing.openstreetmap.de/routed-car",
    profile: "driving",
  },
};

export class MockRoutingProvider implements RoutingProvider {
  readonly provider = "mock" as const;

  route(input: RouteRequest): Promise<RouteResponse> {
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
      mode: input.mode,
      distanceMeters: Math.round(distanceMeters),
      durationSeconds: Math.round(
        distanceMeters / mockSpeedMetersPerSecond[input.mode],
      ),
      geometry: input.includeGeometry
        ? { type: "LineString", coordinates }
        : null,
      isEstimate: true,
    });
  }

  async routeWalking(
    input: WalkingRouteRequest,
  ): Promise<WalkingRouteResponse> {
    const routed = await this.route({
      mode: "walking",
      waypoints: input.waypoints,
      includeGeometry: true,
    });
    return {
      provider: routed.provider,
      distanceMeters: routed.distanceMeters,
      durationSeconds: routed.durationSeconds,
      geometry: routed.geometry,
      isEstimate: routed.isEstimate,
    };
  }
}

export class OsrmRoutingProvider implements RoutingProvider {
  readonly provider = "osrm" as const;
  private readonly cache = new Map<string, RouteResponse>();
  private gate: Promise<void> = Promise.resolve();
  private lastRequestAt = 0;

  constructor(
    private readonly settings: { userAgent: string },
    private readonly fetchImpl: typeof fetch,
  ) {}

  async route(input: RouteRequest): Promise<RouteResponse> {
    const cacheKey = [
      input.mode,
      input.includeGeometry ? "geo" : "nogeo",
      input.waypoints
        .map(
          (point) =>
            `${point.longitude.toFixed(5)},${point.latitude.toFixed(5)}`,
        )
        .join(";"),
    ].join("|");
    const cached = this.cache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const route = await this.requestRoute(input);
    this.cache.set(cacheKey, route);
    return route;
  }

  async routeWalking(
    input: WalkingRouteRequest,
  ): Promise<WalkingRouteResponse> {
    const routed = await this.route({
      mode: "walking",
      waypoints: input.waypoints,
      includeGeometry: true,
    });
    return {
      provider: routed.provider,
      distanceMeters: routed.distanceMeters,
      durationSeconds: routed.durationSeconds,
      geometry: routed.geometry,
      isEstimate: routed.isEstimate,
    };
  }

  private async requestRoute(input: RouteRequest): Promise<RouteResponse> {
    await this.waitForSlot();
    const path = input.waypoints
      .map((point) => `${point.longitude},${point.latitude}`)
      .join(";");
    const profile = osrmProfile[input.mode];
    const url = new URL(`${profile.base}/route/v1/${profile.profile}/${path}`);
    url.searchParams.set("overview", input.includeGeometry ? "full" : "false");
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

    return readOsrmRoute(body, input.mode, input.includeGeometry);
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

export function readOsrmRoute(
  body: unknown,
  mode: TravelMode,
  includeGeometry: boolean,
): RouteResponse {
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

  let geometry: RouteResponse["geometry"] = null;
  if (includeGeometry) {
    const rawGeometry = route.geometry;
    if (
      typeof rawGeometry !== "object" ||
      rawGeometry === null ||
      (rawGeometry as { type?: unknown }).type !== "LineString" ||
      !Array.isArray((rawGeometry as { coordinates?: unknown }).coordinates)
    ) {
      throw new RoutingRequestError("malformed");
    }

    const coordinates = (
      rawGeometry as { coordinates: unknown[] }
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
    geometry = { type: "LineString", coordinates };
  }

  return {
    provider: "osrm",
    mode,
    distanceMeters: typeof route.distance === "number" ? route.distance : null,
    durationSeconds: typeof route.duration === "number" ? route.duration : null,
    geometry,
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
