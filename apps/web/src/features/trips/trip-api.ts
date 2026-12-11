import {
  apiErrorBodySchema,
  listTripsResponseSchema,
  tripSchema,
  type ApiErrorBody,
  type CreateTripRequest,
  type ListTripsResponse,
  type Trip,
} from "@intellitravel/contracts";

const apiBase = import.meta.env.VITE_API_BASE_URL;

export class TripApiError extends Error {
  constructor(readonly body: ApiErrorBody) {
    super(body.error.message);
    this.name = "TripApiError";
  }
}

export function createTrip(
  input: CreateTripRequest,
  init: { signal?: AbortSignal } = {},
): Promise<Trip> {
  return requestTrip(
    "/trips",
    { method: "POST", body: JSON.stringify(input), signal: init.signal },
    201,
  );
}

export function getTrip(
  tripId: string,
  init: { signal?: AbortSignal } = {},
): Promise<Trip> {
  return requestTrip(
    `/trips/${tripId}`,
    { method: "GET", signal: init.signal },
    200,
  );
}

export function listTrips(
  init: { signal?: AbortSignal } = {},
): Promise<ListTripsResponse> {
  if (apiBase.length === 0) {
    return Promise.reject(new Error("Missing API base URL"));
  }

  return fetch(`${apiBase}/trips`, { method: "GET", signal: init.signal }).then(
    async (response) => {
      const json: unknown = await response.json();
      if (!response.ok) {
        throw new TripApiError(apiErrorBodySchema.parse(json));
      }
      return listTripsResponseSchema.parse(json);
    },
  );
}

export async function deleteTrip(
  tripId: string,
  init: { signal?: AbortSignal } = {},
): Promise<void> {
  if (apiBase.length === 0) {
    throw new Error("Missing API base URL");
  }

  const response = await fetch(`${apiBase}/trips/${tripId}`, {
    method: "DELETE",
    signal: init.signal,
  });
  if (response.status === 204) {
    return;
  }
  const json: unknown = await response.json();
  throw new TripApiError(apiErrorBodySchema.parse(json));
}

async function requestTrip(
  path: string,
  init: RequestInit,
  successStatus: number,
): Promise<Trip> {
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
  if (response.status !== successStatus) {
    throw new TripApiError(apiErrorBodySchema.parse(json));
  }

  return tripSchema.parse(json);
}
