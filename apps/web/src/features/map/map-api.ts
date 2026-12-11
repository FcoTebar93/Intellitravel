import {
  apiErrorBodySchema,
  mapConfigSchema,
  walkingRouteResponseSchema,
  type MapConfig,
  type WalkingRouteRequest,
  type WalkingRouteResponse,
} from "@intellitravel/contracts";
import { TripApiError } from "../trips/trip-api.js";

const apiBase = import.meta.env.VITE_API_BASE_URL;

export function fetchMapConfig(): Promise<MapConfig> {
  return getJson("/map/config", mapConfigSchema.parse);
}

export function planWalkingRoute(
  input: WalkingRouteRequest,
): Promise<WalkingRouteResponse> {
  return postJson("/routes/walking", input, walkingRouteResponseSchema.parse);
}

async function getJson<T>(
  path: string,
  parse: (json: unknown) => T,
): Promise<T> {
  if (apiBase.length === 0) {
    throw new Error("Missing API base URL");
  }

  const response = await fetch(`${apiBase}${path}`);
  const json: unknown = await response.json();
  if (!response.ok) {
    throw new TripApiError(apiErrorBodySchema.parse(json));
  }

  return parse(json);
}

async function postJson<T>(
  path: string,
  body: unknown,
  parse: (json: unknown) => T,
): Promise<T> {
  if (apiBase.length === 0) {
    throw new Error("Missing API base URL");
  }

  const response = await fetch(`${apiBase}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json: unknown = await response.json();
  if (!response.ok) {
    throw new TripApiError(apiErrorBodySchema.parse(json));
  }

  return parse(json);
}
