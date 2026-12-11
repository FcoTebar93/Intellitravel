import {
  apiErrorBodySchema,
  editItineraryResponseSchema,
  itinerarySchema,
  type EditItineraryRequest,
  type EditItineraryResponse,
  type GenerateItineraryRequest,
  type Itinerary,
} from "@intellitravel/contracts";
import { TripApiError } from "../trips/trip-api.js";

const apiBase = import.meta.env.VITE_API_BASE_URL;

export function generateItinerary(
  tripId: string,
  body: Partial<GenerateItineraryRequest> = {},
  init: { signal?: AbortSignal } = {},
): Promise<Itinerary> {
  return requestItinerary(
    `/trips/${tripId}/itineraries/generate`,
    {
      method: "POST",
      body: JSON.stringify(body),
      signal: init.signal,
    },
    [200, 201],
  );
}

export function editItinerary(
  tripId: string,
  body: EditItineraryRequest,
  init: { signal?: AbortSignal } = {},
): Promise<EditItineraryResponse> {
  if (apiBase.length === 0) {
    return Promise.reject(new Error("Missing API base URL"));
  }

  return fetch(`${apiBase}/trips/${tripId}/itineraries/current/edit`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: init.signal,
  }).then(async (response) => {
    const json: unknown = await response.json();
    if (!response.ok) {
      throw new TripApiError(apiErrorBodySchema.parse(json));
    }
    return editItineraryResponseSchema.parse(json);
  });
}

/** Devuelve `null` cuando el viaje todavía no tiene itinerario (404 NOT_FOUND). */
export async function fetchCurrentItinerary(
  tripId: string,
  init: { signal?: AbortSignal } = {},
): Promise<Itinerary | null> {
  try {
    return await requestItinerary(
      `/trips/${tripId}/itineraries/current`,
      { method: "GET", signal: init.signal },
      [200],
    );
  } catch (error) {
    if (
      error instanceof TripApiError &&
      error.body.error.code === "NOT_FOUND"
    ) {
      return null;
    }
    throw error;
  }
}

async function requestItinerary(
  path: string,
  init: RequestInit,
  successStatuses: readonly number[],
): Promise<Itinerary> {
  if (apiBase.length === 0) {
    throw new Error("Missing API base URL");
  }

  const response = await fetch(`${apiBase}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...init.headers,
    },
  });
  const json: unknown = await response.json();
  if (!successStatuses.includes(response.status)) {
    throw new TripApiError(apiErrorBodySchema.parse(json));
  }

  const parsed = itinerarySchema.safeParse(json);
  if (!parsed.success) {
    throw new Error(
      "La API devolvió un itinerario con formato inesperado. Reinicia la API tras actualizar el código.",
    );
  }
  return parsed.data;
}
