import {
  apiErrorBodySchema,
  tripSchema,
  type ApiErrorBody,
  type CreateTripRequest,
  type Trip,
} from "@travelmind/contracts";

const apiBase = import.meta.env.VITE_API_BASE_URL;

export class TripApiError extends Error {
  constructor(readonly body: ApiErrorBody) {
    super(body.error.message);
    this.name = "TripApiError";
  }
}

export function createTrip(input: CreateTripRequest): Promise<Trip> {
  return requestTrip(
    "/trips",
    { method: "POST", body: JSON.stringify(input) },
    201,
  );
}

export function getTrip(tripId: string): Promise<Trip> {
  return requestTrip(`/trips/${tripId}`, { method: "GET" }, 200);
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
