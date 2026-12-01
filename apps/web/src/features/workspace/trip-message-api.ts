import {
  apiErrorBodySchema,
  postTripMessageResponseSchema,
  type PostTripMessageRequest,
  type PostTripMessageResponse,
} from "@travelmind/contracts";
import { TripApiError } from "../trips/trip-api.js";

const apiBase = import.meta.env.VITE_API_BASE_URL;

export function postTripMessage(
  tripId: string,
  body: PostTripMessageRequest,
): Promise<PostTripMessageResponse> {
  if (apiBase.length === 0) {
    throw new Error("Missing API base URL");
  }

  return fetch(`${apiBase}/trips/${tripId}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).then(async (response) => {
    const json: unknown = await response.json();
    if (!response.ok) {
      throw new TripApiError(apiErrorBodySchema.parse(json));
    }
    return postTripMessageResponseSchema.parse(json);
  });
}
