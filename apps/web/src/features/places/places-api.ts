import {
  apiErrorBodySchema,
  placeDetailsSchema,
  placeSearchResponseSchema,
  type PlaceCategory,
  type PlaceDetails,
  type PlaceSearchResponse,
} from "@intellitravel/contracts";
import { TripApiError } from "../trips/trip-api.js";

const apiBase = import.meta.env.VITE_API_BASE_URL;

export function getPlaceDetails(placeId: string): Promise<PlaceDetails> {
  if (apiBase.length === 0) {
    throw new Error("Missing API base URL");
  }

  return fetch(`${apiBase}/places/${placeId}/details`).then(
    async (response) => {
      const json: unknown = await response.json();
      if (!response.ok) {
        throw new TripApiError(apiErrorBodySchema.parse(json));
      }
      return placeDetailsSchema.parse(json);
    },
  );
}

export function searchPlaces(input: {
  lat: number;
  lon: number;
  categories: PlaceCategory[];
  radiusMeters?: number;
  limit?: number;
}): Promise<PlaceSearchResponse> {
  if (apiBase.length === 0) {
    throw new Error("Missing API base URL");
  }

  const params = new URLSearchParams({
    lat: String(input.lat),
    lon: String(input.lon),
    categories: input.categories.join(","),
  });
  if (input.radiusMeters !== undefined) {
    params.set("radiusMeters", String(input.radiusMeters));
  }
  if (input.limit !== undefined) {
    params.set("limit", String(input.limit));
  }

  return fetch(`${apiBase}/places/search?${params.toString()}`).then(
    async (response) => {
      const json: unknown = await response.json();
      if (!response.ok) {
        throw new TripApiError(apiErrorBodySchema.parse(json));
      }
      return placeSearchResponseSchema.parse(json);
    },
  );
}
