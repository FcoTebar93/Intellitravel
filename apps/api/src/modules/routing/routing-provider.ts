import type {
  RouteRequest,
  RouteResponse,
  TravelMode,
  WalkingRouteRequest,
  WalkingRouteResponse,
} from "@intellitravel/contracts";

export interface RoutingProvider {
  readonly provider: "mock" | "osrm" | "valhalla" | "google";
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

/**
 * Transit is deliberately slower than walking in the mock: the effective door
 * to door speed over short urban hops includes waiting and transfers.
 */
const mockSpeedMetersPerSecond: Record<TravelMode, number> = {
  walking: 1.25,
  cycling: 4.5,
  driving: 8,
  transit: 1,
};

const mockTransitSummary = "Mock transit estimate (no real timetable).";

type OsrmMode = Exclude<TravelMode, "transit">;

const osrmProfile: Record<OsrmMode, { base: string; profile: string }> = {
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

const valhallaCosting: Record<TravelMode, string> = {
  walking: "pedestrian",
  cycling: "bicycle",
  driving: "auto",
  transit: "multimodal",
};

const maxTransitSummaryLength = 200;

/** Serialises provider calls so they never exceed one request per second. */
class RequestGate {
  private gate: Promise<void> = Promise.resolve();
  private lastRequestAt = 0;

  wait(): Promise<void> {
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

function cacheKeyOf(input: RouteRequest): string {
  return [
    input.mode,
    input.includeGeometry ? "geo" : "nogeo",
    input.waypoints
      .map(
        (point) => `${point.longitude.toFixed(5)},${point.latitude.toFixed(5)}`,
      )
      .join(";"),
  ].join("|");
}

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
      transitSummary: input.mode === "transit" ? mockTransitSummary : null,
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
  private readonly gate = new RequestGate();

  constructor(
    private readonly settings: { userAgent: string },
    private readonly fetchImpl: typeof fetch,
  ) {}

  async route(input: RouteRequest): Promise<RouteResponse> {
    if (input.mode === "transit") {
      throw new RoutingRequestError("unavailable");
    }

    const cacheKey = cacheKeyOf(input);
    const cached = this.cache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const route = await this.requestRoute(input, input.mode);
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

  private async requestRoute(
    input: RouteRequest,
    mode: OsrmMode,
  ): Promise<RouteResponse> {
    await this.gate.wait();
    const path = input.waypoints
      .map((point) => `${point.longitude},${point.latitude}`)
      .join(";");
    const profile = osrmProfile[mode];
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

    return readOsrmRoute(body, mode, input.includeGeometry);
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
    transitSummary: null,
  };
}

export class ValhallaRoutingProvider implements RoutingProvider {
  readonly provider = "valhalla" as const;
  private readonly cache = new Map<string, RouteResponse>();
  private readonly gate = new RequestGate();

  constructor(
    private readonly settings: { baseUrl: string; userAgent: string },
    private readonly fetchImpl: typeof fetch,
  ) {}

  async route(input: RouteRequest): Promise<RouteResponse> {
    const cacheKey = cacheKeyOf(input);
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
    await this.gate.wait();

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.settings.baseUrl}/route`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "user-agent": this.settings.userAgent,
          "x-client-id": "Intellitravel",
        },
        body: JSON.stringify(valhallaRequestBody(input)),
        signal: AbortSignal.timeout(20_000),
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

    return readValhallaRoute(body, input.mode, input.includeGeometry);
  }
}

function valhallaRequestBody(input: RouteRequest): Record<string, unknown> {
  const body: Record<string, unknown> = {
    locations: input.waypoints.map((point) => ({
      lat: point.latitude,
      lon: point.longitude,
    })),
    costing: valhallaCosting[input.mode],
    units: "kilometers",
    shape_format: "polyline6",
  };

  if (input.mode === "transit") {
    // Valhalla documents date_time.type 0 as "current departure time".
    body.date_time = { type: 0 };
    body.costing_options = {
      transit: { use_bus: 0.8, use_rail: 0.8 },
    };
  }

  return body;
}

export function readValhallaRoute(
  body: unknown,
  mode: TravelMode,
  includeGeometry: boolean,
): RouteResponse {
  if (!isRecord(body)) {
    throw new RoutingRequestError("malformed");
  }

  const trip = body.trip;
  if (!isRecord(trip)) {
    throw new RoutingRequestError(
      "error" in body || "error_code" in body ? "unavailable" : "malformed",
    );
  }

  const legs = Array.isArray(trip.legs) ? trip.legs.filter(isRecord) : [];
  const summary = readValhallaSummary(trip, legs);
  if (!summary) {
    throw new RoutingRequestError("malformed");
  }

  let geometry: RouteResponse["geometry"] = null;
  if (includeGeometry) {
    geometry = readValhallaGeometry(legs);
    if (!geometry && mode === "walking") {
      throw new RoutingRequestError("malformed");
    }
  }

  return {
    provider: "valhalla",
    mode,
    distanceMeters: Math.round(summary.lengthKm * 1000),
    durationSeconds: Math.round(summary.timeSeconds),
    geometry,
    isEstimate: true,
    transitSummary: mode === "transit" ? readTransitSummary(legs) : null,
  };
}

function readValhallaSummary(
  trip: Record<string, unknown>,
  legs: ReadonlyArray<Record<string, unknown>>,
): { lengthKm: number; timeSeconds: number } | null {
  const own = summaryNumbers(trip.summary);
  if (own) {
    return own;
  }

  if (legs.length === 0) {
    return null;
  }

  let lengthKm = 0;
  let timeSeconds = 0;
  for (const leg of legs) {
    const legSummary = summaryNumbers(leg.summary);
    if (!legSummary) {
      return null;
    }
    lengthKm += legSummary.lengthKm;
    timeSeconds += legSummary.timeSeconds;
  }
  return { lengthKm, timeSeconds };
}

function summaryNumbers(
  value: unknown,
): { lengthKm: number; timeSeconds: number } | null {
  if (!isRecord(value)) {
    return null;
  }

  const { length, time } = value;
  if (
    typeof length !== "number" ||
    typeof time !== "number" ||
    !Number.isFinite(length) ||
    !Number.isFinite(time) ||
    length < 0 ||
    time < 0
  ) {
    return null;
  }
  return { lengthKm: length, timeSeconds: time };
}

function readValhallaGeometry(
  legs: ReadonlyArray<Record<string, unknown>>,
): RouteResponse["geometry"] {
  const coordinates: Array<[number, number]> = [];
  for (const leg of legs) {
    if (typeof leg.shape !== "string") {
      return null;
    }
    const decoded = decodePolyline6(leg.shape);
    if (!decoded) {
      return null;
    }
    // Consecutive legs share their joint point.
    coordinates.push(...(coordinates.length > 0 ? decoded.slice(1) : decoded));
  }

  return coordinates.length >= 2 ? { type: "LineString", coordinates } : null;
}

/** Decodes a Valhalla polyline6 string into [longitude, latitude] pairs. */
function decodePolyline6(encoded: string): Array<[number, number]> | null {
  const coordinates: Array<[number, number]> = [];
  let index = 0;
  let latitude = 0;
  let longitude = 0;

  const readDelta = (): number | null => {
    let result = 0;
    let shift = 0;
    let chunk: number;
    do {
      if (index >= encoded.length || shift > 30) {
        return null;
      }
      chunk = encoded.charCodeAt(index) - 63;
      index += 1;
      if (chunk < 0 || chunk > 63) {
        return null;
      }
      result |= (chunk & 0x1f) << shift;
      shift += 5;
    } while (chunk >= 0x20);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };

  while (index < encoded.length) {
    const latDelta = readDelta();
    const lonDelta = readDelta();
    if (latDelta === null || lonDelta === null) {
      return null;
    }
    latitude += latDelta;
    longitude += lonDelta;
    const lat = latitude / 1e6;
    const lon = longitude / 1e6;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      return null;
    }
    coordinates.push([lon, lat]);
  }

  return coordinates.length > 0 ? coordinates : null;
}

/** Short hint such as "Bus 27 → Metro L1"; null when no transit leg exists. */
function readTransitSummary(
  legs: ReadonlyArray<Record<string, unknown>>,
): string | null {
  const parts: string[] = [];
  for (const leg of legs) {
    if (!Array.isArray(leg.maneuvers)) {
      continue;
    }
    for (const maneuver of leg.maneuvers) {
      if (!isRecord(maneuver)) {
        continue;
      }
      const info = isRecord(maneuver.transit_info)
        ? maneuver.transit_info
        : null;
      if (maneuver.travel_mode !== "transit" && info === null) {
        continue;
      }

      const label = [
        typeof maneuver.travel_type === "string"
          ? capitalize(maneuver.travel_type)
          : "",
        textOf(info?.short_name) || textOf(info?.long_name),
      ]
        .filter((part) => part.length > 0)
        .join(" ");
      if (label.length > 0 && !parts.includes(label)) {
        parts.push(label);
      }
    }
  }

  if (parts.length === 0) {
    return null;
  }

  const summary = parts.join(" → ");
  return summary.length <= maxTransitSummaryLength
    ? summary
    : `${summary.slice(0, maxTransitSummaryLength - 1)}…`;
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function capitalize(value: string): string {
  const trimmed = value.trim();
  return trimmed.length > 0
    ? `${trimmed.charAt(0).toUpperCase()}${trimmed.slice(1)}`
    : "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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
