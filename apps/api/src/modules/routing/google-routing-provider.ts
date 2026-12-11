import type {
  RouteRequest,
  RouteResponse,
  TravelMode,
  WalkingRouteRequest,
  WalkingRouteResponse,
} from "@intellitravel/contracts";
import { decodeEncodedPolyline } from "./decode-polyline.js";
import {
  RoutingRequestError,
  type RoutingProvider,
} from "./routing-provider.js";

const routesUrl = "https://routes.googleapis.com/directions/v2:computeRoutes";
const fieldMask =
  "routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.legs.steps.transitDetails";

const googleTravelMode: Record<TravelMode, string> = {
  walking: "WALK",
  cycling: "BICYCLE",
  driving: "DRIVE",
  transit: "TRANSIT",
};

/**
 * Routes API `computeRoutes`. One request per mode. Geometry comes from the
 * encoded polyline. Transit may be unavailable outside Google's coverage; that
 * is reported as a failed mode, not an invented timetable.
 */
export class GoogleRoutingProvider implements RoutingProvider {
  readonly provider = "google" as const;
  private readonly cache = new Map<string, RouteResponse>();
  private gate: Promise<void> = Promise.resolve();
  private lastRequestAt = 0;

  constructor(
    private readonly settings: { apiKey: string },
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
    const origin = input.waypoints[0];
    const destination = input.waypoints[input.waypoints.length - 1];
    if (!origin || !destination) {
      throw new RoutingRequestError("malformed");
    }

    const payload = JSON.stringify({
      origin: latLng(origin),
      destination: latLng(destination),
      intermediates: input.waypoints.slice(1, -1).map(latLng),
      travelMode: googleTravelMode[input.mode],
      ...(input.mode === "transit"
        ? { departureTime: new Date().toISOString() }
        : {}),
    });

    let response = await this.fetchRoutes(payload);
    // One soft retry helps transient QPS 429s; daily quota still fails after this.
    if (response.status === 429) {
      await sleep(2000);
      response = await this.fetchRoutes(payload);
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

    return readGoogleRoute(body, input.mode, input.includeGeometry);
  }

  private async fetchRoutes(payload: string): Promise<Response> {
    await this.waitForSlot();
    try {
      return await this.fetchImpl(routesUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "X-Goog-Api-Key": this.settings.apiKey,
          "X-Goog-FieldMask": fieldMask,
        },
        body: payload,
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new RoutingRequestError("unavailable");
    }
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

function latLng(point: { latitude: number; longitude: number }) {
  return {
    location: {
      latLng: { latitude: point.latitude, longitude: point.longitude },
    },
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function readGoogleRoute(
  body: unknown,
  mode: TravelMode,
  includeGeometry: boolean,
): RouteResponse {
  if (typeof body !== "object" || body === null) {
    throw new RoutingRequestError("malformed");
  }

  const routes = (body as { routes?: unknown }).routes;
  if (!Array.isArray(routes) || routes.length === 0) {
    throw new RoutingRequestError("unavailable");
  }

  const route = routes[0];
  if (typeof route !== "object" || route === null) {
    throw new RoutingRequestError("malformed");
  }

  const record = route as {
    distanceMeters?: unknown;
    duration?: unknown;
    polyline?: { encodedPolyline?: unknown };
    legs?: unknown;
  };
  const distanceMeters =
    typeof record.distanceMeters === "number" ? record.distanceMeters : null;
  const durationSeconds = durationToSeconds(record.duration);
  if (distanceMeters === null || durationSeconds === null) {
    throw new RoutingRequestError("malformed");
  }

  let geometry: RouteResponse["geometry"] = null;
  if (includeGeometry) {
    const encoded = record.polyline?.encodedPolyline;
    if (typeof encoded === "string") {
      const coordinates = decodeEncodedPolyline(encoded);
      if (coordinates.length >= 2) {
        geometry = { type: "LineString", coordinates };
      }
    }
    // Keep distance/duration even if the polyline is missing.
  }

  return {
    provider: "google",
    mode,
    distanceMeters,
    durationSeconds,
    geometry,
    isEstimate: true,
    transitSummary: mode === "transit" ? transitSummary(record.legs) : null,
  };
}

function durationToSeconds(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d+(?:\.\d+)?s$/.test(value)) {
    return null;
  }
  return Math.round(Number(value.slice(0, -1)));
}

function transitSummary(legs: unknown): string | null {
  if (!Array.isArray(legs)) {
    return null;
  }

  const names: string[] = [];
  for (const leg of legs) {
    if (typeof leg !== "object" || leg === null) {
      continue;
    }
    const steps = (leg as { steps?: unknown }).steps;
    if (!Array.isArray(steps)) {
      continue;
    }
    for (const step of steps) {
      if (typeof step !== "object" || step === null) {
        continue;
      }
      const line = (
        step as {
          transitDetails?: {
            transitLine?: { nameShort?: unknown; name?: unknown };
          };
        }
      ).transitDetails?.transitLine;
      const label =
        typeof line?.nameShort === "string"
          ? line.nameShort
          : typeof line?.name === "string"
            ? line.name
            : "";
      const trimmed = label.trim();
      if (trimmed.length > 0 && !names.includes(trimmed)) {
        names.push(trimmed);
      }
    }
  }

  if (names.length === 0) {
    return null;
  }
  const summary = names.join(" · ");
  return summary.length <= 200 ? summary : `${summary.slice(0, 199)}…`;
}
